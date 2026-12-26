// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AI_PARAMS } from '../src/engine/rules/aiParams.ts';
import { AdminConsolePage } from '../src/client/components/AdminConsolePage.tsx';
import type { ObserverDashboardData } from '../src/shared/observer.ts';

function buildMockDashboard(): ObserverDashboardData {
  const now = Date.now();
  return {
    generatedAt: now,
    storageBackend: 'durable-object-sqlite',
    summary: {
      totalPlayers: 2,
      onlinePlayers: 1,
      todayActivePlayers: 2,
      totalVisits: 5,
      totalRounds: 6,
      soloRounds: 4,
      lanRounds: 2,
      totalWins: 4,
      overallWinRate: 66.7,
      doubleUps: 2,
      passedA: 1,
      activeRooms: 0,
      openIssues: 1,
      totalIssueEvents: 3,
    },
    difficultyStats: [
      { difficulty: 'easy', rounds: 2, wins: 2, winRate: 100, firstPlaces: 2, doubleUps: 1, doubleDowns: 0, passedA: 0, avgLevelGain: 2.5 },
      { difficulty: 'normal', rounds: 2, wins: 1, winRate: 50, firstPlaces: 1, doubleUps: 1, doubleDowns: 0, passedA: 1, avgLevelGain: 2 },
      { difficulty: 'hard', rounds: 1, wins: 1, winRate: 100, firstPlaces: 1, doubleUps: 0, doubleDowns: 0, passedA: 0, avgLevelGain: 1 },
      { difficulty: 'master', rounds: 1, wins: 0, winRate: 0, firstPlaces: 0, doubleUps: 0, doubleDowns: 1, passedA: 0, avgLevelGain: 0 },
    ],
    activeRooms: [],
    liveRoomDetails: [],
    players: [
      {
        clientId: 'cli-1',
        playerName: '牌王测试',
        pastNames: [],
        deviceTag: '888',
        os: 'macOS',
        deviceModel: 'M3 Max',
        webglRenderer: 'Apple M3 Max',
        browser: 'Chrome 134',
        screen: '1728×1117 @2x',
        viewport: '1440×900',
        touchPoints: 0,
        language: 'zh-CN',
        timezone: 'Asia/Shanghai',
        userAgent: 'Mozilla/5.0',
        ip: '120.1.2.3',
        country: 'CN',
        region: 'Hubei',
        city: 'Wuhan',
        isp: 'China Telecom',
        firstSeenAt: now - 3600_000,
        lastSeenAt: now - 5_000,
        visitCount: 3,
        onlineNow: true,
        currentActivity: '单人·大师',
        totalRounds: 4,
        soloRounds: 4,
        lanRounds: 0,
        wins: 3,
        firstPlaces: 2,
        doubleUps: 2,
        doubleDowns: 0,
        passedA: 1,
        antiTributes: 0,
        bombsPlayed: 5,
        totalLevelGain: 7,
        totalPointsDelta: 280,
        preferredMode: 'classicA',
        preferredDifficulty: 'master',
        byDifficulty: {
          easy: { rounds: 2, wins: 2, firstPlaces: 2, doubleUps: 1, doubleDowns: 0, passedA: 0, totalLevelGain: 5 },
          normal: { rounds: 1, wins: 1, firstPlaces: 0, doubleUps: 1, doubleDowns: 0, passedA: 1, totalLevelGain: 2 },
          hard: { rounds: 0, wins: 0, firstPlaces: 0, doubleUps: 0, doubleDowns: 0, passedA: 0, totalLevelGain: 0 },
          master: { rounds: 1, wins: 0, firstPlaces: 0, doubleUps: 0, doubleDowns: 1, passedA: 0, totalLevelGain: 0 },
        },
      },
    ],
    regionNetworkGroups: [
      {
        groupKey: 'CN|Hubei|Wuhan|China Telecom|120.1.2.3',
        country: 'CN',
        region: 'Hubei',
        city: 'Wuhan',
        isp: 'China Telecom',
        ip: '120.1.2.3',
        geoLabel: 'CN · Hubei · Wuhan',
        networkLabel: 'China Telecom · 120.1.2.3',
        playerCount: 1,
        onlineCount: 1,
        visitCount: 3,
        totalRounds: 4,
        soloRounds: 4,
        lanRounds: 0,
        wins: 3,
        firstPlaces: 2,
        doubleUps: 2,
        doubleDowns: 0,
        passedA: 1,
        bombsPlayed: 5,
        totalPointsDelta: 280,
        firstSeenAt: now - 3600_000,
        lastSeenAt: now - 5_000,
        playerNames: ['牌王测试'],
        deviceLabels: ['macOS · M3 Max'],
        clientIds: ['cli-1'],
      },
    ],
    recentRounds: [],
    issues: [
      {
        id: 'iss-1',
        fingerprint: 'interaction_error:beat_fail',
        kind: 'interaction_error',
        severity: 'warn',
        message: '单局连续出牌受阻 3 次：压不过上家',
        stack: '',
        context: { phase: 'playing', handCount: 14 },
        clientId: 'cli-1',
        playerName: '牌王测试',
        os: 'iOS (iPhone)',
        deviceModel: 'iPhone',
        browser: 'Safari 18',
        viewport: '390×844',
        appVersion: 'v0.5.0',
        ip: '120.1.2.3',
        geo: 'CN · Hubei · Wuhan',
        firstSeenAt: now - 600_000,
        lastSeenAt: now - 30_000,
        occurrences: 3,
        affectedClientIds: ['cli-1'],
        status: 'open',
      },
    ],
    aiParams: {
      easy: { ...DEFAULT_AI_PARAMS.easy },
      normal: { ...DEFAULT_AI_PARAMS.normal },
      hard: { ...DEFAULT_AI_PARAMS.hard },
      master: { ...DEFAULT_AI_PARAMS.master },
    },
    aiParamsUpdatedAt: 0,
  };
}

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState({}, '', '/observer');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('私有后台控制台交互与鉴权门禁测试', () => {
  it('未鉴权时仅显示口令锁屏，错误口令报错且不渲染业务数据；正确口令解锁四大模块', async () => {
    const dash = buildMockDashboard();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      const key = headers.get('X-Observer-Key');
      if (key !== 'valid-secret') {
        return new Response(
          JSON.stringify({ ok: false, code: 'UNAUTHORIZED', message: '后台口令无效或缺失' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/observer') {
        return new Response(JSON.stringify(dash), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/admin/ai-params' && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { params: ObserverDashboardData['aiParams'] };
        return new Response(
          JSON.stringify({ ok: true, params: body.params, updatedAt: Date.now() }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/admin/issues' && init?.method === 'PATCH') {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(createElement(AdminConsolePage));

    // 1. 初始必为锁屏状态
    expect(screen.getByTestId('observer-gate')).toBeTruthy();
    expect(screen.queryByTestId('observer-dashboard')).toBeNull();

    // 2. 错误口令被拒绝
    fireEvent.change(screen.getByTestId('observer-key-input'), { target: { value: 'wrong-key' } });
    fireEvent.click(screen.getByTestId('observer-unlock-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('observer-auth-error')).toBeTruthy();
    });
    expect(screen.queryByTestId('observer-dashboard')).toBeNull();

    // 3. 正确口令解锁，进入运营与胜率页
    fireEvent.change(screen.getByTestId('observer-key-input'), { target: { value: 'valid-secret' } });
    fireEvent.click(screen.getByTestId('observer-unlock-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('observer-dashboard')).toBeTruthy();
    });
    expect(screen.getByTestId('kpi-total-players').textContent).toBe('2');
    expect(screen.getByTestId('kpi-open-issues').textContent).toBe('1');
    expect(screen.getByTestId('admin-difficulty-stats')).toBeTruthy();

    // 4. 切换至 AI 策略调优并发布到线上
    fireEvent.click(screen.getByTestId('admin-tab-ai'));
    fireEvent.click(screen.getByTestId('admin-publish-ai'));
    await waitFor(() => {
      expect(screen.getByTestId('admin-ai-banner')).toBeTruthy();
    });

    // 5. 切换至问题与 Bug 监控并标记已解决
    fireEvent.click(screen.getByTestId('admin-tab-issues'));
    expect(screen.getByTestId('admin-issue-list')).toBeTruthy();
    fireEvent.click(screen.getByTestId('issue-toggle-btn'));
    await waitFor(() => {
      expect(screen.queryByTestId('admin-open-issues-badge')).toBeNull();
    });

    // 6. 锁定退出立即清回锁屏
    fireEvent.click(screen.getByTestId('observer-lock-btn'));
    expect(screen.getByTestId('observer-gate')).toBeTruthy();
  });
});
