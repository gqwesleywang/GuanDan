/**
 * 满级掼蛋事件溯源状态机（零 DOM / 零 React 依赖）。
 *
 * 纪律：一切操作皆事件，`reduce(state, action) -> { state, events }`。
 * 涵盖：首局翻牌定先手、单/双贡与抗贡、逆时针出牌、过牌、报牌（<=10张）、
 * 借风出牌（接风）、双下即刻结束、升级、A级必打与过A判定。
 */

import {
  ALL_SEATS,
  HAND_SIZE,
  cardPower,
  cardRank,
  clockwiseSeat,
  isJoker,
  isWildcard,
  nextSeat,
  partnerOf,
  shuffleDeck,
  sortHand,
  teamOf,
} from './cards.ts';
import { configForMode } from './config.ts';
import { pickSelectedCombo } from './rules/combos.ts';
import {
  eligibleReturnCards,
  eligibleTributeCards,
  findAntiTributeSeats,
} from './rules/tribute.ts';
import type {
  Action,
  CardId,
  Combo,
  GameConfig,
  GameEvent,
  GameState,
  LevelRank,
  RoundSummary,
  Seat,
  Team,
  TributePair,
  TributeState,
} from './types.ts';

export interface ReduceResult {
  state: GameState;
  events: GameEvent[];
}

function dealHands(
  seed: number,
  levelRank: LevelRank,
): [CardId[], CardId[], CardId[], CardId[]] {
  const deck = shuffleDeck(seed);
  const hands: [CardId[], CardId[], CardId[], CardId[]] = [[], [], [], []];
  for (let i = 0; i < deck.length; i++) {
    hands[i % 4]!.push(deck[i]!);
  }
  return [
    sortHand(hands[0], levelRank),
    sortHand(hands[1], levelRank),
    sortHand(hands[2], levelRank),
    sortHand(hands[3], levelRank),
  ];
}

/** 规则第七条：首副牌翻出一张非王非红桃起始级牌的牌，抓到此牌者首圈领出 */
function pickRound1Leader(
  hands: readonly [CardId[], CardId[], CardId[], CardId[]],
  seed: number,
  startLevel: LevelRank,
): { firstSeat: Seat; flipCard: CardId } {
  const deck = shuffleDeck(seed);
  const startIdx = Math.abs(seed * 31 + 17) % deck.length;
  let flipCard = deck[startIdx]!;
  for (let offset = 0; offset < deck.length; offset++) {
    const c = deck[(startIdx + offset) % deck.length]!;
    if (!isJoker(c) && !isWildcard(c, startLevel)) {
      flipCard = c;
      break;
    }
  }
  let firstSeat: Seat = 0;
  for (const s of ALL_SEATS) {
    if (hands[s].includes(flipCard)) {
      firstSeat = s;
      break;
    }
  }
  return { firstSeat, flipCard };
}

/** 创建一整场新比赛（第 1 副从起始级牌 2 打起） */
export function createMatch(
  seed: number,
  config: GameConfig = configForMode('classicA'),
): ReduceResult {
  const levelRank = config.startLevel;
  const hands = dealHands(seed, levelRank);
  const { firstSeat, flipCard } = pickRound1Leader(hands, seed, levelRank);

  const state: GameState = {
    seed,
    round: 1,
    config,
    teamLevels: [levelRank, levelRank],
    declarerTeam: teamOf(firstSeat),
    levelRank,
    aFailCounts: [0, 0],
    phase: 'playing',
    hands,
    turn: firstSeat,
    leader: firstSeat,
    lastPlay: null,
    tablePlays: [null, null, null, null],
    passedSeats: [],
    finishOrder: [],
    tribute: null,
    flipCard,
    roundSummary: null,
    matchWinner: null,
    playedCards: [],
    playedCount: 0,
    step: 0,
  };

  return {
    state,
    events: [
      {
        t: 'deal',
        round: 1,
        levelRank,
        declarerTeam: state.declarerTeam,
        firstSeat,
        flipCard,
      },
    ],
  };
}

