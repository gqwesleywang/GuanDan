import { describe, expect, it } from 'vitest';
import { createMatch } from '../src/engine/game.ts';
import { DEFAULT_AI_PARAMS, getAiParams, resetAiParams, setAiParams } from '../src/engine/rules/aiParams.ts';
import { RoomManager } from '../src/server/roomManager.ts';
import type { ClientConnection } from '../src/server/roomManager.ts';
import { StatsStore } from '../src/server/statsStore.ts';
import { maskGameStateForSeat } from '../src/shared/lanProtocol.ts';
import type { ServerMsg } from '../src/shared/lanProtocol.ts';
import {
  buildLeaderboard,
  computePointsDelta,
  createEmptyStatsStore,
  getIsoWeekKey,
  recordRoundInStore,
} from '../src/shared/leaderboard.ts';

class MockConn implements ClientConnection {
  readonly sent: ServerMsg[] = [];
  closed = false;

  send(msg: ServerMsg): void {
    this.sent.push(msg);
  }

  close(): void {
    this.closed = true;
  }
}

describe('v0.3.0 防作弊、周榜总榜与 AI 参数体系', () => {
  it('双贡阶段在双方均交完前，对另一进贡者隐藏已提交的贡牌（同时亮牌合规）', () => {
    const base = createMatch(20260301).state;
    const sampleCard = base.hands[1][0]!;
    const tributeState = {
      ...base,
      phase: 'tribute' as const,
      tribute: {
        kind: 'double' as const,
        pairs: [
          { from: 1 as const, to: 0 as const, tributeCard: sampleCard, returnCard: null },
          { from: 3 as const, to: 2 as const, tributeCard: null, returnCard: null },
        ],
        pendingTribute: [3 as const],
        pendingReturn: [],
        antiTributeSeats: [],
        prevFirst: 0 as const,
        prevSecond: 2 as const,
      },
    };

    // 座位 3（另一位尚未交贡的进贡者）不应看到座位 1 已提交的贡牌点数
    const maskedForSeat3 = maskGameStateForSeat(tributeState, 3);
    expect(maskedForSeat3.tribute?.pairs[0]?.tributeCard).toBe(-998);
    expect(maskedForSeat3.seed).toBe(0);

    // 座位 1 自己可以看到自己已提交的贡牌
    const maskedForSeat1 = maskGameStateForSeat(tributeState, 1);
    expect(maskedForSeat1.tribute?.pairs[0]?.tributeCard).toBe(sampleCard);

    // 座位 0（收贡者）在未全交完前也不应提前看到
    const maskedForSeat0 = maskGameStateForSeat(tributeState, 0);
    expect(maskedForSeat0.tribute?.pairs[0]?.tributeCard).toBe(-998);
  });

  it('RoomManager 令牌桶限流与违规累计自动断连生效', () => {
    const rm = new RoomManager({ statsStore: new StatsStore(null) });
    const conn = new MockConn();
    rm.registerClient(conn);

    // 发送超过突发容量（28）+ 12 次违规阈值的洪泛请求
    for (let i = 0; i < 45; i++) {
      if (conn.closed) break;
      rm.handleMessage(conn, { type: 'LIST_ROOMS' });
    }

    expect(conn.closed).toBe(true);
    const errors = conn.sent.filter((m) => m.type === 'ERROR');
    expect(errors.length).toBeGreaterThanOrEqual(1);
    rm.dispose();
  });

  it('周榜（ISO 周）与积分总榜计分、排序及跨周隔离正确', () => {
    const store = createEmptyStatsStore();
    const w1Ts = Date.UTC(2026, 0, 5, 12, 0, 0); // 2026-W02
    const w2Ts = Date.UTC(2026, 0, 12, 12, 0, 0); // 2026-W03
    expect(getIsoWeekKey(w1Ts)).not.toBe(getIsoWeekKey(w2Ts));

    const doubleUpDelta = computePointsDelta({
      playerName: '牌王',
      mode: 'classicA',
      difficulty: 'master',
      source: 'solo',
      won: true,
      place: 1,
      isDoubleUp: true,
      isDoubleDown: false,
      passedA: true,
      antiTribute: false,
      bombsPlayed: 2,
      levelGain: 3,
      timestamp: w1Ts,
    });
    // (60 + 15 + 40 + 6) * 1.6 = 193.6 -> 194
    expect(doubleUpDelta).toBe(194);

    recordRoundInStore(store, {
      playerName: '牌王',
      mode: 'classicA',
      difficulty: 'master',
      source: 'solo',
      won: true,
      place: 1,
      isDoubleUp: true,
      isDoubleDown: false,
      passedA: true,
      antiTribute: false,
      bombsPlayed: 2,
      levelGain: 3,
      timestamp: w1Ts,
    });
    recordRoundInStore(store, {
      playerName: '新秀',
      mode: 'fastFour',
      difficulty: 'normal',
      source: 'lan',
      won: true,
      place: 1,
      isDoubleUp: false,
      isDoubleDown: false,
      passedA: false,
      antiTribute: true,
      bombsPlayed: 1,
      levelGain: 2,
      timestamp: w2Ts,
    });

    const lbW2 = buildLeaderboard(store, getIsoWeekKey(w2Ts));
    expect(lbW2.weekly.map((p) => p.playerName)).toEqual(['新秀']);
    expect(lbW2.allTime.map((p) => p.playerName)).toEqual(['牌王', '新秀']);
  });

  it('AI 策略参数支持分档实时修改与恢复默认', () => {
    resetAiParams();
    expect(getAiParams('master').bossRetentionWeight).toBe(DEFAULT_AI_PARAMS.master.bossRetentionWeight);
    const updated = setAiParams('master', { bossRetentionWeight: 30, passThreshold: 120 });
    expect(updated.bossRetentionWeight).toBe(30);
    expect(getAiParams('master').passThreshold).toBe(120);
    // 不影响其他难度
    expect(getAiParams('hard').passThreshold).toBe(DEFAULT_AI_PARAMS.hard.passThreshold);

    resetAiParams('master');
    expect(getAiParams('master').bossRetentionWeight).toBe(DEFAULT_AI_PARAMS.master.bossRetentionWeight);
  });
});
