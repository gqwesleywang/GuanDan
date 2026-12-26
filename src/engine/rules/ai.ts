/**
 * 满级掼蛋智能 AI 策略引擎（零 DOM 依赖，单机 / 联机托管 / 无头推演共用）。
 *
 * 四档平滑难度梯度（零透视他家手牌，仅基于公开局势与本家手牌推演，经镜像自对局校准）：
 * - easy   (简单)：基础组牌，偏爱先散出单对、较少顾及搭档与牌型结构、开炸偏随意
 * - normal (普通)：标准拆牌，先清多张牌型、尊重搭档大牌、基本不拆炸弹与百搭
 * - hard   (困难)：残手结构评估（不轻易拆顺拆三）、防下家报单/报双、两手必赢先控权、克制开炸
 * - master (大师)：多路径最优拆牌（百搭凑同花顺/升高级炸弹/补长牌）、公开记牌与动态大牌（Boss Card）识别、
 *                  全候选残手与节奏净收益评估、队友攻守角色切换（头游后冲双上 / 精准喂牌）、精准炸弹时机与最优进还贡
 */

import {
  cardPower,
  cardRank,
  isWildcard,
  nextSeat,
  partnerOf,
  rankPower,
  seqValueToRank,
  teamOf,
} from '../cards.ts';
import {
  analyzeCombos,
  beats,
  findBeatingCombos,
  findStraightFlushes,
} from './combos.ts';
import { getAiParams } from './aiParams.ts';
import type { AiStrategyParams } from './aiParams.ts';
import { eligibleReturnCards, eligibleTributeCards } from './tribute.ts';
import type { Action, AiDifficulty, CardId, Combo, GameState, LevelRank, Rank, Seat } from '../types.ts';

export interface DecomposedHand {
  bombs: Combo[];
  plates: Combo[];
  tubes: Combo[];
  straights: Combo[];
  fullHouses: Combo[];
  triples: Combo[];
  pairs: Combo[];
  singles: Combo[];
}

interface DecomposeOptions {
  useWildForBombs?: boolean;
  useWildForSF?: boolean;
  useWildForFill?: boolean;
  sequencesFirst?: boolean;
}

function groupCards(
  cards: readonly CardId[],
  levelRank: LevelRank,
): { byRank: Map<Rank, CardId[]>; wilds: CardId[] } {
  const byRank = new Map<Rank, CardId[]>();
  const wilds: CardId[] = [];
  for (const id of cards) {
    if (isWildcard(id, levelRank)) {
      wilds.push(id);
    } else {
      const r = cardRank(id);
      const arr = byRank.get(r);
      if (arr) arr.push(id);
      else byRank.set(r, [id]);
    }
  }
  return { byRank, wilds };
}

function nonBombTurns(dec: DecomposedHand): number {
  return (
    dec.plates.length +
    dec.tubes.length +
    dec.straights.length +
    dec.fullHouses.length +
    dec.triples.length +
    dec.pairs.length +
    dec.singles.length
  );
}

interface PublicCardMemory {
  /** 索引 0..17：各牌力在「未知区（他家手牌）」中的剩余张数（零透视，仅基于已出牌与本家手牌） */
  unseenByPower: Int8Array;
  /** 未知区中剩余的逢人配（红桃级牌）张数 */
  unseenWilds: number;
}

function buildPublicMemory(
  playedCards: readonly CardId[],
  ownHand: readonly CardId[],
  levelRank: LevelRank,
): PublicCardMemory {
  const unseenByPower = new Int8Array(18);
  for (let r = 2; r <= 14; r++) {
    unseenByPower[r === levelRank ? 15 : r] = 8;
  }
  unseenByPower[16] = 2;
  unseenByPower[17] = 2;

  let unseenWilds = 2;
  const markSeen = (id: CardId): void => {
    const p = cardPower(id, levelRank);
    if (unseenByPower[p]! > 0) unseenByPower[p]! -= 1;
    if (isWildcard(id, levelRank) && unseenWilds > 0) unseenWilds -= 1;
  };
  for (const id of playedCards) markSeen(id);
  for (const id of ownHand) markSeen(id);
  return { unseenByPower, unseenWilds };
}

function isBossSingle(power: number, mem: PublicCardMemory): boolean {
  for (let p = power + 1; p <= 17; p++) {
    if (mem.unseenByPower[p]! > 0) return false;
  }
  return true;
}

function isBossPair(power: number, mem: PublicCardMemory): boolean {
  for (let p = power + 1; p <= 17; p++) {
    const cnt = mem.unseenByPower[p]!;
    if (p >= 15) {
      if (cnt >= 2) return false;
    } else if (cnt > 0 && cnt + mem.unseenWilds >= 2) {
      return false;
    }
  }
  return true;
}

function isBossTriple(power: number, mem: PublicCardMemory): boolean {
  for (let p = power + 1; p <= 15; p++) {
    const cnt = mem.unseenByPower[p]!;
    if (p === 15) {
      if (cnt >= 3) return false;
    } else if (cnt > 0 && cnt + mem.unseenWilds >= 3) {
      return false;
    }
  }
  return true;
}

function isBossCombo(c: Combo, mem: PublicCardMemory): boolean {
  if (c.type === 'single') return isBossSingle(c.mainPower, mem);
  if (c.type === 'pair') return isBossPair(c.mainPower, mem);
  if (c.type === 'triple' || c.type === 'fullHouse') return isBossTriple(c.mainPower, mem);
  return false;
}