/** 根据上一局结束状态开启下一副牌（含升级后的新级牌 + 单/双贡与抗贡初始化） */
export function startNextRound(prev: GameState, nextSeed: number): ReduceResult {
  if (prev.phase !== 'roundOver' || prev.roundSummary === null) {
    throw new Error('只有本副结算后才能开启下一副');
  }
  const summary = prev.roundSummary;
  const nextRound = prev.round + 1;
  const nextDeclarer = summary.nextDeclarerTeam;
  const nextLevel = summary.nextLevels[nextDeclarer];
  const hands = dealHands(nextSeed, nextLevel);
  const events: GameEvent[] = [];

  const [p1, p2, p3, p4] = summary.finishOrder;
  const aFailCounts: [number, number] = [...prev.aFailCounts];
  if (prev.levelRank === 14) {
    if (summary.failedA) {
      if (summary.aResetToTwo) {
        aFailCounts[prev.declarerTeam] = 0;
      } else {
        aFailCounts[prev.declarerTeam] += 1;
      }
    } else if (summary.passedA) {
      aFailCounts[prev.declarerTeam] = 0;
    }
  }

  let phase: GameState['phase'] = 'playing';
  let firstSeat: Seat = p1;
  let tribute: TributeState | null = null;

  if (prev.config.tributeEnabled) {
    const kind: 'single' | 'double' = summary.isDoubleDown ? 'double' : 'single';
    const donors: Seat[] = kind === 'double' ? [p3, p4] : [p4];
    const antiSeats = findAntiTributeSeats(hands, donors);

    if (antiSeats.length > 0) {
      // 抗贡成功：不进贡，上游首圈领出
      firstSeat = p1;
      tribute = {
        kind,
        pairs: [],
        pendingTribute: [],
        pendingReturn: [],
        antiTributeSeats: antiSeats,
        prevFirst: p1,
        prevSecond: p2,
      };
      events.push({
        t: 'deal',
        round: nextRound,
        levelRank: nextLevel,
        declarerTeam: nextDeclarer,
        firstSeat,
        flipCard: null,
      });
      events.push({ t: 'antiTribute', seats: antiSeats, leader: p1 });
    } else {
      phase = 'tribute';
      const pairs: TributePair[] =
        kind === 'double'
          ? [
              { from: p3, to: null, tributeCard: null, returnCard: null },
              { from: p4, to: null, tributeCard: null, returnCard: null },
            ]
          : [{ from: p4, to: p1, tributeCard: null, returnCard: null }];
      tribute = {
        kind,
        pairs,
        pendingTribute: [...donors],
        pendingReturn: [],
        antiTributeSeats: [],
        prevFirst: p1,
        prevSecond: p2,
      };
      firstSeat = donors[0]!;
      events.push({
        t: 'deal',
        round: nextRound,
        levelRank: nextLevel,
        declarerTeam: nextDeclarer,
        firstSeat,
        flipCard: null,
      });
    }
  } else {
    events.push({
      t: 'deal',
      round: nextRound,
      levelRank: nextLevel,
      declarerTeam: nextDeclarer,
      firstSeat,
      flipCard: null,
    });
  }

  const state: GameState = {
    seed: nextSeed,
    round: nextRound,
    config: prev.config,
    teamLevels: [...summary.nextLevels],
    declarerTeam: nextDeclarer,
    levelRank: nextLevel,
    aFailCounts,
    phase,
    hands,
    turn: firstSeat,
    leader: firstSeat,
    lastPlay: null,
    tablePlays: [null, null, null, null],
    passedSeats: [],
    finishOrder: [],
    tribute,
    flipCard: null,
    roundSummary: null,
    matchWinner: null,
    playedCards: [],
    playedCount: 0,
    step: 0,
  };

  return { state, events };
}

function activeSeats(hands: readonly (readonly CardId[])[]): Seat[] {
  return ALL_SEATS.filter((s) => hands[s]!.length > 0);
}

function nextActiveSeat(from: Seat, hands: readonly (readonly CardId[])[]): Seat {
  let cur = nextSeat(from);
  for (let i = 0; i < 4; i++) {
    if (hands[cur]!.length > 0) return cur;
    cur = nextSeat(cur);
  }
  return from;
}

