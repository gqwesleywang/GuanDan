import { describe, expect, it } from 'vitest';
import { DEFAULT_AI_PARAMS } from '../src/engine/rules/aiParams.ts';
import { RoomManager } from '../src/server/roomManager.ts';
import type { ClientConnection } from '../src/server/roomManager.ts';
import type { ServerMsg } from '../src/shared/lanProtocol.ts';
import {
  ObserverStore,
  constantTimeEqual,
  sanitizeTelemetryEvent,
  verifyObserverRequest,
} from '../src/shared/observer.ts';

function mockConn(): ClientConnection & { msgs: ServerMsg[] } {
  const msgs: ServerMsg[] = [];
  return {
    msgs,
    send(msg: ServerMsg) {
      msgs.push(msg);
    },
    close() {
      /* noop */
    },
  };
}

describe('私有后台鉴权、遥测统计、Bug聚合与远程 AI 参数存储', () => {
  it('verifyObserverRequest 遵循 fail-closed（未配置 503，错误/缺失 401，正确放行）', () => {
    expect(constantTimeEqual('abc123', 'abc123')).toBe(true);
    expect(constantTimeEqual('abc123', 'abc124')).toBe(false);
    expect(constantTimeEqual('abc', 'abcd')).toBe(false);

    const reqNoHeader = new Request('https://example.com/api/observer');
    const r503 = verifyObserverRequest(reqNoHeader, '');
    expect(r503?.status).toBe(503);

    const r401Missing = verifyObserverRequest(reqNoHeader, 'secret-key-xyz');
    expect(r401Missing?.status).toBe(401);

    const reqWrong = new Request('https://example.com/api/observer', {
      headers: { 'X-Observer-Key': 'wrong-key' },
    });
    expect(verifyObserverRequest(reqWrong, 'secret-key-xyz')?.status).toBe(401);

    const reqOkHeader = new Request('https://example.com/api/observer', {
      headers: { 'X-Observer-Key': 'secret-key-xyz' },
    });
    expect(verifyObserverRequest(reqOkHeader, 'secret-key-xyz')).toBeNull();

    const reqOkBearer = new Request('https://example.com/api/observer', {
      headers: { Authorization: 'Bearer secret-key-xyz' },
    });
    expect(verifyObserverRequest(reqOkBearer, 'secret-key-xyz')).toBeNull();
  });

  it('ObserverStore 聚合玩家访问、四档难度胜率、地域网络合并与对局流水', () => {
    const store = new ObserverStore(null);
    const now = 1_770_000_000_000;

    store.ingestClientEvent(
      sanitizeTelemetryEvent({
        type: 'VISIT',
        device: {
          clientId: 'dev-mac-1',
          deviceTag: '101',
          playerName: '牌王A',
          os: 'macOS',
          deviceModel: 'M3 Pro',
          webglRenderer: 'Apple M3 Pro',
          browser: 'Chrome 134',
          screen: '1728×1117 @2x',
          viewport: '1440×900',
          touchPoints: 0,
          language: 'zh-CN',
          timezone: 'Asia/Shanghai',
          userAgent: 'Mozilla/5.0',
        },
      })!,
      { ip: '1.2.3.4', country: 'CN', region: 'Hubei', city: 'Wuhan', isp: 'China Telecom' },
      now - 20_000,
    );

    store.ingestClientEvent(
      sanitizeTelemetryEvent({
        type: 'VISIT',
        device: {
          clientId: 'dev-iphone-2',
          deviceTag: '202',
          playerName: '牌王手机',
          os: 'iOS (iPhone)',
          deviceModel: 'iPhone',
          webglRenderer: 'Apple GPU',
          browser: 'Safari 18',
          screen: '390×844 @3x',
          viewport: '390×715',
          touchPoints: 5,
          language: 'zh-CN',
          timezone: 'Asia/Shanghai',
          userAgent: 'Mozilla/5.0',
        },
      })!,
      { ip: '1.2.3.4', country: 'CN', region: 'Hubei', city: 'Wuhan', isp: 'China Telecom' },
      now - 5_000,
    );

    store.ingestClientEvent(
      sanitizeTelemetryEvent({
        type: 'ROUND_RESULT',
        roundId: 'solo-r1',
        clientId: 'dev-mac-1',
        playerName: '牌王A',
        mode: 'solo',
        matchMode: 'classicA',
        difficulty: 'master',
        won: true,
        place: 1,
        isDoubleUp: true,
        isDoubleDown: false,
        passedA: true,
        antiTribute: false,
        bombsPlayed: 2,
        levelGain: 3,
      })!,
      { ip: '1.2.3.4', country: 'CN', region: 'Hubei', city: 'Wuhan', isp: 'China Telecom' },
      now - 3_000,
    );

    store.ingestClientEvent(
      sanitizeTelemetryEvent({
        type: 'ROUND_RESULT',
        roundId: 'solo-r2',
        clientId: 'dev-iphone-2',
        playerName: '牌王手机',
        mode: 'solo',
        matchMode: 'fastFour',
        difficulty: 'hard',
        won: false,
        place: 3,
        isDoubleUp: false,
        isDoubleDown: false,
        passedA: false,
        antiTribute: false,
        bombsPlayed: 0,
        levelGain: 0,
      })!,
      { ip: '1.2.3.4', country: 'CN', region: 'Hubei', city: 'Wuhan', isp: 'China Telecom' },
      now - 1_000,
    );

    const dash = store.buildDashboard({ activeRooms: [], liveRoomDetails: [] }, now);
    expect(dash.summary.totalPlayers).toBe(2);
    expect(dash.summary.onlinePlayers).toBe(2);
    expect(dash.summary.totalRounds).toBe(2);
    expect(dash.summary.overallWinRate).toBe(50);
    expect(dash.summary.doubleUps).toBe(1);
    expect(dash.summary.passedA).toBe(1);

    // 同地域+同IP 设备自动合并为 1 组
    expect(dash.regionNetworkGroups).toHaveLength(1);
    expect(dash.regionNetworkGroups[0]!.playerCount).toBe(2);
    expect(dash.regionNetworkGroups[0]!.wins).toBe(1);

    // 四档难度统计精确对应
    const masterStat = dash.difficultyStats.find((s) => s.difficulty === 'master')!;
    const hardStat = dash.difficultyStats.find((s) => s.difficulty === 'hard')!;
    expect(masterStat.rounds).toBe(1);
    expect(masterStat.winRate).toBe(100);
    expect(hardStat.rounds).toBe(1);
    expect(hardStat.winRate).toBe(0);
  });

  it('Bug 与交互问题按指纹去重聚合，支持标记已解决、复现重开与清理', () => {
    const store = new ObserverStore(null);
    const now = 1_770_000_000_000;

    const evt1 = sanitizeTelemetryEvent({
      type: 'ISSUE',
      kind: 'interaction_error',
      severity: 'warn',
      message: '单局连续出牌受阻 3 次：牌型压不过上家',
      fingerprint: 'interaction_error:beat_fail',
      clientId: 'c1',
      playerName: '玩家甲',
      os: 'iOS (iPhone)',
      viewport: '390×844',
      context: { phase: 'playing', handCount: 12 },
    })!;
    const evt2 = sanitizeTelemetryEvent({
      type: 'ISSUE',
      kind: 'interaction_error',
      severity: 'warn',
      message: '单局连续出牌受阻 3 次：牌型压不过上家',
      fingerprint: 'interaction_error:beat_fail',
      clientId: 'c2',
      playerName: '玩家乙',
      os: 'Android',
      viewport: '412×915',
      context: { phase: 'playing', handCount: 8 },
    })!;

    const r1 = store.recordIssue(evt1 as Extract<typeof evt1, { type: 'ISSUE' }>, undefined, now);
    const r2 = store.recordIssue(evt2 as Extract<typeof evt2, { type: 'ISSUE' }>, undefined, now + 5000);
    expect(r1.id).toBe(r2.id);
    expect(r2.occurrences).toBe(2);
    expect(r2.affectedClientIds).toEqual(['c1', 'c2']);

    expect(store.updateIssueStatus(r1.id, 'resolved')).toBe(true);
    let dash = store.buildDashboard({ activeRooms: [], liveRoomDetails: [] }, now + 6000);
    expect(dash.summary.openIssues).toBe(0);
    expect(dash.issues[0]!.status).toBe('resolved');

    // 同一问题再次上报自动重新打开
    store.recordIssue(evt1 as Extract<typeof evt1, { type: 'ISSUE' }>, undefined, now + 9000);
    dash = store.buildDashboard({ activeRooms: [], liveRoomDetails: [] }, now + 9000);
    expect(dash.summary.openIssues).toBe(1);
    expect(dash.issues[0]!.occurrences).toBe(3);

    // 解决后清理
    store.updateIssueStatus(r1.id, 'resolved');
    expect(store.clearResolvedIssues()).toBe(1);
    dash = store.buildDashboard({ activeRooms: [], liveRoomDetails: [] }, now + 10_000);
    expect(dash.issues).toHaveLength(0);
  });

  it('远程四档 AI 参数支持校验边界保存、恢复默认，并与 RoomManager 联动', () => {
    const store = new ObserverStore(null);
    const saved = store.saveAiParams(
      {
        master: { passThreshold: 118, bossRetentionWeight: 999, useCardCounting: false },
      },
      123456,
    );
    expect(saved.updatedAt).toBe(123456);
    expect(saved.params.master.passThreshold).toBe(118);
    // 超界值会被自动钳位到安全上限 40
    expect(saved.params.master.bossRetentionWeight).toBe(40);
    expect(saved.params.master.useCardCounting).toBe(false);
    // 其他难度保持默认
    expect(saved.params.easy.passThreshold).toBe(DEFAULT_AI_PARAMS.easy.passThreshold);

    const reset = store.resetAiParams(234567);
    expect(reset.params.master.passThreshold).toBe(DEFAULT_AI_PARAMS.master.passThreshold);

    // RoomManager IDENTIFY 关联玩家设备与实时房间详情
    const rm = new RoomManager({ observer: store });
    const c = mockConn();
    rm.registerClient(c, { ip: '10.0.0.8', country: '', region: '', city: '局域网', isp: 'LAN' });
    rm.handleMessage(c, {
      type: 'IDENTIFY',
      device: { clientId: 'lan-u1', playerName: '房主测试', os: 'macOS' },
    });
    rm.handleMessage(c, { type: 'CREATE_ROOM', playerName: '房主测试', aiDifficulty: 'hard' });
    const liveRooms = rm.listLiveRoomDetails();
    expect(liveRooms).toHaveLength(1);
    expect(liveRooms[0]!.aiDifficulty).toBe('hard');
    expect(liveRooms[0]!.seats[0].clientId).toBe('lan-u1');
    rm.dispose();
  });
});