/** 评估拆牌后的手牌代价（越低越强：手数越少、炸弹/控制牌越多、弱散牌越少越好） */
function evaluateDecomposed(
  dec: DecomposedHand,
  levelRank: LevelRank,
  mem?: PublicCardMemory,
): number {
  let cost = nonBombTurns(dec) * 100;

  // 炸弹价值：既夺牌权又减手数
  for (const b of dec.bombs) {
    if (b.type === 'kingBomb') cost -= 240;
    else if (b.type === 'straightFlush') cost -= 168;
    else if (b.bombTier >= 4) cost -= 190 + (b.bombTier - 4) * 24;
    else if (b.bombTier === 2) cost -= 134; // 5炸
    else cost -= 98; // 4炸
  }

  // 控制牌加分 & 弱散牌扣分（大师模式结合公开记牌动态识别绝张大牌）
  for (const s of dec.singles) {
    const p = s.mainPower;
    if (mem && isBossSingle(p, mem)) cost -= 46;
    else if (p === 17) cost -= 44; // 大王
    else if (p === 16) cost -= 29; // 小王
    else if (p === 15) cost -= 19; // 级牌
    else if (p === 14) cost -= 10; // A
    else if (p <= 8) cost += 18;
    else if (p <= 10) cost += 9;
  }

  for (const pr of dec.pairs) {
    const p = pr.mainPower;
    if (mem && isBossPair(p, mem)) cost -= 52;
    else if (p >= 16) cost -= 48;
    else if (p === 15) cost -= 32;
    else if (p === 14) cost -= 17;
    else if (p === 13) cost -= 8;
    else if (p <= 7) cost += 11;
  }

  for (const tr of dec.triples) {
    const p = tr.mainPower;
    if (mem && isBossTriple(p, mem)) cost -= 28;
    else if (p >= 14) cost -= 16;
    else if (p <= 8) cost += 10;
  }

  for (const fh of dec.fullHouses) {
    if (mem && isBossTriple(fh.mainPower, mem)) cost -= 26;
    else if (fh.mainPower >= 14) cost -= 15;
    else if (fh.mainPower <= 6) cost += 4;
  }

  for (const st of dec.straights) {
    if (st.mainPower >= 9) cost -= 13;
  }
  for (const tb of dec.tubes) {
    if (tb.mainPower >= 10) cost -= 13;
  }
  for (const pl of dec.plates) {
    if (pl.mainPower >= 11) cost -= 15;
  }

  void levelRank;
  return cost;
}