function buildRoundSummary(state: GameState, finishOrder: [Seat, Seat, Seat, Seat]): {
  summary: RoundSummary;
  matchWinner: Team | null;
} {
  const first = finishOrder[0];
  const winningTeam = teamOf(first);
  const partner = partnerOf(first);
  const partnerPlace = (finishOrder.indexOf(partner) + 1) as 2 | 3 | 4;
  const isDoubleDown = partnerPlace === 2;
  const levelGain: 1 | 2 | 3 = partnerPlace === 2 ? 3 : partnerPlace === 3 ? 2 : 1;

  const prevLevels: [LevelRank, LevelRank] = [state.teamLevels[0], state.teamLevels[1]];
  const nextLevels: [LevelRank, LevelRank] = [state.teamLevels[0], state.teamLevels[1]];

  const declarerTeam = state.declarerTeam;
  const declarerWasOnA = state.levelRank === 14;
  const declarerWon = declarerTeam === winningTeam;
  let passedA = false;
  let failedA = false;
  let aResetToTwo = false;
  let matchWinner: Team | null = null;

  if (state.config.mode === 'fastFour') {
    // 四副快赛：正常升级（最高至 A，过 A 提前获胜，否则打完 maxRounds 比级数）
    if (declarerWasOnA && declarerWon) {
      if (partnerPlace !== 4) {
        passedA = true;
        matchWinner = winningTeam;
      } else {
        failedA = true;
      }
    } else {
      if (declarerWasOnA && !declarerWon) {
        failedA = true;
      }
      nextLevels[winningTeam] = Math.min(14, prevLevels[winningTeam] + levelGain) as LevelRank;
    }

    if (matchWinner === null && state.round >= state.config.maxRounds) {
      if (nextLevels[0] > nextLevels[1]) matchWinner = 0;
      else if (nextLevels[1] > nextLevels[0]) matchWinner = 1;
      else matchWinner = winningTeam; // 同级时最后一副头游方胜
    }
  } else {
    // 经典过 A 赛制（规则第二条第 13 款：A 级必打；过 A 需庄家拿头游且搭档不为下游）
    if (declarerWasOnA && declarerWon) {
      if (partnerPlace !== 4) {
        passedA = true;
        matchWinner = winningTeam;
      } else {
        failedA = true;
        const failCountAfter = state.aFailCounts[declarerTeam] + 1;
        if (state.config.maxAFailBeforeReset > 0 && failCountAfter >= state.config.maxAFailBeforeReset) {
          aResetToTwo = true;
          nextLevels[declarerTeam] = 2;
        }
      }
    } else {
      if (declarerWasOnA && !declarerWon) {
        failedA = true;
        const failCountAfter = state.aFailCounts[declarerTeam] + 1;
        if (state.config.maxAFailBeforeReset > 0 && failCountAfter >= state.config.maxAFailBeforeReset) {
          aResetToTwo = true;
          nextLevels[declarerTeam] = 2;
        }
      }
      nextLevels[winningTeam] = Math.min(14, prevLevels[winningTeam] + levelGain) as LevelRank;
    }
  }

  return {
    summary: {
      round: state.round,
      finishOrder,
      winningTeam,
      levelGain,
      isDoubleDown,
      passedA,
      failedA,
      aResetToTwo,
      prevLevels,
      nextLevels,
      nextDeclarerTeam: winningTeam,
    },
    matchWinner,
  };
}

