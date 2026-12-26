/**
 * 客户端周榜 / 积分总榜与赛事统计服务（localStorage 离线持久化 + 局域网服务端自动同步）。
 */

import {
  buildLeaderboard,
  createEmptyStatsStore,
  getIsoWeekKey,
  recordRoundInStore,
} from '../shared/leaderboard.ts';
import type {
  LeaderboardResponse,
  RoundRecordInput,
  StatsStoreData,
} from '../shared/leaderboard.ts';

const LS_STATS_KEY = 'happy-guandan:stats:v1';

export function loadLocalStats(): StatsStoreData {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(LS_STATS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StatsStoreData>;
        if (parsed && parsed.version === 1 && parsed.allTime && parsed.weekly) {
          const base = createEmptyStatsStore();
          return {
            ...base,
            ...parsed,
            byDifficulty: { ...base.byDifficulty, ...(parsed.byDifficulty ?? {}) },
            byMode: { ...base.byMode, ...(parsed.byMode ?? {}) },
            history: Array.isArray(parsed.history) ? parsed.history.slice(0, 80) : [],
          };
        }
      }
    }
  } catch {
    /* ignore */
  }
  return createEmptyStatsStore();
}

export function saveLocalStats(store: StatsStoreData): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LS_STATS_KEY, JSON.stringify(store));
    }
  } catch {
    /* ignore */
  }
}

export function resetLocalStats(): StatsStoreData {
  const empty = createEmptyStatsStore();
  saveLocalStats(empty);
  return empty;
}

/** 记录单局战绩（本地即时落盘；单机模式同步推送至局域网服务端以便汇总排行榜） */
export async function recordLocalAndSyncRound(input: RoundRecordInput): Promise<void> {
  const store = loadLocalStats();
  const { store: next } = recordRoundInStore(store, input);
  saveLocalStats(next);

  if (input.source === 'solo' && typeof fetch === 'function') {
    try {
      await fetch('/api/stats/record', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
    } catch {
      /* offline solo mode: localStorage already updated */
    }
  }
}

/** 获取最新排行榜（优先拉取服务端汇总榜，离线时回退本地榜） */
export async function fetchLeaderboard(): Promise<LeaderboardResponse> {
  const local = buildLeaderboard(loadLocalStats(), getIsoWeekKey());
  if (typeof fetch !== 'function') return local;
  try {
    const res = await fetch('/api/leaderboard', { cache: 'no-store' });
    if (!res.ok) return local;
    const ct = res.headers.get('content-type') ?? '';
    if (!ct.includes('application/json')) return local;
    const remote = (await res.json()) as LeaderboardResponse;
    if (remote && Array.isArray(remote.allTime) && Array.isArray(remote.weekly)) {
      // 若服务端暂无数据而本地有，则展示本地榜
      if (remote.allTime.length === 0 && local.allTime.length > 0) return local;
      return remote;
    }
  } catch {
    /* ignore */
  }
  return local;
}

/** 获取完整赛事统计（合并服务端与本地，优先服务端） */
export async function fetchFullStats(): Promise<StatsStoreData> {
  const local = loadLocalStats();
  if (typeof fetch !== 'function') return local;
  try {
    const res = await fetch('/api/stats', { cache: 'no-store' });
    if (!res.ok) return local;
    const remote = (await res.json()) as StatsStoreData;
    if (remote && remote.version === 1) {
      if (remote.history.length === 0 && local.history.length > 0) return local;
      return remote;
    }
  } catch {
    /* ignore */
  }
  return local;
}