function decomposeWithStrategy(
  hand: readonly CardId[],
  levelRank: LevelRank,
  opts: DecomposeOptions,
): DecomposedHand {
  const used = new Set<CardId>();
  const take = (cards: readonly CardId[]): void => {
    for (const id of cards) used.add(id);
  };
  const avail = (): CardId[] => hand.filter((id) => !used.has(id));

  const out: DecomposedHand = {
    bombs: [],
    plates: [],
    tubes: [],
    straights: [],
    fullHouses: [],
    triples: [],
    pairs: [],
    singles: [],
  };

  // 1. 天王炸
  const sjs = hand.filter((id) => cardRank(id) === 15);
  const bjs = hand.filter((id) => cardRank(id) === 16);
  if (sjs.length === 2 && bjs.length === 2) {
    const kb = analyzeCombos([...sjs, ...bjs], levelRank)[0];
    if (kb) {
      out.bombs.push(kb);
      take(kb.cards);
    }
  }

  // 2. 自然同花顺（0百搭）
  for (const sf of findStraightFlushes(avail(), levelRank)) {
    if (sf.wildBindings.length === 0 && sf.cards.every((id) => !used.has(id))) {
      out.bombs.push(sf);
      take(sf.cards);
    }
  }

  // 3. 自然 4+ 张炸弹
  {
    const { byRank } = groupCards(avail(), levelRank);
    for (const [r, arr] of byRank) {
      if (r < 15 && arr.length >= 4) {
        const b = analyzeCombos(arr, levelRank)[0];
        if (b) {
          out.bombs.push(b);
          take(arr);
        }
      }
    }
  }

  // 3b. 百搭同花顺（大师：优先用 1 张百搭凑同花顺）
  if (opts.useWildForSF) {
    for (const sf of findStraightFlushes(avail(), levelRank)) {
      if (sf.wildBindings.length === 1 && sf.cards.every((id) => !used.has(id))) {
        out.bombs.push(sf);
        take(sf.cards);
      }
    }
  }

  const extractStraights = (): void => {
    for (let pass = 0; pass < 3; pass++) {
      const { byRank } = groupCards(avail(), levelRank);
      let found = false;
      for (let low = 1; low <= 10; low++) {
        const seq: CardId[] = [];
        for (let off = 0; off < 5; off++) {
          const r = seqValueToRank(low + off);
          const arr = byRank.get(r);
          if (arr && arr.length > 0 && arr.length <= 2) {
            seq.push(arr[0]!);
          }
        }
        if (seq.length === 5) {
          const c = analyzeCombos(seq, levelRank)[0];
          if (c && c.type === 'straight') {
            out.straights.push(c);
            take(seq);
            found = true;
            break;
          }
        }
      }
      if (!found) break;
    }
  };

  const extractPlatesAndTubes = (): void => {
    // 钢板
    {
      const { byRank } = groupCards(avail(), levelRank);
      for (let low = 1; low <= 13; low++) {
        const a0 = byRank.get(seqValueToRank(low));
        const a1 = byRank.get(seqValueToRank(low + 1));
        if (a0 && a1 && a0.length === 3 && a1.length === 3) {
          const c = analyzeCombos([...a0, ...a1], levelRank).find((x) => x.type === 'plate');
          if (c && c.cards.every((id) => !used.has(id))) {
            out.plates.push(c);
            take(c.cards);
          }
        }
      }
    }
    // 三连对
    {
      const { byRank } = groupCards(avail(), levelRank);
      for (let low = 1; low <= 12; low++) {
        const a0 = byRank.get(seqValueToRank(low));
        const a1 = byRank.get(seqValueToRank(low + 1));
        const a2 = byRank.get(seqValueToRank(low + 2));
        if (a0 && a1 && a2 && a0.length === 2 && a1.length === 2 && a2.length === 2) {
          const c = analyzeCombos([...a0, ...a1, ...a2], levelRank).find((x) => x.type === 'tube');
          if (c && c.cards.every((id) => !used.has(id))) {
            out.tubes.push(c);
            take(c.cards);
          }
        }
      }
    }
  };

  if (opts.sequencesFirst) {
    extractStraights();
    extractPlatesAndTubes();
  } else {
    extractPlatesAndTubes();
    extractStraights();
  }

  // 7. 剩余三同张、对子、单张 + 逢人配择优补强
  {
    const { byRank, wilds } = groupCards(avail(), levelRank);
    const sortedRanks = [...byRank.keys()].sort(
      (a, b) => rankPower(a, levelRank) - rankPower(b, levelRank),
    );
    const rawTriples: CardId[][] = [];
    const rawPairs: CardId[][] = [];
    const rawSingles: CardId[][] = [];

    for (const r of sortedRanks) {
      const arr = byRank.get(r)!;
      if (arr.length === 3) rawTriples.push(arr);
      else if (arr.length === 2) rawPairs.push(arr);
      else if (arr.length === 1) rawSingles.push(arr);
    }

    const remWilds = [...wilds];

    if (opts.useWildForBombs) {
      while (remWilds.length > 0 && rawTriples.length > 0) {
        const topTriple = rawTriples.pop()!;
        const w = remWilds.pop()!;
        const b = analyzeCombos([...topTriple, w], levelRank)[0];
        if (b && b.type === 'bomb') {
          out.bombs.push(b);
        } else {
          rawTriples.push(topTriple);
          remWilds.push(w);
          break;
        }
      }

      // 大师：剩余百搭升级 5 炸 -> 6 炸（压同花顺），或 4 炸 -> 5 炸
      if (remWilds.length > 0 && opts.useWildForSF) {
        const upgradeIdx = out.bombs.findIndex(
          (b) => b.type === 'bomb' && (b.length === 5 || b.length === 4),
        );
        if (upgradeIdx >= 0) {
          const baseBomb = out.bombs[upgradeIdx]!;
          const w = remWilds.pop()!;
          const upgraded = analyzeCombos([...baseBomb.cards, w], levelRank).find(
            (x) => x.type === 'bomb',
          );
          if (upgraded) {
            out.bombs[upgradeIdx] = upgraded;
          } else {
            remWilds.push(w);
          }
        }
      }

      // 大师：若剩 2 张百搭且有大对子，直接升成 4 炸
      if (remWilds.length === 2 && opts.useWildForFill && rawPairs.length > 0) {
        const topPair = rawPairs[rawPairs.length - 1]!;
        if (cardRank(topPair[0]!) < 15) {
          const b = analyzeCombos([...topPair, ...remWilds], levelRank).find((x) => x.type === 'bomb');
          if (b) {
            rawPairs.pop();
            remWilds.length = 0;
            out.bombs.push(b);
          }
        }
      }
    }

    // 大师：剩余百搭若能补成 4+1 顺子（消化 4 张散单），大幅减手数
    if (opts.useWildForFill && remWilds.length > 0 && rawSingles.length >= 4) {
      const singleByRank = new Map<Rank, number>();
      for (let i = 0; i < rawSingles.length; i++) {
        const r = cardRank(rawSingles[i]![0]!);
        if (r < 15) singleByRank.set(r, i);
      }
      for (let low = 1; low <= 10 && remWilds.length > 0; low++) {
        const hitIndices: number[] = [];
        for (let off = 0; off < 5; off++) {
          const idx = singleByRank.get(seqValueToRank(low + off));
          if (idx !== undefined) hitIndices.push(idx);
        }
        if (hitIndices.length === 4) {
          const cards = [...hitIndices.map((i) => rawSingles[i]![0]!), remWilds[remWilds.length - 1]!];
          const st = analyzeCombos(cards, levelRank).find((x) => x.type === 'straight');
          if (st) {
            remWilds.pop();
            out.straights.push(st);
            const drop = new Set(hitIndices);
            const nextSingles = rawSingles.filter((_, idx) => !drop.has(idx));
            rawSingles.length = 0;
            rawSingles.push(...nextSingles);
            break;
          }
        }
      }
    }

    // 大师：若仍剩 1 张百搭且至少有 2 个非王对子，升级大对子配小对子成三带二（净减 2 手）
    if (opts.useWildForFill && remWilds.length === 1 && rawPairs.length >= 2) {
      let highIdx = -1;
      for (let idx = rawPairs.length - 1; idx >= 0; idx--) {
        if (cardRank(rawPairs[idx]![0]!) < 15) {
          highIdx = idx;
          break;
        }
      }
      const lowIdx = rawPairs.findIndex(
        (pair, idx) => idx !== highIdx && cardPower(pair[0]!, levelRank) <= 13,
      );
      if (highIdx >= 0 && lowIdx >= 0) {
        const w = remWilds[0]!;
        const fh = analyzeCombos([...rawPairs[highIdx]!, w, ...rawPairs[lowIdx]!], levelRank).find(
          (x) => x.type === 'fullHouse',
        );
        if (fh) {
          remWilds.pop();
          out.fullHouses.push(fh);
          const drop = new Set([highIdx, lowIdx]);
          const nextPairs = rawPairs.filter((_, idx) => !drop.has(idx));
          rawPairs.length = 0;
          rawPairs.push(...nextPairs);
        }
      }
    }

    // 三同张配小对子成三带二
    for (const tri of rawTriples) {
      const smallPairIdx = rawPairs.findIndex(
        (pair) => cardPower(pair[0]!, levelRank) <= 13,
      );
      if (smallPairIdx >= 0) {
        const pair = rawPairs.splice(smallPairIdx, 1)[0]!;
        const fh = analyzeCombos([...tri, ...pair], levelRank).find((x) => x.type === 'fullHouse');
        if (fh) {
          out.fullHouses.push(fh);
          continue;
        }
      }
      const c = analyzeCombos(tri, levelRank)[0];
      if (c) out.triples.push(c);
    }

    for (const p of rawPairs) {
      const c = analyzeCombos(p, levelRank)[0];
      if (c) out.pairs.push(c);
    }
    for (const s of rawSingles) {
      const c = analyzeCombos(s, levelRank)[0];
      if (c) out.singles.push(c);
    }
    if (remWilds.length === 2) {
      const c = analyzeCombos(remWilds, levelRank)[0];
      if (c) out.pairs.push(c);
    } else if (remWilds.length === 1) {
      const c = analyzeCombos(remWilds, levelRank)[0];
      if (c) out.singles.push(c);
    }
  }

  out.bombs.sort((a, b) => a.bombTier - b.bombTier || a.mainPower - b.mainPower);
  return out;
}