function reduceTribute(state: GameState, seat: Seat, card: CardId): ReduceResult {
  if (state.phase !== 'tribute' || state.tribute === null) {
    throw new Error('当前不在进贡阶段');
  }
  const trib = state.tribute;
  if (!trib.pendingTribute.includes(seat)) {
    throw new Error(`座位 ${seat} 无需进贡`);
  }
  const hand = state.hands[seat];
  if (!hand.includes(card)) {
    throw new Error('进贡牌不在手牌中');
  }
  const allowed = eligibleTributeCards(hand, state.levelRank);
  if (!allowed.includes(card)) {
    throw new Error('必须进贡除红桃级牌外全手最大的牌');
  }

  const events: GameEvent[] = [{ t: 'tribute', from: seat, card }];
  const hands = state.hands.map((h) => [...h]) as GameState['hands'];
  hands[seat] = hands[seat].filter((id) => id !== card);

  const pairs = trib.pairs.map((p) => (p.from === seat ? { ...p, tributeCard: card } : { ...p }));
  const pendingTribute = trib.pendingTribute.filter((s) => s !== seat);

  if (pendingTribute.length > 0) {
    // 双贡尚有一人未进贡
    const nextState: GameState = {
      ...state,
      hands,
      turn: pendingTribute[0]!,
      tribute: { ...trib, pairs, pendingTribute },
      step: state.step + 1,
    };
    return { state: nextState, events };
  }

  // 所有进贡者已亮牌 -> 分配给接收者并进入还贡阶段
  if (trib.kind === 'single') {
    const p = pairs[0]!;
    const receiver = p.to!;
    hands[receiver] = sortHand([...hands[receiver], p.tributeCard!], state.levelRank);
    events.push({
      t: 'tributeAssigned',
      pairs: [{ from: p.from, to: receiver, card: p.tributeCard! }],
    });
    const nextState: GameState = {
      ...state,
      phase: 'returnTribute',
      hands,
      turn: receiver,
      tribute: {
        ...trib,
        pairs,
        pendingTribute: [],
        pendingReturn: [receiver],
      },
      step: state.step + 1,
    };
    return { state: nextState, events };
  }

  // 双贡分配（规则第十条第 3 款）：上游拿较大牌，二游拿较小牌；同点则按顺时针方向进贡
  const pA = pairs[0]!;
  const pB = pairs[1]!;
  const powA = cardPower(pA.tributeCard!, state.levelRank);
  const powB = cardPower(pB.tributeCard!, state.levelRank);

  if (powA > powB) {
    pA.to = trib.prevFirst;
    pB.to = trib.prevSecond;
  } else if (powB > powA) {
    pB.to = trib.prevFirst;
    pA.to = trib.prevSecond;
  } else {
    // 牌点相同：按顺时针方向进贡（逆时针顺序为 0->1->2->3，故顺时针为 (s+3)%4，必为对手之一）
    pA.to = clockwiseSeat(pA.from);
    pB.to = clockwiseSeat(pB.from);
  }

  hands[pA.to] = sortHand([...hands[pA.to], pA.tributeCard!], state.levelRank);
  hands[pB.to] = sortHand([...hands[pB.to], pB.tributeCard!], state.levelRank);

  events.push({
    t: 'tributeAssigned',
    pairs: [
      { from: pA.from, to: pA.to, card: pA.tributeCard! },
      { from: pB.from, to: pB.to, card: pB.tributeCard! },
    ],
  });

  const pendingReturn: Seat[] = [trib.prevFirst, trib.prevSecond];
  const nextState: GameState = {
    ...state,
    phase: 'returnTribute',
    hands,
    turn: pendingReturn[0]!,
    tribute: {
      ...trib,
      pairs,
      pendingTribute: [],
      pendingReturn,
    },
    step: state.step + 1,
  };
  return { state: nextState, events };
}

