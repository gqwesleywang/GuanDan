/**
 * 服务端周榜 / 积分总榜与赛事数据持久化存储（零外部依赖，JSON 文件落盘）。
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  buildLeaderboard,
  createEmptyStatsStore,
  getIsoWeekKey,
  recordRoundInStore,
} from '../shared/leaderboard.ts';
import type {
  LeaderboardResponse,
  RoundHistoryEntry,
  RoundRecordInput,
  StatsStoreData,
} from '../shared/leaderboard.ts';

export class StatsStore {
  private data: StatsStoreData;
  private readonly filePath: string | null;

  constructor(filePath: string | null = path.resolve(process.cwd(), '.guandan-data', 'stats.json')) {
    this.filePath = filePath;
    this.data = this.load();
  }

  private load(): StatsStoreData {
    if (!this.filePath) return createEmptyStatsStore();
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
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
    } catch {
      /* ignore corrupt file and start fresh */
    }
    return createEmptyStatsStore();
  }

  private save(): void {
    if (!this.filePath) return;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf8');
    } catch {
      /* ignore disk write failure in read-only environments */
    }
  }

  recordRound(input: RoundRecordInput): RoundHistoryEntry {
    const res = recordRoundInStore(this.data, input);
    this.data = res.store;
    this.save();
    return res.entry;
  }

  getLeaderboard(weekKey: string = getIsoWeekKey()): LeaderboardResponse {
    return buildLeaderboard(this.data, weekKey);
  }

  getFullStats(): StatsStoreData {
    return this.data;
  }

  reset(): void {
    this.data = createEmptyStatsStore();
    this.save();
  }
}