/** 将手牌拆解成若干手牌（默认标准模式，供外部与提示复用） */
export function decomposeHand(hand: readonly CardId[], levelRank: LevelRank): DecomposedHand {
  return decomposeWithStrategy(hand, levelRank, {
    useWildForBombs: true,
    useWildForSF: false,
    useWildForFill: false,
    sequencesFirst: true,
  });
}

/** 大师级多路径最优拆牌（对比多种提取顺序与百搭分配方案，选残手代价最低者） */
function decomposeOptimal(
  hand: readonly CardId[],
  levelRank: LevelRank,
  mem?: PublicCardMemory,
): DecomposedHand {
  const candidates: DecomposedHand[] = [
    decomposeWithStrategy(hand, levelRank, {
      useWildForBombs: true,
      useWildForSF: true,
      useWildForFill: true,
      sequencesFirst: false,
    }),
    decomposeWithStrategy(hand, levelRank, {
      useWildForBombs: true,
      useWildForSF: true,
      useWildForFill: true,
      sequencesFirst: true,
    }),
    decomposeWithStrategy(hand, levelRank, {
      useWildForBombs: true,
      useWildForSF: false,
      useWildForFill: true,
      sequencesFirst: false,
    }),
  ];
  let best = candidates[0]!;
  let bestCost = evaluateDecomposed(best, levelRank, mem);
  for (let i = 1; i < candidates.length; i++) {
    const c = evaluateDecomposed(candidates[i]!, levelRank, mem);
    if (c < bestCost) {
      bestCost = c;
      best = candidates[i]!;
    }
  }
  return best;
}

function handCostStandard(hand: readonly CardId[], levelRank: LevelRank): number {
  if (hand.length === 0) return -1000;
  return evaluateDecomposed(decomposeHand(hand, levelRank), levelRank);
}

function handCostMaster(
  hand: readonly CardId[],
  levelRank: LevelRank,
  mem?: PublicCardMemory,
): number {
  if (hand.length === 0) return -1000;
  return evaluateDecomposed(decomposeOptimal(hand, levelRank, mem), levelRank, mem);
}

function removeCards(hand: readonly CardId[], cards: readonly CardId[]): CardId[] {
  const rm = new Set(cards);
  return hand.filter((id) => !rm.has(id));
}