function reduceReturnTribute(state: GameState, seat: Seat, card: CardId): ReduceResult {
  if (state.phase !== 'returnTribute' || state.tribute === null) {
    throw new Error('当前不在还贡阶段');
  }
  const trib = state.tribute;
  if (!trib.pendingReturn.includes(seat)) {
    throw new Error(`座位 ${seat} 无需还贡`);
  }
  const hand = state.hands[seat];
  if (!hand.includes(card)) {
    throw new Error('还贡牌不在手牌中');
  }
  const allowed = eligibleReturnCards(hand, state.levelRank);
  if (!allowed.includes(card)) {
    throw new Error('还贡牌必须不超过 10（不含级牌），若无则还最小牌');
  }

  const targetPairIdx = trib.pairs.findIndex((p) => p.to === seat && p.returnCard === null);
  if (targetPairIdx < 0) {
    throw new Error('未找到对应的进贡记录');
  }

  const pairs = trib.pairs.map((p, idx) =>
    idx === targetPairIdx ? { ...p, returnCard: card } : { ...p },
  );
  const donor = pairs[targetPairIdx]!.from;

  const hands = state.hands.map((h) => [...h]) as GameState['hands'];
  hands[seat] = hands[seat].filter((id) => id !== card);
  hands[donor] = sortHand([...hands[donor], card], state.levelRank);

  const pendingReturn = trib.pendingReturn.filter((s) => s !== seat);
  const events: GameEvent[] = [{ t: 'returnTribute', from: seat, to: donor, card }];

  if (pendingReturn.length > 0) {
    const nextState: GameState = {
      ...state,
      hands,
      turn: pendingReturn[0]!,
      tribute: { ...trib, pairs, pendingReturn },
      step: state.step + 1,
    };
    return { state: nextState, events };
  }

  // 还贡全部完成 -> 进贡给上游者首圈领出（规则第十条第 2/3 款）
  const pairToFirst = pairs.find((p) => p.to === trib.prevFirst) ?? pairs[0]!;
  const firstLeader = pairToFirst.from;

  const nextState: GameState = {
    ...state,
    phase: 'playing',
    hands,
    turn: firstLeader,
    leader: firstLeader,
    lastPlay: null,
    tablePlays: [null, null, null, null],
    passedSeats: [],
    tribute: { ...trib, pairs, pendingReturn: [] },
    step: state.step + 1,
  };
  return { state: nextState, events };
}

function reducePlay(
  state: GameState,
  seat: Seat,
  cards: readonly CardId[],
  comboType?: Combo['type'],
  mainPower?: number,
): ReduceResult {
  if (state.phase !== 'playing') {
    throw new Error('当前不在出牌阶段');
  }
  if (state.turn !== seat) {
    throw new Error(`未轮到座位 ${seat} 出牌`);
  }
  const hand = state.hands[seat];
  if (cards.length === 0) {
    throw new Error('至少选择一张牌');
  }
  const cardSet = new Set(cards);
  if (cardSet.size !== cards.length) {
    throw new Error('选牌存在重复');
  }
  for (const id of cards) {
    if (!hand.includes(id)) {
      throw new Error('选牌不在手牌中');
    }
  }

  const target = state.lastPlay ? state.lastPlay.combo : null;
  const combo = pickSelectedCombo(cards, state.levelRank, target, {
    type: comboType,
    mainPower,
  });
  if (combo === null) {
    throw new Error(target ? '所选牌型无法压制上家' : '所选牌不构成合法牌型');
  }

  const hands = state.hands.map((h) => [...h]) as GameState['hands'];
  hands[seat] = hand.filter((id) => !cardSet.has(id));
  const remaining = hands[seat].length;

  const tablePlays: GameState['tablePlays'] =
    state.lastPlay === null ? [null, null, null, null] : [...state.tablePlays];
  tablePlays[seat] = combo;

  const events: GameEvent[] = [{ t: 'play', seat, combo, remaining }];

  // 规则第十一条：余牌 <= 10 张立即报牌
  if (remaining > 0 && remaining <= 10) {
    events.push({ t: 'report', seat, remaining });
  }

  const finishOrder = [...state.finishOrder];
  if (remaining === 0) {
    finishOrder.push(seat);
    events.push({ t: 'finish', seat, place: finishOrder.length as 1 | 2 | 3 | 4 });

    // 检查牌局自然结束（规则第八条第 4 款）：
    // 1) 同方两人包揽头游与二游（双下）
    // 2) 三人出完手牌，最后一人自然为下游
    const isDoubleDownNow =
      finishOrder.length === 2 && teamOf(finishOrder[0]!) === teamOf(finishOrder[1]!);

    if (isDoubleDownNow || finishOrder.length >= 3) {
      const remSeats = ALL_SEATS.filter((s) => !finishOrder.includes(s)).sort(
        (a, b) => hands[a].length - hands[b].length || a - b,
      );
      const finalOrder = [...finishOrder, ...remSeats] as [Seat, Seat, Seat, Seat];
      if (!isDoubleDownNow && remSeats.length === 1) {
        events.push({ t: 'finish', seat: remSeats[0]!, place: 4 });
      }

      const { summary, matchWinner } = buildRoundSummary(state, finalOrder);
      if (matchWinner !== null) {
        events.push({ t: 'matchOver', winner: matchWinner, summary });
      } else {
        events.push({ t: 'roundOver', summary });
      }

      const nextState: GameState = {
        ...state,
        phase: matchWinner !== null ? 'matchOver' : 'roundOver',
        hands,
        lastPlay: { seat, combo },
        tablePlays,
        passedSeats: [],
        finishOrder: finalOrder,
        roundSummary: summary,
        matchWinner,
        playedCards: [...state.playedCards, ...combo.cards],
        playedCount: state.playedCount + combo.cards.length,
        step: state.step + 1,
      };
      return { state: nextState, events };
    }
  }

  // 流转到下一个仍有手牌的玩家
  const nextTurn = nextActiveSeat(seat, hands);
  const nextState: GameState = {
    ...state,
    hands,
    turn: nextTurn,
    lastPlay: { seat, combo },
    tablePlays,
    passedSeats: [],
    finishOrder,
    playedCards: [...state.playedCards, ...combo.cards],
    playedCount: state.playedCount + combo.cards.length,
    step: state.step + 1,
  };
  return { state: nextState, events };
}

