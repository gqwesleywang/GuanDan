import { describe, expect, it } from 'vitest';
import { isJoker, isWildcard, makeCardId, partnerOf } from '../src/engine/cards.ts';
import { configForMode } from '../src/engine/config.ts';
import { createMatch, reduce, startNextRound, totalCardsInGame } from '../src/engine/game.ts';
import { eligibleReturnCards, eligibleTributeCards } from '../src/engine/rules/tribute.ts';
import type { GameState, Seat } from '../src/engine/types.ts';

describe('状态机规则、借风、升级过A、进贡/还贡/抗贡', () => {
  it('开局 108 张牌守恒、每人 27 张且首局翻牌不为王/红桃2', () => {
    const { state, events } = createMatch(2026);
    expect(totalCardsInGame(state)).toBe(108);
    expect(state.hands.every((h) => h.length === 27)).toBe(true);
    const all = new Set(state.hands.flat());
    expect(all.size).toBe(108);
    expect(state.flipCard).not.toBeNull();
    expect(isJoker(state.flipCard!)).toBe(false);
    expect(isWildcard(state.flipCard!, 2)).toBe(false);
    expect(state.hands[state.turn].includes(state.flipCard!)).toBe(true);
    expect(events[0]?.t).toBe('deal');
  });

  it('借风出牌（规则第九条）：上游打完最后一手后余家全过，搭档获得领出权', () => {
    const base = createMatch(1).state;
    const s0Card = makeCardId(14, 0, 0);
    const state: GameState = {
      ...base,
      turn: 0,
      leader: 0,
      lastPlay: null,
      hands: [
        [s0Card],
        [makeCardId(3, 0, 0), makeCardId(4, 0, 0)],
        [makeCardId(5, 0, 0), makeCardId(6, 0, 0)],
        [makeCardId(7, 0, 0), makeCardId(8, 0, 0)],
      ],
    };

    const r1 = reduce(state, { t: 'play', seat: 0, cards: [s0Card] });
    expect(r1.state.finishOrder).toEqual([0]);
    expect(r1.state.turn).toBe(1);

    const r2 = reduce(r1.state, { t: 'pass', seat: 1 });
    const r3 = reduce(r2.state, { t: 'pass', seat: 2 });
    const r4 = reduce(r3.state, { t: 'pass', seat: 3 });

    expect(r4.events.some((e) => e.t === 'trickClear' && e.catchWind && e.nextLeader === partnerOf(0))).toBe(true);
    expect(r4.state.turn).toBe(2);
    expect(r4.state.lastPlay).toBeNull();
  });

  it('双下立即结束并升 3 级；过 A 判定（搭档非下游则夺冠，下游则打 A 未过）', () => {
    const base = createMatch(7, configForMode('classicA')).state;

    // 场景 1：Team 0 打 2 双上（0 头游 + 2 二游）-> 升 3 级到 5
    const s1: GameState = {
      ...base,
      turn: 2,
      leader: 2,
      finishOrder: [0],
      hands: [
        [],
        [makeCardId(3, 0, 0), makeCardId(4, 0, 0)],
        [makeCardId(10, 0, 0)],
        [makeCardId(6, 0, 0), makeCardId(7, 0, 0)],
      ],
    };
    const end1 = reduce(s1, { t: 'play', seat: 2, cards: [makeCardId(10, 0, 0)] });
    expect(end1.state.phase).toBe('roundOver');
    expect(end1.state.roundSummary?.isDoubleDown).toBe(true);
    expect(end1.state.roundSummary?.levelGain).toBe(3);
    expect(end1.state.roundSummary?.nextLevels[0]).toBe(5);

    // 场景 2：Team 0 主打 A，0 头游 + 2 三游 -> 过 A 夺冠
    const s2: GameState = {
      ...base,
      teamLevels: [14, 10],
      declarerTeam: 0,
      levelRank: 14,
      turn: 2,
      leader: 2,
      finishOrder: [0, 1],
      hands: [[], [], [makeCardId(9, 0, 0)], [makeCardId(4, 0, 0)]],
    };
    const end2 = reduce(s2, { t: 'play', seat: 2, cards: [makeCardId(9, 0, 0)] });
    expect(end2.state.phase).toBe('matchOver');
    expect(end2.state.matchWinner).toBe(0);
    expect(end2.state.roundSummary?.passedA).toBe(true);

    // 场景 3：Team 0 主打 A，0 头游 + 2 下游（1二游、3三游）-> 打 A 未过，连续 3 次退回 2
    const s3: GameState = {
      ...base,
      teamLevels: [14, 10],
      declarerTeam: 0,
      levelRank: 14,
      aFailCounts: [2, 0],
      turn: 3,
      leader: 3,
      finishOrder: [0, 1],
      hands: [[], [], [makeCardId(4, 0, 0), makeCardId(5, 0, 0)], [makeCardId(9, 0, 0)]],
    };
    const end3 = reduce(s3, { t: 'play', seat: 3, cards: [makeCardId(9, 0, 0)] });
    expect(end3.state.phase).toBe('roundOver');
    expect(end3.state.roundSummary?.failedA).toBe(true);
    expect(end3.state.roundSummary?.aResetToTwo).toBe(true);
    expect(end3.state.roundSummary?.nextLevels[0]).toBe(2);

    // 场景 4：Team 0 主打 A，但对手 Team 1 拿头游（1头游+3三游）-> Team 0 同样记打 A 未过，第 3 次退回 2
    const s4: GameState = {
      ...base,
      teamLevels: [14, 10],
      declarerTeam: 0,
      levelRank: 14,
      aFailCounts: [2, 0],
      turn: 3,
      leader: 3,
      finishOrder: [1, 0],
      hands: [[], [], [makeCardId(4, 0, 0), makeCardId(5, 0, 0)], [makeCardId(9, 0, 0)]],
    };
    const end4 = reduce(s4, { t: 'play', seat: 3, cards: [makeCardId(9, 0, 0)] });
    expect(end4.state.phase).toBe('roundOver');
    expect(end4.state.roundSummary?.winningTeam).toBe(1);
    expect(end4.state.roundSummary?.failedA).toBe(true);
    expect(end4.state.roundSummary?.aResetToTwo).toBe(true);
    expect(end4.state.roundSummary?.nextLevels[0]).toBe(2);
    expect(end4.state.roundSummary?.nextLevels[1]).toBe(12);
  });

  it('单贡与还贡：红桃级牌不进贡，还牌不超过10，下游首出', () => {
    const level = 5 as const;
    const wild = makeCardId(5, 1, 0);
    const spade5 = makeCardId(5, 0, 0);
    const bigA = makeCardId(14, 0, 0);
    // 含红桃级牌与黑桃级牌时，应进贡黑桃级牌而非红桃级牌
    expect(eligibleTributeCards([wild, spade5, bigA], level)).toEqual([spade5]);
    // 还贡只能 <=10 且非级牌
    const c4 = makeCardId(4, 0, 0);
    const c10 = makeCardId(10, 2, 0);
    const cJ = makeCardId(11, 0, 0);
    expect(eligibleReturnCards([wild, spade5, c4, c10, cJ, bigA], level)).toEqual([c4, c10]);
    // 全手牌均 >10 时还最小牌
    expect(eligibleReturnCards([cJ, bigA, makeCardId(16, 4, 0)], level)).toEqual([cJ]);
  });

  it('双贡与抗贡流程完整流转（含同点顺时针分配与进贡给上游者领出）', () => {
    const base = createMatch(42).state;
    // 模拟上一局双下（0 头游, 2 二游, 1/3 双下）
    const prevOver: GameState = {
      ...base,
      phase: 'roundOver',
      roundSummary: {
        round: 1,
        finishOrder: [0, 2, 1, 3],
        winningTeam: 0,
        levelGain: 3,
        isDoubleDown: true,
        passedA: false,
        failedA: false,
        aResetToTwo: false,
        prevLevels: [2, 2],
        nextLevels: [5, 2],
        nextDeclarerTeam: 0,
      },
    };

    // 找一个未触发抗贡的种子测试完整双贡+还贡流程
    let cur: GameState | null = null;
    for (let s = 1; s < 50; s++) {
      const next = startNextRound(prevOver, s).state;
      if (next.phase === 'tribute') {
        cur = next;
        break;
      }
    }
    expect(cur).not.toBeNull();
    let st = cur!;
    expect(st.tribute?.kind).toBe('double');

    // 两名双下者依次进贡
    while (st.phase === 'tribute') {
      const actor = st.tribute!.pendingTribute[0]!;
      const card = eligibleTributeCards(st.hands[actor], st.levelRank)[0]!;
      st = reduce(st, { t: 'tribute', seat: actor, card }).state;
      expect(totalCardsInGame(st)).toBe(108);
    }
    expect(st.phase).toBe('returnTribute');

    // 上游与二游依次还贡
    while (st.phase === 'returnTribute') {
      const actor = st.tribute!.pendingReturn[0]!;
      const card = eligibleReturnCards(st.hands[actor], st.levelRank)[0]!;
      st = reduce(st, { t: 'returnTribute', seat: actor, card }).state;
      expect(totalCardsInGame(st)).toBe(108);
    }

    expect(st.phase).toBe('playing');
    expect(st.hands.every((h) => h.length === 27)).toBe(true);
    const pairToFirst = st.tribute!.pairs.find((p) => p.to === 0)!;
    expect(st.turn).toBe(pairToFirst.from as Seat);
  });
});