/** 领出牌候选建议（按实战出牌优先级排序，也可供 UI「提示」复用） */
export function suggestLeadCombos(
  hand: readonly CardId[],
  levelRank: LevelRank,
  partnerRemaining?: number,
): Combo[] {
  const whole = analyzeCombos(hand, levelRank);
  if (whole.length > 0) return [whole[0]!];

  const dec = decomposeOptimal(hand, levelRank);
  const candidates: Combo[] = [];

  if (partnerRemaining === 1 && dec.singles.length > 0) {
    candidates.push(dec.singles[0]!);
  }
  if (partnerRemaining === 2 && dec.pairs.length > 0) {
    candidates.push(dec.pairs[0]!);
  }
  if (partnerRemaining === 3 && dec.triples.length > 0) {
    candidates.push(dec.triples[0]!);
  }

  candidates.push(
    ...dec.straights,
    ...dec.tubes,
    ...dec.plates,
    ...dec.fullHouses,
    ...dec.triples,
    ...dec.pairs,
    ...dec.singles,
    ...dec.bombs,
  );

  const seen = new Set<string>();
  return candidates.filter((c) => {
    const k = `${c.type}:${c.cards.join(',')}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function toPlayAction(seat: Seat, c: Combo): Action {
  return {
    t: 'play',
    seat,
    cards: c.cards,
    comboType: c.type,
    mainPower: c.mainPower,
  };
}

function chooseTributeCard(
  hand: readonly CardId[],
  levelRank: LevelRank,
  difficulty: AiDifficulty,
): CardId {
  const eligible = eligibleTributeCards(hand, levelRank);
  if (eligible.length === 1) return eligible[0]!;
  if (difficulty === 'easy') return eligible[0]!;

  if (difficulty === 'master') {
    let best = eligible[0]!;
    let bestCost = Infinity;
    for (const id of eligible) {
      const c = handCostMaster(removeCards(hand, [id]), levelRank);
      if (c < bestCost) {
        bestCost = c;
        best = id;
      }
    }
    return best;
  }

  const sfs = findStraightFlushes(hand, levelRank);
  const sfCards = new Set<CardId>(sfs.flatMap((c) => c.cards));
  const safe = eligible.find((id) => !sfCards.has(id));
  return safe ?? eligible[0]!;
}

function chooseReturnCard(
  hand: readonly CardId[],
  levelRank: LevelRank,
  difficulty: AiDifficulty,
): CardId {
  const eligible = eligibleReturnCards(hand, levelRank);
  if (eligible.length === 1) return eligible[0]!;

  if (difficulty === 'easy') {
    return [...eligible].sort((a, b) => cardPower(b, levelRank) - cardPower(a, levelRank))[0]!;
  }

  if (difficulty === 'master') {
    let best = eligible[0]!;
    let bestScore = Infinity;
    for (const id of eligible) {
      const remCost = handCostMaster(removeCards(hand, [id]), levelRank);
      const giftPenalty = cardPower(id, levelRank) * 2.5;
      const score = remCost + giftPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = id;
      }
    }
    return best;
  }

  const counts = new Map<Rank, number>();
  for (const id of hand) {
    if (!isWildcard(id, levelRank)) {
      const r = cardRank(id);
      counts.set(r, (counts.get(r) ?? 0) + 1);
    }
  }
  const sfCards = new Set<CardId>(findStraightFlushes(hand, levelRank).flatMap((c) => c.cards));

  const scoreReturn = (id: CardId): number => {
    const r = cardRank(id);
    const cnt = counts.get(r) ?? 1;
    let penalty = 0;
    if (cnt >= 4) penalty += 100;
    else if (cnt === 3) penalty += 45;
    else if (cnt === 2) penalty += 18;
    if (sfCards.has(id)) penalty += 60;
    return penalty + cardPower(id, levelRank);
  };

  return [...eligible].sort((a, b) => scoreReturn(a) - scoreReturn(b))[0]!;
}

/* ------------------------------------------------------------------ */
/* 各难度领出策略                                                       */
/* ------------------------------------------------------------------ */

function chooseLead(
  state: GameState,
  seat: Seat,
  difficulty: AiDifficulty,
  params: AiStrategyParams,
): Action {
  const hand = state.hands[seat];
  const levelRank = state.levelRank;

  const whole = analyzeCombos(hand, levelRank);
  if (whole.length > 0) return toPlayAction(seat, whole[0]!);

  const partner = partnerOf(seat);
  const partnerRem = state.hands[partner].length;
  const opp1 = nextSeat(seat);
  const opp2 = partnerOf(opp1);
  const opp1Rem = state.hands[opp1].length;
  const opp2Rem = state.hands[opp2].length;

  // 1. 简单 AI：偏爱先散出单对，偶尔出长牌，不主动喂搭档
  if (difficulty === 'easy') {
    const dec = decomposeWithStrategy(hand, levelRank, {
      useWildForBombs: params.useWildForBombs,
      useWildForSF: params.useWildForSF,
      useWildForFill: params.useWildForFill,
      sequencesFirst: true,
    });
    const longCombos = [...dec.straights, ...dec.tubes, ...dec.plates, ...dec.fullHouses];
    if (longCombos.length > 0 && (state.step + seat) % 2 === 0) {
      return toPlayAction(seat, longCombos[0]!);
    }
    const easyOrder = [
      ...dec.singles,
      ...dec.pairs,
      ...dec.triples,
      ...dec.fullHouses,
      ...dec.straights,
      ...dec.tubes,
      ...dec.plates,
      ...dec.bombs,
    ];
    if (dec.singles.length >= 3 && (state.step + seat) % 3 === 0) {
      return toPlayAction(seat, dec.singles[Math.min(2, dec.singles.length - 1)]!);
    }
    return toPlayAction(seat, easyOrder[0]!);
  }

  // 2. 普通 AI：标准拆牌 + 基本喂搭档（1/2张）
  if (difficulty === 'normal') {
    const dec = decomposeHand(hand, levelRank);
    if (partnerRem === 1 && dec.singles.length > 0) return toPlayAction(seat, dec.singles[0]!);
    if (partnerRem === 2 && dec.pairs.length > 0) return toPlayAction(seat, dec.pairs[0]!);
    const order = [
      ...dec.straights,
      ...dec.tubes,
      ...dec.plates,
      ...dec.fullHouses,
      ...dec.triples,
      ...dec.pairs,
      ...dec.singles,
      ...dec.bombs,
    ];
    return toPlayAction(seat, order[0]!);
  }

  // 3. 困难 AI：标准拆牌 + 防下家报单/报双 + 两手必赢
  if (difficulty === 'hard') {
    const dec = decomposeHand(hand, levelRank);
    const turns = nonBombTurns(dec);
    if (turns === 1 && dec.bombs.length >= 1) {
      return toPlayAction(seat, dec.bombs[dec.bombs.length - 1]!);
    }
    if (partnerRem === 1 && dec.singles.length > 0 && opp1Rem !== 1) {
      return toPlayAction(seat, dec.singles[0]!);
    }
    if (partnerRem === 2 && dec.pairs.length > 0 && opp1Rem !== 2) {
      return toPlayAction(seat, dec.pairs[0]!);
    }
    const order = [
      ...dec.straights,
      ...dec.tubes,
      ...dec.plates,
      ...dec.fullHouses,
      ...dec.triples,
      ...dec.pairs,
      ...dec.singles,
      ...dec.bombs,
    ];
    const chosen = order[0]!;
    if (opp1Rem === 1 && chosen.type === 'single' && chosen.mainPower < 13) {
      const nonSingle = order.find((c) => c.type !== 'single' && c.bombTier === 0);
      if (nonSingle) return toPlayAction(seat, nonSingle);
      const bigSingle = [...order].reverse().find((c) => c.type === 'single');
      if (bigSingle) return toPlayAction(seat, bigSingle);
    }
    if (opp1Rem === 2 && chosen.type === 'pair' && chosen.mainPower < 12) {
      const nonPair = order.find((c) => c.type !== 'pair' && c.bombTier === 0);
      if (nonPair) return toPlayAction(seat, nonPair);
    }
    return toPlayAction(seat, chosen);
  }

  // 4. 大师 AI：多路径最优拆牌 + 公开记牌动态大牌识别 + 完整控场打分与两手必胜冲刺
  const mem = params.useCardCounting ? buildPublicMemory(state.playedCards, hand, levelRank) : undefined;
  const dec = decomposeOptimal(hand, levelRank, mem);
  const turns = nonBombTurns(dec);
  const allNonBombs: Combo[] = [
    ...dec.straights,
    ...dec.tubes,
    ...dec.plates,
    ...dec.fullHouses,
    ...dec.triples,
    ...dec.pairs,
    ...dec.singles,
  ];

  // 两手必赢：1 手常规牌 + 炸弹 -> 先炸再清
  if (turns === 1 && dec.bombs.length >= 1) {
    return toPlayAction(seat, dec.bombs[dec.bombs.length - 1]!);
  }

  // 两手控权冲刺：有动态绝张大牌（Boss Card）或极强控牌时先打大牌拿牌权再清底牌（含带炸弹的 2 手冲刺）
  if (turns === 2) {
    const bossCtrl = mem ? allNonBombs.find((c) => isBossCombo(c, mem)) : undefined;
    if (bossCtrl) return toPlayAction(seat, bossCtrl);
    if (dec.bombs.length === 0) {
      const highCtrl = allNonBombs.find(
        (c) =>
          (c.type === 'single' && c.mainPower >= 16) ||
          (c.type === 'pair' && c.mainPower >= 15) ||
          (c.type === 'triple' && c.mainPower >= 15) ||
          (c.type === 'fullHouse' && c.mainPower >= 14),
      );
      if (highCtrl) return toPlayAction(seat, highCtrl);
    }
  }

  // 攻守角色切换与精准喂搭档（队友冲刺头游时，自身手数较多则转为助攻喂牌）
  if (partnerRem === 1 && opp1Rem !== 1) {
    if (dec.singles.length > 0) return toPlayAction(seat, dec.singles[0]!);
    if (turns >= 3 && dec.pairs.length > 0 && dec.pairs[0]!.mainPower <= 12) {
      const splitSingle = analyzeCombos([dec.pairs[0]!.cards[0]!], levelRank)[0];
      if (splitSingle) return toPlayAction(seat, splitSingle);
    }
  }
  if (partnerRem === 2 && dec.pairs.length > 0 && opp1Rem !== 2) {
    return toPlayAction(seat, dec.pairs[0]!);
  }
  if (partnerRem === 3 && dec.triples.length > 0 && opp1Rem !== 3) {
    return toPlayAction(seat, dec.triples[0]!);
  }
  if (partnerRem === 5 && opp1Rem > 5) {
    const feed5 = dec.straights[0] ?? dec.fullHouses[0];
    if (feed5 && feed5.mainPower <= 10) return toPlayAction(seat, feed5);
  }

  const opp1SingleDanger = opp1Rem === 1;
  const opp1PairDanger = opp1Rem === 2;
  const oppAnySingleDanger = opp1Rem === 1 || opp2Rem === 1;

  const scoreLead = (c: Combo): number => {
    let score = 0;
    switch (c.type) {
      case 'straight':
        score += 78 - c.mainPower * 3;
        break;
      case 'tube':
        score += 80 - c.mainPower * 3;
        break;
      case 'plate':
        score += 82 - c.mainPower * 2.5;
        break;
      case 'fullHouse':
        score += 70 - c.mainPower * 3;
        break;
      case 'triple':
        score += 52 - c.mainPower * 2.5;
        break;
      case 'pair':
        score += 42 - c.mainPower * 3.2;
        break;
      case 'single':
        score += 34 - c.mainPower * 3.5;
        break;
      default:
        break;
    }

    // 保留王/级牌/A 与记牌确认的动态绝张单对作为回收牌权用（避免与高牌力扣分重复叠加）
    if (c.type === 'single' && c.mainPower >= 14) score -= (c.mainPower - 13) * 20;
    if (c.type === 'pair' && c.mainPower >= 14) score -= (c.mainPower - 13) * 18;
    if (mem && turns > 2 && (c.type === 'single' || c.type === 'pair') && c.mainPower < 16 && isBossCombo(c, mem)) {
      score -= params.bossRetentionWeight;
    }

    if (opp1SingleDanger && c.type === 'single') {
      score += c.mainPower >= 14 ? 12 : -130;
    } else if (oppAnySingleDanger && c.type === 'single' && c.mainPower <= 11) {
      score -= 48;
    }

    if (opp1PairDanger && c.type === 'pair') {
      score += c.mainPower >= 13 ? 8 : -95;
    }

    if (turns <= 4 && c.mainPower <= 10 && c.length >= 2) {
      score += 14;
    }

    return score;
  };

  if (allNonBombs.length > 0) {
    let best = allNonBombs[0]!;
    let bestScore = scoreLead(best);
    for (let i = 1; i < allNonBombs.length; i++) {
      const s = scoreLead(allNonBombs[i]!);
      if (s > bestScore) {
        bestScore = s;
        best = allNonBombs[i]!;
      }
    }
    return toPlayAction(seat, best);
  }

  return toPlayAction(seat, dec.bombs[0]!);
}

/* ------------------------------------------------------------------ */
/* 各难度跟牌 / 压牌策略                                                */
/* ------------------------------------------------------------------ */

function chooseFollow(
  state: GameState,
  seat: Seat,
  difficulty: AiDifficulty,
  params: AiStrategyParams,
): Action {
  const hand = state.hands[seat];
  const levelRank = state.levelRank;
  const target = state.lastPlay!.combo;
  const owner = state.lastPlay!.seat;
  const ownerIsPartner = teamOf(owner) === teamOf(seat);

  const whole = analyzeCombos(hand, levelRank).find((c) => beats(c, target));
  if (whole) return toPlayAction(seat, whole);

  const beating = findBeatingCombos(hand, target, levelRank);
  if (beating.length === 0) return { t: 'pass', seat };

  const partner = partnerOf(seat);
  const partnerRem = state.hands[partner].length;
  const opp1 = nextSeat(seat);
  const opp2 = partnerOf(opp1);
  const opp1Rem = state.hands[opp1].length;
  const opp2Rem = state.hands[opp2].length;
  const oppMinRem = Math.min(opp1Rem || 99, opp2Rem || 99);
  const ownerRem = state.hands[owner].length;
  const oppDanger = oppMinRem <= params.oppDangerRem;
  const partnerFinished = partnerRem === 0;

  const nonBombs = beating.filter((c) => c.bombTier === 0);
  const bombs = beating.filter((c) => c.bombTier > 0);

  /* ---- 1. 简单 AI ---- */
  if (difficulty === 'easy') {
    if (ownerIsPartner) {
      if (
        target.bombTier > 0 ||
        target.mainPower >= params.partnerRespectSingle ||
        partnerRem <= params.partnerProtectRem
      ) {
        return { t: 'pass', seat };
      }
      if (nonBombs.length > 0 && (state.step + seat) % 2 === 0) {
        return toPlayAction(seat, nonBombs[0]!);
      }
      return { t: 'pass', seat };
    }
    if (nonBombs.length > 0) {
      const idx =
        nonBombs.length >= 3 && (state.step + seat) % 3 === 0
          ? Math.min(2, nonBombs.length - 1)
          : 0;
      return toPlayAction(seat, nonBombs[idx]!);
    }
    if (bombs.length > 0 && (hand.length <= 19 || target.length >= 5 || oppDanger)) {
      return toPlayAction(seat, bombs[0]!);
    }
    return { t: 'pass', seat };
  }

  /* ---- 2. 普通 AI ---- */
  if (difficulty === 'normal') {
    if (ownerIsPartner) {
      if (
        target.bombTier > 0 ||
        partnerRem <= params.partnerProtectRem ||
        (target.type === 'single' && target.mainPower >= params.partnerRespectSingle) ||
        (target.type === 'pair' && target.mainPower >= params.partnerRespectSingle - 1) ||
        target.length >= 5
      ) {
        return { t: 'pass', seat };
      }
      const gentle = nonBombs.find(
        (c) => c.wildBindings.length === 0 && c.mainPower <= 12 && hand.length <= 10,
      );
      return gentle ? toPlayAction(seat, gentle) : { t: 'pass', seat };
    }

    if (nonBombs.length > 0) {
      const pick = nonBombs[0]!;
      if (pick.wildBindings.length > 0 && !oppDanger && hand.length > 8) {
        return { t: 'pass', seat };
      }
      return toPlayAction(seat, pick);
    }

    if (bombs.length > 0) {
      const dec = decomposeHand(hand, levelRank);
      const myTurnsLeft = nonBombTurns(dec);
      if (oppDanger || myTurnsLeft <= params.bombFinishTurns || target.bombTier > 0) {
        return toPlayAction(seat, bombs[0]!);
      }
    }
    return { t: 'pass', seat };
  }

  /* ---- 3. 困难 AI（轻量结构保护 + 防下家 + 克制开炸） ---- */
  if (difficulty === 'hard') {
    if (ownerIsPartner) {
      if (
        target.bombTier > 0 ||
        partnerRem <= params.partnerProtectRem ||
        (target.type === 'single' && target.mainPower >= params.partnerRespectSingle) ||
        (target.type === 'pair' && target.mainPower >= params.partnerRespectSingle - 1) ||
        target.length >= 5
      ) {
        return { t: 'pass', seat };
      }
      const gentle = nonBombs.find(
        (c) => c.wildBindings.length === 0 && c.mainPower <= 12 && hand.length <= 8,
      );
      return gentle ? toPlayAction(seat, gentle) : { t: 'pass', seat };
    }

    if (nonBombs.length > 0) {
      if (opp1Rem === 1 && target.type === 'single') {
        return toPlayAction(seat, nonBombs[nonBombs.length - 1]!);
      }
      const baseCost = handCostStandard(hand, levelRank);
      let bestMove: Combo | null = null;
      let bestDelta = Infinity;
      const limit = Math.min(nonBombs.length, Math.max(1, params.followSearchWidth));
      for (let i = 0; i < limit; i++) {
        const c = nonBombs[i]!;
        if (c.wildBindings.length > 0 && !oppDanger && hand.length > 7) continue;
        const delta = handCostStandard(removeCards(hand, c.cards), levelRank) - baseCost;
        if (delta < bestDelta) {
          bestDelta = delta;
          bestMove = c;
        }
      }
      if (bestMove !== null && (bestDelta <= params.passThreshold || oppDanger || ownerRem <= 6)) {
        return toPlayAction(seat, bestMove);
      }
    }

    if (bombs.length > 0) {
      const dec = decomposeHand(hand, levelRank);
      const myTurnsLeft = nonBombTurns(dec);
      if (
        oppDanger ||
        myTurnsLeft <= params.bombFinishTurns ||
        (target.bombTier > 0 && (ownerRem <= 8 || myTurnsLeft <= params.bombFinishTurns + 2))
      ) {
        return toPlayAction(seat, bombs[0]!);
      }
    }
    return { t: 'pass', seat };
  }

  /* ---- 4. 大师 AI（多路径最优评估 + 公开记牌 + 攻守角色 + 精准控炸） ---- */
  const mem = params.useCardCounting ? buildPublicMemory(state.playedCards, hand, levelRank) : undefined;
  const baseDec = decomposeOptimal(hand, levelRank, mem);
  const baseCost = evaluateDecomposed(baseDec, levelRank, mem);
  const myTurnsBefore = nonBombTurns(baseDec);

  if (ownerIsPartner) {
    if (
      target.bombTier > 0 ||
      partnerRem <= params.partnerProtectRem ||
      (target.type === 'single' && target.mainPower >= params.partnerRespectSingle) ||
      (target.type === 'pair' && target.mainPower >= params.partnerRespectSingle - 1) ||
      target.length >= 5
    ) {
      return { t: 'pass', seat };
    }

    // 自己快走完（<=3手）且搭档牌还很多时，顺手接小牌冲刺
    if (myTurnsBefore <= 3 && partnerRem >= 10 && nonBombs.length > 0) {
      let bestTake: Combo | null = null;
      let bestDelta = -25;
      for (const c of nonBombs) {
        if (c.wildBindings.length > 0) continue;
        const delta = handCostMaster(removeCards(hand, c.cards), levelRank, mem) - baseCost;
        if (delta < bestDelta) {
          bestDelta = delta;
          bestTake = c;
        }
      }
      if (bestTake) return toPlayAction(seat, bestTake);
    }

    return { t: 'pass', seat };
  }

  if (nonBombs.length > 0) {
    if (opp1Rem === 1 && target.type === 'single') {
      return toPlayAction(seat, nonBombs[nonBombs.length - 1]!);
    }
    if (opp1Rem === 2 && target.type === 'pair') {
      const topPair = nonBombs[nonBombs.length - 1]!;
      if (topPair.wildBindings.length === 0 || oppDanger) {
        return toPlayAction(seat, topPair);
      }
    }

    let bestMove: Combo | null = null;
    let bestScore = Infinity;

    const limit = Math.min(nonBombs.length, Math.max(1, params.followSearchWidth));
    for (let i = 0; i < limit; i++) {
      const c = nonBombs[i]!;
      const remHand = removeCards(hand, c.cards);
      const afterCost = handCostMaster(remHand, levelRank, mem);
      const costDelta = afterCost - baseCost;

      let spendPenalty = 0;
      if (c.wildBindings.length > 0 && !oppDanger && hand.length > 7) {
        spendPenalty += 95 * c.wildBindings.length;
      }
      const cIsBoss = mem ? isBossCombo(c, mem) : false;
      if (!oppDanger && ownerRem > 9) {
        if (c.type === 'single' && c.mainPower >= 16) spendPenalty += 12;
        if (c.type === 'pair' && c.mainPower >= 15) spendPenalty += 14;
      }
      // 残局用绝张大牌稳夺牌权准备清手时给予冲刺奖励
      if (cIsBoss && myTurnsBefore <= 3) {
        spendPenalty -= params.bossSprintBonus;
      }

      const urgencyBonus =
        (ownerRem <= 6 ? -40 : 0) +
        (oppDanger ? -44 : 0) +
        (partnerFinished ? -30 : 0) +
        (partnerRem > 0 && partnerRem <= 2 ? -32 : 0);

      const totalScore = costDelta + spendPenalty + urgencyBonus;
      if (totalScore < bestScore) {
        bestScore = totalScore;
        bestMove = c;
      }
    }

    const passThreshold = oppDanger || ownerRem <= 5 ? 180 : params.passThreshold;
    if (bestMove !== null && bestScore <= passThreshold) {
      return toPlayAction(seat, bestMove);
    }
  }

  if (bombs.length > 0) {
    const bomb = bombs[0]!;
    const remAfterBomb = removeCards(hand, bomb.cards);
    const decAfterBomb = decomposeOptimal(remAfterBomb, levelRank, mem);
    const turnsAfterBomb = nonBombTurns(decAfterBomb);
    const bombsAfterBomb = decAfterBomb.bombs.length;
    const hasBossAfter = mem
      ? [...decAfterBomb.singles, ...decAfterBomb.pairs, ...decAfterBomb.triples, ...decAfterBomb.fullHouses].some(
          (c) => isBossCombo(c, mem),
        )
      : false;

    const guaranteedFinish =
      turnsAfterBomb <= 1 ||
      (turnsAfterBomb === 2 && (bombsAfterBomb >= 1 || hasBossAfter));

    const tempoPush =
      bomb.bombTier <= 2 &&
      turnsAfterBomb <= Math.max(1, params.bombFinishTurns - 1) &&
      (ownerRem <= 12 || target.length >= 5);

    const urgentStop =
      ownerRem <= 4 ||
      (ownerRem <= 6 && (target.length >= 3 || target.mainPower >= 14)) ||
      (oppDanger && ownerRem <= 7);

    const assistPartnerFinish =
      partnerRem > 0 &&
      partnerRem <= 2 &&
      bomb.bombTier <= 2 &&
      (ownerRem <= 8 || target.length >= 3);

    const counterBombWorth =
      target.bombTier > 0 &&
      (ownerRem <= 9 || turnsAfterBomb <= params.bombFinishTurns || (bombsAfterBomb >= 1 && ownerRem <= 12));

    const sprintDoubleWin =
      partnerFinished && turnsAfterBomb <= params.bombFinishTurns && (bombsAfterBomb >= 1 || ownerRem <= 9);

    const highBombHold =
      bomb.bombTier >= 3 &&
      !guaranteedFinish &&
      ownerRem > 7 &&
      target.bombTier === 0;

    if (
      !highBombHold &&
      (guaranteedFinish || tempoPush || urgentStop || assistPartnerFinish || counterBombWorth || sprintDoubleWin)
    ) {
      return toPlayAction(seat, bomb);
    }
  }

  return { t: 'pass', seat };
}

/** 统一 AI 决策入口（支持开发工坊传入临时覆盖策略参数进行对照推演） */
export function aiAction(
  state: GameState,
  seat: Seat,
  difficulty: AiDifficulty = 'normal',
  overrideParams?: AiStrategyParams,
): Action {
  const hand = state.hands[seat];
  const params = overrideParams ?? getAiParams(difficulty);

  if (state.phase === 'tribute') {
    return { t: 'tribute', seat, card: chooseTributeCard(hand, state.levelRank, difficulty) };
  }

  if (state.phase === 'returnTribute') {
    return { t: 'returnTribute', seat, card: chooseReturnCard(hand, state.levelRank, difficulty) };
  }

  if (state.lastPlay === null) {
    return chooseLead(state, seat, difficulty, params);
  }

  return chooseFollow(state, seat, difficulty, params);
}
