/**
 * 满级掼蛋周榜 / 积分总榜与赛事统计模型（纯 TypeScript，前后端共用，零 DOM / Node 依赖）。
 */

import type { AiDifficulty, MatchMode } from '../engine/types.ts';

export interface RoundRecordInput {
  playerName: string;
  mode: MatchMode;
  difficulty: AiDifficulty;
  source: 'solo' | 'lan';
  won: boolean;
  place: 1 | 2 | 3 | 4;
  isDoubleUp: boolean;
  isDoubleDown: boolean;
  passedA: boolean;
  antiTribute: boolean;
  bombsPlayed: number;
  levelGain: number;
  timestamp?: number;
}

export interface RoundHistoryEntry extends RoundRecordInput {
  id: string;
  timestamp: number;
  weekKey: string;
  pointsDelta: number;
}

export interface PlayerStanding {
  playerName: string;
  points: number;
  rounds: number;
  wins: number;
  firstPlaces: number;
  doubleUps: number;
  passedA: number;
  bombsPlayed: number;
  antiTributes: number;
  updatedAt: number;
}

export interface DifficultyBucket {
  rounds: number;
  wins: number;
  doubleUps: number;
  passedA: number;
  totalLevelGain: number;
}

export interface StatsStoreData {
  version: 1;
  allTime: Record<string, PlayerStanding>;
  weekly: Record<string, Record<string, PlayerStanding>>;
  byDifficulty: Record<AiDifficulty, DifficultyBucket>;
  byMode: Record<MatchMode, { rounds: number; wins: number }>;
  history: RoundHistoryEntry[];
}

export interface LeaderboardResponse {
  weekKey: string;
  weekly: PlayerStanding[];
  allTime: PlayerStanding[];
}

const DIFF_MULTIPLIER: Readonly<Record<AiDifficulty, number>> = {
  easy: 0.7,
  normal: 1.0,
  hard: 1.3,
  master: 1.6,
};

/** 计算 ISO 周标识（如 2026-W52），周一为每周起点 */
export function getIsoWeekKey(ts: number = Date.now()): string {
  const d = new Date(ts);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** 根据单副牌结算计算竞技积分增量 */
export function computePointsDelta(input: RoundRecordInput): number {
  let base = 0;
  if (input.won) {
    base = input.isDoubleUp ? 60 : input.levelGain >= 2 ? 45 : 30;
  } else {
    base = input.isDoubleDown ? -30 : -15;
  }

  let bonus = 0;
  if (input.place === 1) bonus += 15;
  if (input.passedA) bonus += 40;
  if (input.antiTribute) bonus += 10;
  bonus += Math.min(15, Math.max(0, input.bombsPlayed) * 3);

  const mult = input.source === 'lan' ? 1.5 : DIFF_MULTIPLIER[input.difficulty];
  return Math.round((base + bonus) * mult);
}

export function createEmptyStatsStore(): StatsStoreData {
  return {
    version: 1,
    allTime: {},
    weekly: {},
    byDifficulty: {
      easy: { rounds: 0, wins: 0, doubleUps: 0, passedA: 0, totalLevelGain: 0 },
      normal: { rounds: 0, wins: 0, doubleUps: 0, passedA: 0, totalLevelGain: 0 },
      hard: { rounds: 0, wins: 0, doubleUps: 0, passedA: 0, totalLevelGain: 0 },
      master: { rounds: 0, wins: 0, doubleUps: 0, passedA: 0, totalLevelGain: 0 },
    },
    byMode: {
      classicA: { rounds: 0, wins: 0 },
      fastFour: { rounds: 0, wins: 0 },
    },
    history: [],
  };
}

function upsertStanding(
  bucket: Record<string, PlayerStanding>,
  input: RoundRecordInput,
  pointsDelta: number,
  ts: number,
): void {
  const name = input.playerName.trim().slice(0, 12) || '牌友';
  const cur: PlayerStanding = bucket[name] ?? {
    playerName: name,
    points: 0,
    rounds: 0,
    wins: 0,
    firstPlaces: 0,
    doubleUps: 0,
    passedA: 0,
    bombsPlayed: 0,
    antiTributes: 0,
    updatedAt: ts,
  };
  cur.points = Math.max(0, cur.points + pointsDelta);
  cur.rounds += 1;
  if (input.won) cur.wins += 1;
  if (input.place === 1) cur.firstPlaces += 1;
  if (input.isDoubleUp) cur.doubleUps += 1;
  if (input.passedA) cur.passedA += 1;
  cur.bombsPlayed += Math.max(0, input.bombsPlayed);
  if (input.antiTribute) cur.antiTributes += 1;
  cur.updatedAt = ts;
  bucket[name] = cur;
}

export function recordRoundInStore(
  store: StatsStoreData,
  input: RoundRecordInput,
): { store: StatsStoreData; entry: RoundHistoryEntry } {
  const ts = input.timestamp ?? Date.now();
  const weekKey = getIsoWeekKey(ts);
  const pointsDelta = computePointsDelta(input);

  upsertStanding(store.allTime, input, pointsDelta, ts);
  if (!store.weekly[weekKey]) store.weekly[weekKey] = {};
  upsertStanding(store.weekly[weekKey]!, input, pointsDelta, ts);

  // 仅保留最近 12 周周榜数据，防止无限膨胀
  const weeks = Object.keys(store.weekly).sort();
  while (weeks.length > 12) {
    const oldest = weeks.shift()!;
    delete store.weekly[oldest];
  }

  const diffBucket = store.byDifficulty[input.difficulty];
  diffBucket.rounds += 1;
  if (input.won) {
    diffBucket.wins += 1;
    diffBucket.totalLevelGain += input.levelGain;
  }
  if (input.isDoubleUp) diffBucket.doubleUps += 1;
  if (input.passedA) diffBucket.passedA += 1;

  const modeBucket = store.byMode[input.mode];
  modeBucket.rounds += 1;
  if (input.won) modeBucket.wins += 1;

  const entry: RoundHistoryEntry = {
    ...input,
    id: `${ts}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: ts,
    weekKey,
    pointsDelta,
  };
  store.history = [entry, ...store.history].slice(0, 80);

  return { store, entry };
}

export function sortStandings(bucket: Record<string, PlayerStanding> | undefined): PlayerStanding[] {
  if (!bucket) return [];
  return Object.values(bucket).sort(
    (a, b) =>
      b.points - a.points ||
      b.wins - a.wins ||
      b.doubleUps - a.doubleUps ||
      b.passedA - a.passedA ||
      a.rounds - b.rounds,
  );
}

export function buildLeaderboard(
  store: StatsStoreData,
  weekKey: string = getIsoWeekKey(),
): LeaderboardResponse {
  return {
    weekKey,
    weekly: sortStandings(store.weekly[weekKey]).slice(0, 50),
    allTime: sortStandings(store.allTime).slice(0, 50),
  };
}