function reducePass(state: GameState, seat: Seat): ReduceResult {
  if (state.phase !== 'playing') {
    throw new Error('当前不在出牌阶段');
  }
  if (state.turn !== seat) {
    throw new Error(`未轮到座位 ${seat} 表态`);
  }
  if (state.lastPlay === null) {
    throw new Error('领出牌权不可过牌');
  }

  const events: GameEvent[] = [{ t: 'pass', seat }];
  const tablePlays: GameState['tablePlays'] = [...state.tablePlays];
  tablePlays[seat] = 'pass';
  const passedSeats = state.passedSeats.includes(seat)
    ? [...state.passedSeats]
    : [...state.passedSeats, seat];

  const owner = state.lastPlay.seat;
  const ownerFinished = state.hands[owner].length === 0;
  const othersActive = activeSeats(state.hands).filter((s) => s !== owner);
  const allOthersPassed = othersActive.every((s) => passedSeats.includes(s));

  if (allOthersPassed) {
    // 本圈结束：若出牌者已出完最后一手牌，规则第九条「借风出牌」由搭档领出
    let nextLeader = owner;
    let catchWind = false;
    if (ownerFinished) {
      const partner = partnerOf(owner);
      nextLeader = state.hands[partner].length > 0 ? partner : nextActiveSeat(owner, state.hands);
      catchWind = nextLeader === partner;
    }

    events.push({ t: 'trickClear', nextLeader, catchWind });

    const nextState: GameState = {
      ...state,
      turn: nextLeader,
      leader: nextLeader,
      lastPlay: null,
      tablePlays: [null, null, null, null],
      passedSeats: [],
      step: state.step + 1,
    };
    return { state: nextState, events };
  }

  const nextTurn = nextActiveSeat(seat, state.hands);
  const nextState: GameState = {
    ...state,
    turn: nextTurn,
    tablePlays,
    passedSeats,
    step: state.step + 1,
  };
  return { state: nextState, events };
}

/** 统一状态转移入口 */
export function reduce(state: GameState, action: Action): ReduceResult {
  switch (action.t) {
    case 'tribute':
      return reduceTribute(state, action.seat, action.card);
    case 'returnTribute':
      return reduceReturnTribute(state, action.seat, action.card);
    case 'play':
      return reducePlay(state, action.seat, action.cards, action.comboType, action.mainPower);
    case 'pass':
      return reducePass(state, action.seat);
  }
}

/** 守恒自检：四家手牌 + 已出牌数 + 未完成进贡在途牌总数恒等于 108 */
export function totalCardsInGame(state: GameState): number {
  let total = state.playedCount;
  for (const h of state.hands) total += h.length;
  if (state.phase === 'tribute' && state.tribute !== null) {
    for (const p of state.tribute.pairs) {
      if (p.tributeCard !== null) total += 1;
    }
  }
  return total;
}

export { HAND_SIZE, cardRank };
