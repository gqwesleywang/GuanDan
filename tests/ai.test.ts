import { describe, expect, it } from 'vitest';
import { makeCardId } from '../src/engine/cards.ts';
import { configForMode } from '../src/engine/config.ts';
import { createMatch, reduce, startNextRound, totalCardsInGame } from '../src/engine/game.ts';
import { aiAction } from '../src/engine/rules/ai.ts';
import { analyzeCombos } from '../src/engine/rules/combos.ts';
import type { AiDifficulty, GameState, Seat } from '../src/engine/types.ts';

function nextActor(g: GameState): Seat | null {
  if (g.phase === 'tribute' && g.tribute) return g.tribute.pendingTribute[0] ?? null;
  if (g.phase === 'returnTribute' && g.tribute) return g.tribute.pendingReturn[0] ?? null;
  if (g.phase === 'playing') return g.turn;
  return null;
}

describe('智能 AI 策略与整场无死锁验证', () => {
  it.each<AiDifficulty>(['easy', 'normal', 'hard', 'master'])(
    '难度 %s 下可完整跑通多副牌直至分出胜负且零违规',
    (diff) => {
      let { state } = createMatch(100 + diff.length * 17, configForMode('fastFour'));
      let totalSteps = 0;

      while (state.phase !== 'matchOver' && totalSteps < 4000) {
        if (state.phase === 'roundOver') {
          state = startNextRound(state, state.seed + 97).state;
          continue;
        }
        const actor = nextActor(state);
        expect(actor).not.toBeNull();
        const act = aiAction(state, actor!, diff);
        state = reduce(state, act).state;
        expect(totalCardsInGame(state)).toBe(108);
        totalSteps += 1;
      }

      expect(state.phase).toBe('matchOver');
      expect(state.matchWinner).not.toBeNull();
    },
  );

  it('搭档配合：队友出大单牌或炸弹时，normal/hard/master AI 主动让牌不互压', () => {
    const base = createMatch(9).state;
    const partnerBigSingle = analyzeCombos([makeCardId(14, 0, 0)], 2)[0]!;
    const state: GameState = {
      ...base,
      turn: 2,
      leader: 0,
      lastPlay: { seat: 0, combo: partnerBigSingle },
      hands: [
        [makeCardId(3, 0, 0), makeCardId(4, 0, 0), makeCardId(5, 0, 0)],
        [makeCardId(6, 0, 0), makeCardId(7, 0, 0), makeCardId(8, 0, 0)],
        [makeCardId(16, 4, 0), makeCardId(15, 4, 0), makeCardId(9, 0, 0), makeCardId(10, 0, 0)],
        [makeCardId(11, 0, 0), makeCardId(12, 0, 0), makeCardId(13, 0, 0)],
      ],
    };

    expect(aiAction(state, 2, 'normal').t).toBe('pass');
    expect(aiAction(state, 2, 'hard').t).toBe('pass');
    expect(aiAction(state, 2, 'master').t).toBe('pass');
  });

  it('四档难度镜像自对局呈单调递增梯度（master > hard > normal > easy）', () => {
    const playRound = (seed: number, d0: AiDifficulty, d1: AiDifficulty): 0 | 1 => {
      let { state } = createMatch(seed, configForMode('fastFour'));
      let steps = 0;
      while (state.phase !== 'roundOver' && state.phase !== 'matchOver' && steps < 600) {
        const actor = nextActor(state)!;
        const diff = actor % 2 === 0 ? d0 : d1;
        state = reduce(state, aiAction(state, actor, diff)).state;
        steps += 1;
      }
      return state.roundSummary!.winningTeam;
    };

    const winRate = (a: AiDifficulty, b: AiDifficulty, pairs = 40): number => {
      let wins = 0;
      for (let i = 1; i <= pairs; i++) {
        const seed = i * 9973 + 17;
        if (playRound(seed, a, b) === 0) wins += 1;
        if (playRound(seed, b, a) === 1) wins += 1;
      }
      return wins / (pairs * 2);
    };

    expect(winRate('normal', 'easy')).toBeGreaterThan(0.55);
    expect(winRate('hard', 'normal')).toBeGreaterThan(0.55);
    expect(winRate('master', 'hard')).toBeGreaterThan(0.52);
    expect(winRate('master', 'easy')).toBeGreaterThan(0.7);
  });

  it('大师 AI 公开记牌：大小王与级牌均已出完时，将单 A 识别为动态绝张大牌并先出控权冲刺', () => {
    const base = createMatch(19).state;
    const playedBigAndLevel = [
      makeCardId(16, 4, 0),
      makeCardId(16, 4, 1),
      makeCardId(15, 4, 0),
      makeCardId(15, 4, 1),
      makeCardId(2, 0, 0),
      makeCardId(2, 1, 0),
      makeCardId(2, 2, 0),
      makeCardId(2, 3, 0),
      makeCardId(2, 0, 1),
      makeCardId(2, 1, 1),
      makeCardId(2, 2, 1),
      makeCardId(2, 3, 1),
    ];
    const aceCard = makeCardId(14, 0, 0);
    const state: GameState = {
      ...base,
      levelRank: 2,
      turn: 0,
      leader: 0,
      lastPlay: null,
      playedCards: playedBigAndLevel,
      playedCount: playedBigAndLevel.length,
      hands: [
        [aceCard, makeCardId(3, 0, 0), makeCardId(3, 1, 0)],
        [makeCardId(4, 0, 0), makeCardId(5, 0, 0), makeCardId(6, 0, 0)],
        [makeCardId(7, 0, 0), makeCardId(8, 0, 0), makeCardId(9, 0, 0)],
        [makeCardId(10, 0, 0), makeCardId(11, 0, 0), makeCardId(12, 0, 0)],
      ],
    };

    const act = aiAction(state, 0, 'master');
    expect(act.t).toBe('play');
    if (act.t === 'play') {
      expect(act.cards).toEqual([aceCard]);
    }
  });
});
