/**
 * 满级掼蛋私有后台数据模型与持久化存储（前后端 + Cloudflare Durable Object 共用，零 DOM / Node 依赖）。
 *
 * 统一承载四类全站持久化状态：
 * 1. 玩家访问、在线心跳、硬件指纹与地域网络档案（支持按地域/网络合并）
 * 2. 单机与联机四档难度胜率、双上、过A、对局流水与周榜/总榜积分
 * 3. 客户端自动采集的 Bug、崩溃与交互异常问题单（按指纹聚合 + 处理状态流转）
 * 4. 后台可远程调节并全站发布的四档电脑 AI 策略参数
 */

import {
  DEFAULT_AI_PARAMS,
  sanitizeAiParamsMap,
} from '../engine/rules/aiParams.ts';
import type { AiStrategyParams } from '../engine/rules/aiParams.ts';
import type { AiDifficulty, MatchMode, Seat } from '../engine/types.ts';
import type { RoomSummary, SeatMode } from './lanProtocol.ts';
import {
  buildLeaderboard,
  computePointsDelta,
  createEmptyStatsStore,
  getIsoWeekKey,
  recordRoundInStore,
} from './leaderboard.ts';
import type {
  LeaderboardResponse,
  RoundHistoryEntry,
  RoundRecordInput,
  StatsStoreData,
} from './leaderboard.ts';

export interface DeviceTelemetry {
  clientId: string;
  deviceTag: string;
  playerName: string;
  os: string;
  deviceModel: string;
  webglRenderer: string;
  browser: string;
  screen: string;
  viewport: string;
  touchPoints: number;
  language: string;
  timezone: string;
  userAgent: string;
}

export interface NetworkMeta {
  ip: string;
  country: string;
  region: string;
  city: string;
  isp: string;
}

export type IssueKind =
  | 'js_error'
  | 'promise_rejection'
  | 'react_crash'
  | 'interaction_error'
  | 'ai_stall'
  | 'network_error'
  | 'media_error'
  | 'layout_anomaly'
  | 'perf_jank';

export type IssueSeverity = 'error' | 'warn' | 'info';
export type IssueStatus = 'open' | 'resolved';

export type TelemetryClientEvent =
  | {
      type: 'VISIT';
      device: DeviceTelemetry;
      activity?: string;
    }
  | {
      type: 'HEARTBEAT';
      clientId: string;
      playerName: string;
      activity: string;
    }
  | {
      type: 'ROUND_RESULT';
      roundId: string;
      clientId: string;
      playerName: string;
      mode: 'solo' | 'lan';
      matchMode: MatchMode;
      difficulty: AiDifficulty;
      roomCode?: string;
      won: boolean;
      place: 1 | 2 | 3 | 4;
      isDoubleUp: boolean;
      isDoubleDown: boolean;
      passedA: boolean;
      antiTribute: boolean;
      bombsPlayed: number;
      levelGain: number;
      pointsDelta: number;
    }
  | {
      type: 'ISSUE';
      kind: IssueKind;
      severity: IssueSeverity;
      message: string;
      stack?: string;
      fingerprint?: string;
      context?: Record<string, string | number | boolean>;
      clientId: string;
      playerName?: string;
      os?: string;
      deviceModel?: string;
      browser?: string;
      viewport?: string;
      appVersion?: string;
    };

export interface PlayerDifficultyStats {
  rounds: number;
  wins: number;
  firstPlaces: number;
  doubleUps: number;
  doubleDowns: number;
  passedA: number;
  totalLevelGain: number;
}

export interface ObserverPlayerRecord {
  clientId: string;
  playerName: string;
  pastNames: string[];
  deviceTag: string;
  os: string;
  deviceModel: string;
  webglRenderer: string;
  browser: string;
  screen: string;
  viewport: string;
  touchPoints: number;
  language: string;
  timezone: string;
  userAgent: string;
  ip: string;
  country: string;
  region: string;
  city: string;
  isp: string;
  firstSeenAt: number;
  lastSeenAt: number;
  visitCount: number;
  onlineNow: boolean;
  currentActivity: string;
  totalRounds: number;
  soloRounds: number;
  lanRounds: number;
  wins: number;
  firstPlaces: number;
  doubleUps: number;
  doubleDowns: number;
  passedA: number;
  antiTributes: number;
  bombsPlayed: number;
  totalLevelGain: number;
  totalPointsDelta: number;
  preferredMode: MatchMode;
  preferredDifficulty: AiDifficulty;
  byDifficulty: Record<AiDifficulty, PlayerDifficultyStats>;
}

export interface ObserverRoundParticipant {
  clientId: string | null;
  name: string;
  isAi: boolean;
  won: boolean;
  place: 1 | 2 | 3 | 4;
  pointsDelta: number;
}

export interface ObserverRoundRecord {
  id: string;
  timestamp: number;
  mode: 'solo' | 'lan';
  matchMode: MatchMode;
  difficulty: AiDifficulty;
  roomCode: string | null;
  winningTeam: 0 | 1;
  levelGain: number;
  isDoubleDown: boolean;
  passedA: boolean;
  participants: ObserverRoundParticipant[];
}

export interface ObserverIssueRecord {
  id: string;
  fingerprint: string;
  kind: IssueKind;
  severity: IssueSeverity;
  message: string;
  stack: string;
  context: Record<string, string | number | boolean>;
  clientId: string;
  playerName: string;
  os: string;
  deviceModel: string;
  browser: string;
  viewport: string;
  appVersion: string;
  ip: string;
  geo: string;
  firstSeenAt: number;
  lastSeenAt: number;
  occurrences: number;
  affectedClientIds: string[];
  status: IssueStatus;
}

export interface ObserverLiveRoomSeat {
  seat: Seat;
  mode: SeatMode;
  name: string;
  connected: boolean;
  isHost: boolean;
  clientId: string | null;
}

export interface ObserverLiveRoom {
  code: string;
  name: string;
  phase: 'lobby' | 'playing' | 'ended';
  round: number;
  matchMode: MatchMode;
  aiDifficulty: AiDifficulty;
  seats: [
    ObserverLiveRoomSeat,
    ObserverLiveRoomSeat,
    ObserverLiveRoomSeat,
    ObserverLiveRoomSeat,
  ];
}

export interface ObserverRegionNetworkGroup {
  groupKey: string;
  country: string;
  region: string;
  city: string;
  isp: string;
  ip: string;
  geoLabel: string;
  networkLabel: string;
  playerCount: number;
  onlineCount: number;
  visitCount: number;
  totalRounds: number;
  soloRounds: number;
  lanRounds: number;
  wins: number;
  firstPlaces: number;
  doubleUps: number;
  doubleDowns: number;
  passedA: number;
  bombsPlayed: number;
  totalPointsDelta: number;
  firstSeenAt: number;
  lastSeenAt: number;
  playerNames: string[];
  deviceLabels: string[];
  clientIds: string[];
}

export interface ObserverDifficultyStat {
  difficulty: AiDifficulty;
  rounds: number;
  wins: number;
  winRate: number;
  firstPlaces: number;
  doubleUps: number;
  doubleDowns: number;
  passedA: number;
  avgLevelGain: number;
}

export interface ObserverDashboardData {
  generatedAt: number;
  storageBackend: 'durable-object-sqlite' | 'memory';
  summary: {
    totalPlayers: number;
    onlinePlayers: number;
    todayActivePlayers: number;
    totalVisits: number;
    totalRounds: number;
    soloRounds: number;
    lanRounds: number;
    totalWins: number;
    overallWinRate: number;
    doubleUps: number;
    passedA: number;
    activeRooms: number;
    openIssues: number;
    totalIssueEvents: number;
  };
  difficultyStats: ObserverDifficultyStat[];
  activeRooms: RoomSummary[];
  liveRoomDetails: ObserverLiveRoom[];
  players: ObserverPlayerRecord[];
  regionNetworkGroups: ObserverRegionNetworkGroup[];
  recentRounds: ObserverRoundRecord[];
  issues: ObserverIssueRecord[];
  aiParams: Record<AiDifficulty, AiStrategyParams>;
  aiParamsUpdatedAt: number;
}

export interface SqlCursor<T = Record<string, unknown>> {
  toArray(): T[];
}

export interface SqlStorageLike {
  exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]): SqlCursor<T>;
}

const MAX_ROUNDS_RETAINED = 300;
const MAX_ISSUES_RETAINED = 240;
const HEARTBEAT_ONLINE_MS = 90_000;
const DIFF_ORDER: readonly AiDifficulty[] = ['easy', 'normal', 'hard', 'master'];
const VALID_ISSUE_KINDS = new Set<IssueKind>([
  'js_error',
  'promise_rejection',
  'react_crash',
  'interaction_error',
  'ai_stall',
  'network_error',
  'media_error',
  'layout_anomaly',
  'perf_jank',
]);

function clip(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : fallback;
}

function finiteInt(raw: unknown, fallback = 0): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function emptyNetwork(): NetworkMeta {
  return { ip: '', country: '', region: '', city: '', isp: '' };
}

function parseMatchMode(raw: unknown): MatchMode {
  return raw === 'fastFour' ? 'fastFour' : 'classicA';
}

function parseDifficulty(raw: unknown): AiDifficulty {
  if (raw === 'easy' || raw === 'normal' || raw === 'hard' || raw === 'master') return raw;
  return 'normal';
}

function parsePlace(raw: unknown): 1 | 2 | 3 | 4 {
  const n = finiteInt(raw, 4);
  if (n === 1 || n === 2 || n === 3 || n === 4) return n;
  return 4;
}

function emptyDiffBucket(): PlayerDifficultyStats {
  return {
    rounds: 0,
    wins: 0,
    firstPlaces: 0,
    doubleUps: 0,
    doubleDowns: 0,
    passedA: 0,
    totalLevelGain: 0,
  };
}

function createEmptyByDifficulty(): Record<AiDifficulty, PlayerDifficultyStats> {
  return {
    easy: emptyDiffBucket(),
    normal: emptyDiffBucket(),
    hard: emptyDiffBucket(),
    master: emptyDiffBucket(),
  };
}

function parseByDifficulty(raw: string): Record<AiDifficulty, PlayerDifficultyStats> {
  const base = createEmptyByDifficulty();
  try {
    const parsed = JSON.parse(raw) as Partial<Record<AiDifficulty, Partial<PlayerDifficultyStats>>>;
    for (const d of DIFF_ORDER) {
      const b = parsed?.[d];
      if (b && typeof b === 'object') {
        base[d] = {
          rounds: Math.max(0, finiteInt(b.rounds, 0)),
          wins: Math.max(0, finiteInt(b.wins, 0)),
          firstPlaces: Math.max(0, finiteInt(b.firstPlaces, 0)),
          doubleUps: Math.max(0, finiteInt(b.doubleUps, 0)),
          doubleDowns: Math.max(0, finiteInt(b.doubleDowns, 0)),
          passedA: Math.max(0, finiteInt(b.passedA, 0)),
          totalLevelGain: Math.max(0, finiteInt(b.totalLevelGain, 0)),
        };
      }
    }
  } catch {
    /* ignore */
  }
  return base;
}

function sanitizeContext(raw: unknown): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string | number | boolean> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 16) break;
    const key = clip(k, 32);
    if (!key) continue;
    if (typeof v === 'string') {
      out[key] = v.trim().slice(0, 140);
      count += 1;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[key] = Math.round(v * 100) / 100;
      count += 1;
    } else if (typeof v === 'boolean') {
      out[key] = v;
      count += 1;
    }
  }
  return out;
}

function buildIssueFingerprint(kind: IssueKind, message: string, custom?: string): string {
  if (custom && custom.trim().length > 0) return custom.trim().slice(0, 96);
  const normalized = message
    .replace(/\b\d+\b/g, '#')
    .replace(/https?:\/\/\S+/g, '<url>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);
  return `${kind}:${normalized || 'unknown'}`;
}

function hashFingerprint(fp: string): string {
  let h = 2166136261;
  for (let i = 0; i < fp.length; i++) {
    h ^= fp.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `iss-${(h >>> 0).toString(36)}`;
}

function formatGeo(net: NetworkMeta): string {
  const parts = [net.country, net.region, net.city].filter((x) => x.length > 0);
  return parts.length > 0 ? parts.join(' · ') : '';
}

export function sanitizeDeviceTelemetry(raw: Partial<DeviceTelemetry> | undefined): DeviceTelemetry | null {
  if (!raw) return null;
  const clientId = clip(raw.clientId, 64);
  if (!clientId) return null;
  return {
    clientId,
    deviceTag: clip(raw.deviceTag, 8),
    playerName: clip(raw.playerName, 24, '玩家'),
    os: clip(raw.os, 40, '未知系统'),
    deviceModel: clip(raw.deviceModel, 64),
    webglRenderer: clip(raw.webglRenderer, 140),
    browser: clip(raw.browser, 48),
    screen: clip(raw.screen, 32),
    viewport: clip(raw.viewport, 32),
    touchPoints: Math.max(0, Math.min(32, finiteInt(raw.touchPoints, 0))),
    language: clip(raw.language, 24),
    timezone: clip(raw.timezone, 64),
    userAgent: clip(raw.userAgent, 320),
  };
}

export function sanitizeTelemetryEvent(raw: unknown): TelemetryClientEvent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.type === 'VISIT') {
    const device = sanitizeDeviceTelemetry(obj.device as Partial<DeviceTelemetry> | undefined);
    if (!device) return null;
    return {
      type: 'VISIT',
      device,
      activity: clip(obj.activity, 48, '大厅空闲'),
    };
  }
  if (obj.type === 'HEARTBEAT') {
    const clientId = clip(obj.clientId, 64);
    if (!clientId) return null;
    return {
      type: 'HEARTBEAT',
      clientId,
      playerName: clip(obj.playerName, 24, '玩家'),
      activity: clip(obj.activity, 48, '在线'),
    };
  }
  if (obj.type === 'ROUND_RESULT') {
    const clientId = clip(obj.clientId, 64);
    const roundId = clip(obj.roundId, 80);
    if (!clientId || !roundId) return null;
    const matchMode = parseMatchMode(obj.matchMode);
    const difficulty = parseDifficulty(obj.difficulty);
    const mode: 'solo' | 'lan' = obj.mode === 'lan' ? 'lan' : 'solo';
    const won = obj.won === true;
    const place = parsePlace(obj.place);
    const isDoubleUp = obj.isDoubleUp === true;
    const isDoubleDown = obj.isDoubleDown === true;
    const passedA = obj.passedA === true;
    const antiTribute = obj.antiTribute === true;
    const bombsPlayed = Math.max(0, Math.min(12, finiteInt(obj.bombsPlayed, 0)));
    const levelGain = Math.max(0, Math.min(3, finiteInt(obj.levelGain, 0)));
    const pointsDelta =
      typeof obj.pointsDelta === 'number' && Number.isFinite(obj.pointsDelta)
        ? Math.max(-500, Math.min(500, Math.trunc(obj.pointsDelta)))
        : computePointsDelta({
            playerName: clip(obj.playerName, 24, '玩家'),
            mode: matchMode,
            difficulty,
            source: mode,
            won,
            place,
            isDoubleUp,
            isDoubleDown,
            passedA,
            antiTribute,
            bombsPlayed,
            levelGain,
          });
    return {
      type: 'ROUND_RESULT',
      roundId,
      clientId,
      playerName: clip(obj.playerName, 24, '玩家'),
      mode,
      matchMode,
      difficulty,
      roomCode: clip(obj.roomCode, 12) || undefined,
      won,
      place,
      isDoubleUp,
      isDoubleDown,
      passedA,
      antiTribute,
      bombsPlayed,
      levelGain,
      pointsDelta,
    };
  }
  if (obj.type === 'ISSUE') {
    const rawKind = typeof obj.kind === 'string' ? (obj.kind as IssueKind) : 'js_error';
    const kind: IssueKind = VALID_ISSUE_KINDS.has(rawKind) ? rawKind : 'js_error';
    const severity: IssueSeverity =
      obj.severity === 'error' || obj.severity === 'warn' || obj.severity === 'info'
        ? obj.severity
        : 'error';
    const message = clip(obj.message, 320);
    if (!message) return null;
    const clientId = clip(obj.clientId, 64, 'anonymous');
    return {
      type: 'ISSUE',
      kind,
      severity,
      message,
      stack: clip(obj.stack, 2400) || undefined,
      fingerprint: clip(obj.fingerprint, 96) || undefined,
      context: sanitizeContext(obj.context),
      clientId,
      playerName: clip(obj.playerName, 24) || undefined,
      os: clip(obj.os, 40) || undefined,
      deviceModel: clip(obj.deviceModel, 64) || undefined,
      browser: clip(obj.browser, 48) || undefined,
      viewport: clip(obj.viewport, 32) || undefined,
      appVersion: clip(obj.appVersion, 24) || undefined,
    };
  }
  return null;
}

/** 从 Cloudflare Request 提取访客 IP 与地域网络信息（本地环境返回空字段） */
export function extractNetworkMeta(request: Request): NetworkMeta {
  const cf = (request as Request & { cf?: Record<string, unknown> }).cf;
  const ip =
    clip(request.headers.get('CF-Connecting-IP'), 64) ||
    clip(request.headers.get('X-Forwarded-For')?.split(',')[0], 64);
  return {
    ip,
    country: clip(cf?.country, 16),
    region: clip(cf?.region, 64),
    city: clip(cf?.city, 64),
    isp: clip(cf?.asOrganization, 96),
  };
}

/** 恒定时间字符串比对，防止密钥长度或时序旁路 */
export function constantTimeEqual(a: string, b: string): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

/** 从请求头提取私有后台密钥 */
export function extractProvidedObserverKey(request: Request): string {
  const direct = request.headers.get('X-Observer-Key');
  if (direct && direct.trim().length > 0) return direct.trim();
  const auth = request.headers.get('Authorization');
  if (auth && /^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  return '';
}

/** 统一鉴权校验（fail-closed：未配置密钥返 503，口令错误或缺失返 401） */
export function verifyObserverRequest(
  request: Request,
  expectedKey: string | undefined,
): Response | null {
  const expected = expectedKey?.trim() ?? '';
  if (!expected) {
    return Response.json(
      {
        ok: false,
        code: 'OBSERVER_KEY_NOT_CONFIGURED',
        message: '服务端尚未配置 OBSERVER_KEY 密钥，暂禁止访问私有后台。',
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const provided = extractProvidedObserverKey(request);
  if (!provided || !constantTimeEqual(provided, expected)) {
    return Response.json(
      { ok: false, code: 'UNAUTHORIZED', message: '后台口令无效或缺失' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return null;
}

interface SqlPlayerRow {
  client_id: string;
  player_name: string;
  past_names_json: string;
  device_tag: string;
  os: string;
  device_model: string;
  webgl_renderer: string;
  browser: string;
  screen: string;
  viewport: string;
  touch_points: number;
  language: string;
  timezone: string;
  user_agent: string;
  ip: string;
  country: string;
  region: string;
  city: string;
  isp: string;
  first_seen_at: number;
  last_seen_at: number;
  visit_count: number;
  current_activity: string;
  total_rounds: number;
  solo_rounds: number;
  lan_rounds: number;
  wins: number;
  first_places: number;
  double_ups: number;
  double_downs: number;
  passed_a: number;
  anti_tributes: number;
  bombs_played: number;
  total_level_gain: number;
  total_points_delta: number;
  preferred_mode: string;
  preferred_difficulty: string;
  by_difficulty_json: string;
}

interface SqlRoundRow {
  id: string;
  timestamp: number;
  mode: string;
  match_mode: string;
  difficulty: string;
  room_code: string | null;
  winning_team: number;
  level_gain: number;
  is_double_down: number;
  passed_a: number;
  participants_json: string;
}

interface SqlIssueRow {
  id: string;
  fingerprint: string;
  kind: string;
  severity: string;
  message: string;
  stack: string;
  context_json: string;
  client_id: string;
  player_name: string;
  os: string;
  device_model: string;
  browser: string;
  viewport: string;
  app_version: string;
  ip: string;
  geo: string;
  first_seen_at: number;
  last_seen_at: number;
  occurrences: number;
  affected_client_ids_json: string;
  status: string;
}

interface SqlKvRow {
  k: string;
  v: string;
  updated_at: number;
}

function parseJsonArray<T>(raw: string): T[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function parseJsonRecord(raw: string): Record<string, string | number | boolean> {
  try {
    return sanitizeContext(JSON.parse(raw));
  } catch {
    return {};
  }
}

function mergePastNames(existing: string[], currentName: string, nextName: string): string[] {
  const set = new Set(existing);
  if (currentName && currentName !== nextName) set.add(currentName);
  set.delete(nextName);
  return [...set].slice(-8);
}

function createFreshPlayer(
  clientId: string,
  playerName: string,
  network: NetworkMeta,
  activity: string,
  now: number,
  device?: DeviceTelemetry,
): ObserverPlayerRecord {
  return {
    clientId,
    playerName: playerName || '玩家',
    pastNames: [],
    deviceTag: device?.deviceTag ?? '',
    os: device?.os ?? '未知系统',
    deviceModel: device?.deviceModel ?? '',
    webglRenderer: device?.webglRenderer ?? '',
    browser: device?.browser ?? '',
    screen: device?.screen ?? '',
    viewport: device?.viewport ?? '',
    touchPoints: device?.touchPoints ?? 0,
    language: device?.language ?? '',
    timezone: device?.timezone ?? '',
    userAgent: device?.userAgent ?? '',
    ip: network.ip,
    country: network.country,
    region: network.region,
    city: network.city,
    isp: network.isp,
    firstSeenAt: now,
    lastSeenAt: now,
    visitCount: 1,
    onlineNow: true,
    currentActivity: activity,
    totalRounds: 0,
    soloRounds: 0,
    lanRounds: 0,
    wins: 0,
    firstPlaces: 0,
    doubleUps: 0,
    doubleDowns: 0,
    passedA: 0,
    antiTributes: 0,
    bombsPlayed: 0,
    totalLevelGain: 0,
    totalPointsDelta: 0,
    preferredMode: 'classicA',
    preferredDifficulty: 'normal',
    byDifficulty: createEmptyByDifficulty(),
  };
}

/**
 * 满级掼蛋全站观测与配置仓：
 * - 传入 `sql` 时持久化到 Cloudflare Durable Object 内置 SQLite；
 * - 未传 `sql` 时使用内存存储（本地开发服与单测共用同一套逻辑）。
 */
export class ObserverStore {
  private readonly sql: SqlStorageLike | null;
  private readonly memPlayers = new Map<string, ObserverPlayerRecord>();
  private readonly memRounds: ObserverRoundRecord[] = [];
  private readonly memIssues = new Map<string, ObserverIssueRecord>();
  private readonly recordedRoundIds = new Set<string>();
  private readonly activeWsClients = new Map<string, { activity: string; updatedAt: number }>();
  private aiParams: Record<AiDifficulty, AiStrategyParams> = sanitizeAiParamsMap(DEFAULT_AI_PARAMS);
  private aiParamsUpdatedAt = 0;
  private leaderboardData: StatsStoreData = createEmptyStatsStore();

  constructor(sql: SqlStorageLike | null = null) {
    this.sql = sql;
    if (this.sql) {
      this.initSchema();
      this.hydrateKv();
    }
  }

  private initSchema(): void {
    if (!this.sql) return;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS observer_players (
        client_id TEXT PRIMARY KEY,
        player_name TEXT NOT NULL,
        past_names_json TEXT NOT NULL DEFAULT '[]',
        device_tag TEXT NOT NULL DEFAULT '',
        os TEXT NOT NULL DEFAULT '',
        device_model TEXT NOT NULL DEFAULT '',
        webgl_renderer TEXT NOT NULL DEFAULT '',
        browser TEXT NOT NULL DEFAULT '',
        screen TEXT NOT NULL DEFAULT '',
        viewport TEXT NOT NULL DEFAULT '',
        touch_points INTEGER NOT NULL DEFAULT 0,
        language TEXT NOT NULL DEFAULT '',
        timezone TEXT NOT NULL DEFAULT '',
        user_agent TEXT NOT NULL DEFAULT '',
        ip TEXT NOT NULL DEFAULT '',
        country TEXT NOT NULL DEFAULT '',
        region TEXT NOT NULL DEFAULT '',
        city TEXT NOT NULL DEFAULT '',
        isp TEXT NOT NULL DEFAULT '',
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        visit_count INTEGER NOT NULL DEFAULT 1,
        current_activity TEXT NOT NULL DEFAULT '',
        total_rounds INTEGER NOT NULL DEFAULT 0,
        solo_rounds INTEGER NOT NULL DEFAULT 0,
        lan_rounds INTEGER NOT NULL DEFAULT 0,
        wins INTEGER NOT NULL DEFAULT 0,
        first_places INTEGER NOT NULL DEFAULT 0,
        double_ups INTEGER NOT NULL DEFAULT 0,
        double_downs INTEGER NOT NULL DEFAULT 0,
        passed_a INTEGER NOT NULL DEFAULT 0,
        anti_tributes INTEGER NOT NULL DEFAULT 0,
        bombs_played INTEGER NOT NULL DEFAULT 0,
        total_level_gain INTEGER NOT NULL DEFAULT 0,
        total_points_delta INTEGER NOT NULL DEFAULT 0,
        preferred_mode TEXT NOT NULL DEFAULT 'classicA',
        preferred_difficulty TEXT NOT NULL DEFAULT 'normal',
        by_difficulty_json TEXT NOT NULL DEFAULT '{}'
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS observer_rounds (
        id TEXT PRIMARY KEY,
        timestamp INTEGER NOT NULL,
        mode TEXT NOT NULL,
        match_mode TEXT NOT NULL,
        difficulty TEXT NOT NULL,
        room_code TEXT,
        winning_team INTEGER NOT NULL DEFAULT 0,
        level_gain INTEGER NOT NULL DEFAULT 0,
        is_double_down INTEGER NOT NULL DEFAULT 0,
        passed_a INTEGER NOT NULL DEFAULT 0,
        participants_json TEXT NOT NULL DEFAULT '[]'
      )
    `);
    this.sql.exec(
      `CREATE INDEX IF NOT EXISTS idx_gd_rounds_ts ON observer_rounds (timestamp DESC)`,
    );
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS observer_issues (
        id TEXT PRIMARY KEY,
        fingerprint TEXT UNIQUE NOT NULL,
        kind TEXT NOT NULL,
        severity TEXT NOT NULL,
        message TEXT NOT NULL,
        stack TEXT NOT NULL DEFAULT '',
        context_json TEXT NOT NULL DEFAULT '{}',
        client_id TEXT NOT NULL DEFAULT '',
        player_name TEXT NOT NULL DEFAULT '',
        os TEXT NOT NULL DEFAULT '',
        device_model TEXT NOT NULL DEFAULT '',
        browser TEXT NOT NULL DEFAULT '',
        viewport TEXT NOT NULL DEFAULT '',
        app_version TEXT NOT NULL DEFAULT '',
        ip TEXT NOT NULL DEFAULT '',
        geo TEXT NOT NULL DEFAULT '',
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        occurrences INTEGER NOT NULL DEFAULT 1,
        affected_client_ids_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'open'
      )
    `);
    this.sql.exec(
      `CREATE INDEX IF NOT EXISTS idx_gd_issues_ts ON observer_issues (last_seen_at DESC)`,
    );
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS observer_kv (
        k TEXT PRIMARY KEY,
        v TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `);
  }

  private hydrateKv(): void {
    if (!this.sql) return;
    const rows = this.sql.exec<SqlKvRow>(`SELECT k, v, updated_at FROM observer_kv`).toArray();
    for (const row of rows) {
      if (row.k === 'ai_params') {
        try {
          this.aiParams = sanitizeAiParamsMap(JSON.parse(row.v));
          this.aiParamsUpdatedAt = row.updated_at;
        } catch {
          /* ignore */
        }
      } else if (row.k === 'leaderboard') {
        try {
          const parsed = JSON.parse(row.v) as Partial<StatsStoreData>;
          if (parsed && parsed.version === 1 && parsed.allTime && parsed.weekly) {
            const base = createEmptyStatsStore();
            this.leaderboardData = {
              ...base,
              ...parsed,
              byDifficulty: { ...base.byDifficulty, ...(parsed.byDifficulty ?? {}) },
              byMode: { ...base.byMode, ...(parsed.byMode ?? {}) },
              history: Array.isArray(parsed.history) ? parsed.history.slice(0, 80) : [],
            };
          }
        } catch {
          /* ignore */
        }
      }
    }
  }

  private writeKv(key: string, value: unknown, updatedAt = Date.now()): void {
    if (!this.sql) return;
    this.sql.exec(
      `INSERT INTO observer_kv (k, v, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at`,
      key,
      JSON.stringify(value),
      updatedAt,
    );
  }

  /* ---------------- 远程全局 AI 策略参数 ---------------- */

  getAiParamsSnapshot(): { params: Record<AiDifficulty, AiStrategyParams>; updatedAt: number } {
    return {
      params: sanitizeAiParamsMap(this.aiParams),
      updatedAt: this.aiParamsUpdatedAt,
    };
  }

  saveAiParams(
    raw: unknown,
    now = Date.now(),
  ): { params: Record<AiDifficulty, AiStrategyParams>; updatedAt: number } {
    this.aiParams = sanitizeAiParamsMap(raw);
    this.aiParamsUpdatedAt = now;
    this.writeKv('ai_params', this.aiParams, now);
    return this.getAiParamsSnapshot();
  }

  resetAiParams(now = Date.now()): { params: Record<AiDifficulty, AiStrategyParams>; updatedAt: number } {
    return this.saveAiParams(DEFAULT_AI_PARAMS, now);
  }

  /* ---------------- 全站周榜与积分总榜 ---------------- */

  recordLeaderboardRound(input: RoundRecordInput): RoundHistoryEntry {
    const res = recordRoundInStore(this.leaderboardData, input);
    this.leaderboardData = res.store;
    this.writeKv('leaderboard', this.leaderboardData, Date.now());
    return res.entry;
  }

  getLeaderboard(weekKey: string = getIsoWeekKey()): LeaderboardResponse {
    return buildLeaderboard(this.leaderboardData, weekKey);
  }

  getFullLeaderboardStats(): StatsStoreData {
    return this.leaderboardData;
  }

  /* ---------------- 玩家与对局持久化 ---------------- */

  private getPlayer(clientId: string): ObserverPlayerRecord | null {
    if (!this.sql) {
      return this.memPlayers.get(clientId) ?? null;
    }
    const rows = this.sql
      .exec<SqlPlayerRow>(`SELECT * FROM observer_players WHERE client_id = ?`, clientId)
      .toArray();
    if (rows.length === 0) return null;
    return this.rowToPlayer(rows[0]!, Date.now());
  }

  private rowToPlayer(r: SqlPlayerRow, now: number): ObserverPlayerRecord {
    const wsLive = this.activeWsClients.get(r.client_id);
    const onlineNow = wsLive !== undefined || now - r.last_seen_at <= HEARTBEAT_ONLINE_MS;
    return {
      clientId: r.client_id,
      playerName: r.player_name,
      pastNames: parseJsonArray<string>(r.past_names_json),
      deviceTag: r.device_tag,
      os: r.os,
      deviceModel: r.device_model,
      webglRenderer: r.webgl_renderer,
      browser: r.browser,
      screen: r.screen,
      viewport: r.viewport,
      touchPoints: r.touch_points,
      language: r.language,
      timezone: r.timezone,
      userAgent: r.user_agent,
      ip: r.ip,
      country: r.country,
      region: r.region,
      city: r.city,
      isp: r.isp,
      firstSeenAt: r.first_seen_at,
      lastSeenAt: r.last_seen_at,
      visitCount: r.visit_count,
      onlineNow,
      currentActivity: wsLive?.activity ?? (onlineNow ? r.current_activity : '已离线'),
      totalRounds: r.total_rounds,
      soloRounds: r.solo_rounds,
      lanRounds: r.lan_rounds,
      wins: r.wins,
      firstPlaces: r.first_places,
      doubleUps: r.double_ups,
      doubleDowns: r.double_downs,
      passedA: r.passed_a,
      antiTributes: r.anti_tributes,
      bombsPlayed: r.bombs_played,
      totalLevelGain: r.total_level_gain,
      totalPointsDelta: r.total_points_delta,
      preferredMode: parseMatchMode(r.preferred_mode),
      preferredDifficulty: parseDifficulty(r.preferred_difficulty),
      byDifficulty: parseByDifficulty(r.by_difficulty_json),
    };
  }

  private upsertPlayer(p: ObserverPlayerRecord): void {
    if (!this.sql) {
      this.memPlayers.set(p.clientId, {
        ...p,
        byDifficulty: {
          easy: { ...p.byDifficulty.easy },
          normal: { ...p.byDifficulty.normal },
          hard: { ...p.byDifficulty.hard },
          master: { ...p.byDifficulty.master },
        },
      });
      return;
    }
    this.sql.exec(
      `INSERT INTO observer_players (
        client_id, player_name, past_names_json, device_tag, os, device_model,
        webgl_renderer, browser, screen, viewport, touch_points, language, timezone,
        user_agent, ip, country, region, city, isp, first_seen_at, last_seen_at,
        visit_count, current_activity, total_rounds, solo_rounds, lan_rounds, wins,
        first_places, double_ups, double_downs, passed_a, anti_tributes, bombs_played,
        total_level_gain, total_points_delta, preferred_mode, preferred_difficulty, by_difficulty_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(client_id) DO UPDATE SET
        player_name = excluded.player_name,
        past_names_json = excluded.past_names_json,
        device_tag = excluded.device_tag,
        os = excluded.os,
        device_model = excluded.device_model,
        webgl_renderer = excluded.webgl_renderer,
        browser = excluded.browser,
        screen = excluded.screen,
        viewport = excluded.viewport,
        touch_points = excluded.touch_points,
        language = excluded.language,
        timezone = excluded.timezone,
        user_agent = excluded.user_agent,
        ip = excluded.ip,
        country = excluded.country,
        region = excluded.region,
        city = excluded.city,
        isp = excluded.isp,
        last_seen_at = excluded.last_seen_at,
        visit_count = excluded.visit_count,
        current_activity = excluded.current_activity,
        total_rounds = excluded.total_rounds,
        solo_rounds = excluded.solo_rounds,
        lan_rounds = excluded.lan_rounds,
        wins = excluded.wins,
        first_places = excluded.first_places,
        double_ups = excluded.double_ups,
        double_downs = excluded.double_downs,
        passed_a = excluded.passed_a,
        anti_tributes = excluded.anti_tributes,
        bombs_played = excluded.bombs_played,
        total_level_gain = excluded.total_level_gain,
        total_points_delta = excluded.total_points_delta,
        preferred_mode = excluded.preferred_mode,
        preferred_difficulty = excluded.preferred_difficulty,
        by_difficulty_json = excluded.by_difficulty_json`,
      p.clientId,
      p.playerName,
      JSON.stringify(p.pastNames),
      p.deviceTag,
      p.os,
      p.deviceModel,
      p.webglRenderer,
      p.browser,
      p.screen,
      p.viewport,
      p.touchPoints,
      p.language,
      p.timezone,
      p.userAgent,
      p.ip,
      p.country,
      p.region,
      p.city,
      p.isp,
      p.firstSeenAt,
      p.lastSeenAt,
      p.visitCount,
      p.currentActivity,
      p.totalRounds,
      p.soloRounds,
      p.lanRounds,
      p.wins,
      p.firstPlaces,
      p.doubleUps,
      p.doubleDowns,
      p.passedA,
      p.antiTributes,
      p.bombsPlayed,
      p.totalLevelGain,
      p.totalPointsDelta,
      p.preferredMode,
      p.preferredDifficulty,
      JSON.stringify(p.byDifficulty),
    );
  }

  private hasRoundId(id: string): boolean {
    if (!this.sql) return this.recordedRoundIds.has(id);
    const rows = this.sql
      .exec<{ c: number }>(`SELECT 1 AS c FROM observer_rounds WHERE id = ? LIMIT 1`, id)
      .toArray();
    return rows.length > 0;
  }

  private insertRound(r: ObserverRoundRecord): void {
    if (!this.sql) {
      if (this.recordedRoundIds.has(r.id)) return;
      this.recordedRoundIds.add(r.id);
      this.memRounds.unshift(r);
      if (this.memRounds.length > MAX_ROUNDS_RETAINED) {
        this.memRounds.length = MAX_ROUNDS_RETAINED;
      }
      return;
    }
    this.sql.exec(
      `INSERT OR IGNORE INTO observer_rounds (
        id, timestamp, mode, match_mode, difficulty, room_code,
        winning_team, level_gain, is_double_down, passed_a, participants_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      r.id,
      r.timestamp,
      r.mode,
      r.matchMode,
      r.difficulty,
      r.roomCode,
      r.winningTeam,
      r.levelGain,
      r.isDoubleDown ? 1 : 0,
      r.passedA ? 1 : 0,
      JSON.stringify(r.participants),
    );
    this.sql.exec(
      `DELETE FROM observer_rounds WHERE id NOT IN (
        SELECT id FROM observer_rounds ORDER BY timestamp DESC LIMIT ?
      )`,
      MAX_ROUNDS_RETAINED,
    );
  }

  recordVisit(
    device: DeviceTelemetry,
    network: NetworkMeta = emptyNetwork(),
    activity = '大厅空闲',
    now = Date.now(),
    countVisit = true,
  ): void {
    const existing = this.getPlayer(device.clientId);
    if (existing === null) {
      this.upsertPlayer(createFreshPlayer(device.clientId, device.playerName, network, activity, now, device));
      return;
    }
    this.upsertPlayer({
      ...existing,
      playerName: device.playerName || existing.playerName,
      pastNames: mergePastNames(existing.pastNames, existing.playerName, device.playerName),
      deviceTag: device.deviceTag || existing.deviceTag,
      os: device.os || existing.os,
      deviceModel: device.deviceModel || existing.deviceModel,
      webglRenderer: device.webglRenderer || existing.webglRenderer,
      browser: device.browser || existing.browser,
      screen: device.screen || existing.screen,
      viewport: device.viewport || existing.viewport,
      touchPoints: device.touchPoints || existing.touchPoints,
      language: device.language || existing.language,
      timezone: device.timezone || existing.timezone,
      userAgent: device.userAgent || existing.userAgent,
      ip: network.ip || existing.ip,
      country: network.country || existing.country,
      region: network.region || existing.region,
      city: network.city || existing.city,
      isp: network.isp || existing.isp,
      lastSeenAt: now,
      visitCount: existing.visitCount + (countVisit ? 1 : 0),
      onlineNow: true,
      currentActivity: activity || existing.currentActivity,
    });
  }

  recordHeartbeat(
    clientId: string,
    playerName: string,
    activity: string,
    network: NetworkMeta = emptyNetwork(),
    now = Date.now(),
  ): void {
    const existing = this.getPlayer(clientId);
    if (existing === null) {
      this.upsertPlayer(createFreshPlayer(clientId, playerName, network, activity, now));
      return;
    }
    this.upsertPlayer({
      ...existing,
      playerName: playerName || existing.playerName,
      pastNames: mergePastNames(existing.pastNames, existing.playerName, playerName),
      ip: network.ip || existing.ip,
      country: network.country || existing.country,
      region: network.region || existing.region,
      city: network.city || existing.city,
      isp: network.isp || existing.isp,
      lastSeenAt: now,
      onlineNow: true,
      currentActivity: activity || existing.currentActivity,
    });
  }

  setWsPresence(clientId: string, activity: string | null, now = Date.now()): void {
    if (activity === null) {
      this.activeWsClients.delete(clientId);
      const existing = this.getPlayer(clientId);
      if (existing !== null) {
        this.upsertPlayer({
          ...existing,
          lastSeenAt: now,
          onlineNow: false,
          currentActivity: '已离线',
        });
      }
      return;
    }
    this.activeWsClients.set(clientId, { activity, updatedAt: now });
  }

  recordRoundResult(
    evt: Extract<TelemetryClientEvent, { type: 'ROUND_RESULT' }>,
    network: NetworkMeta = emptyNetwork(),
    now = Date.now(),
  ): void {
    if (this.hasRoundId(evt.roundId)) return;

    const existing = this.getPlayer(evt.clientId);
    const base =
      existing ??
      createFreshPlayer(
        evt.clientId,
        evt.playerName,
        network,
        evt.mode === 'solo' ? '单人练习中' : '联机对局中',
        now,
      );

    const diffStat = { ...base.byDifficulty[evt.difficulty] };
    diffStat.rounds += 1;
    if (evt.won) {
      diffStat.wins += 1;
      diffStat.totalLevelGain += evt.levelGain;
    }
    if (evt.place === 1) diffStat.firstPlaces += 1;
    if (evt.isDoubleUp) diffStat.doubleUps += 1;
    if (evt.isDoubleDown) diffStat.doubleDowns += 1;
    if (evt.passedA) diffStat.passedA += 1;

    this.upsertPlayer({
      ...base,
      playerName: evt.playerName || base.playerName,
      pastNames: mergePastNames(base.pastNames, base.playerName, evt.playerName),
      ip: network.ip || base.ip,
      country: network.country || base.country,
      region: network.region || base.region,
      city: network.city || base.city,
      isp: network.isp || base.isp,
      lastSeenAt: now,
      onlineNow: true,
      totalRounds: base.totalRounds + 1,
      soloRounds: base.soloRounds + (evt.mode === 'solo' ? 1 : 0),
      lanRounds: base.lanRounds + (evt.mode === 'lan' ? 1 : 0),
      wins: base.wins + (evt.won ? 1 : 0),
      firstPlaces: base.firstPlaces + (evt.place === 1 ? 1 : 0),
      doubleUps: base.doubleUps + (evt.isDoubleUp ? 1 : 0),
      doubleDowns: base.doubleDowns + (evt.isDoubleDown ? 1 : 0),
      passedA: base.passedA + (evt.passedA ? 1 : 0),
      antiTributes: base.antiTributes + (evt.antiTribute ? 1 : 0),
      bombsPlayed: base.bombsPlayed + evt.bombsPlayed,
      totalLevelGain: base.totalLevelGain + (evt.won ? evt.levelGain : 0),
      totalPointsDelta: base.totalPointsDelta + evt.pointsDelta,
      preferredMode: evt.matchMode,
      preferredDifficulty: evt.difficulty,
      byDifficulty: {
        ...base.byDifficulty,
        [evt.difficulty]: diffStat,
      },
    });

    this.insertRound({
      id: evt.roundId,
      timestamp: now,
      mode: evt.mode,
      matchMode: evt.matchMode,
      difficulty: evt.difficulty,
      roomCode: evt.roomCode ?? null,
      winningTeam: evt.won ? 0 : 1,
      levelGain: evt.levelGain,
      isDoubleDown: evt.isDoubleUp || evt.isDoubleDown,
      passedA: evt.passedA,
      participants: [
        {
          clientId: evt.clientId,
          name: evt.playerName,
          isAi: false,
          won: evt.won,
          place: evt.place,
          pointsDelta: evt.pointsDelta,
        },
      ],
    });
  }

  /** 联机房单局结束：由 RoomManager 在服务端权威记入所有真人玩家的胜负与整桌流水 */
  recordLanRound(
    round: ObserverRoundRecord,
    perPlayer: Array<{
      clientId: string;
      playerName: string;
      won: boolean;
      place: 1 | 2 | 3 | 4;
      isDoubleUp: boolean;
      isDoubleDown: boolean;
      passedA: boolean;
      antiTribute: boolean;
      bombsPlayed: number;
      levelGain: number;
      pointsDelta: number;
    }>,
  ): void {
    if (this.hasRoundId(round.id)) return;
    const now = round.timestamp;

    for (const item of perPlayer) {
      const existing = this.getPlayer(item.clientId);
      const base =
        existing ??
        createFreshPlayer(
          item.clientId,
          item.playerName,
          emptyNetwork(),
          round.roomCode ? `房间 #${round.roomCode}` : '联机对局中',
          now,
        );

      const diffStat = { ...base.byDifficulty[round.difficulty] };
      diffStat.rounds += 1;
      if (item.won) {
        diffStat.wins += 1;
        diffStat.totalLevelGain += item.levelGain;
      }
      if (item.place === 1) diffStat.firstPlaces += 1;
      if (item.isDoubleUp) diffStat.doubleUps += 1;
      if (item.isDoubleDown) diffStat.doubleDowns += 1;
      if (item.passedA) diffStat.passedA += 1;

      this.upsertPlayer({
        ...base,
        playerName: item.playerName || base.playerName,
        pastNames: mergePastNames(base.pastNames, base.playerName, item.playerName),
        lastSeenAt: now,
        onlineNow: true,
        totalRounds: base.totalRounds + 1,
        lanRounds: base.lanRounds + 1,
        wins: base.wins + (item.won ? 1 : 0),
        firstPlaces: base.firstPlaces + (item.place === 1 ? 1 : 0),
        doubleUps: base.doubleUps + (item.isDoubleUp ? 1 : 0),
        doubleDowns: base.doubleDowns + (item.isDoubleDown ? 1 : 0),
        passedA: base.passedA + (item.passedA ? 1 : 0),
        antiTributes: base.antiTributes + (item.antiTribute ? 1 : 0),
        bombsPlayed: base.bombsPlayed + item.bombsPlayed,
        totalLevelGain: base.totalLevelGain + (item.won ? item.levelGain : 0),
        totalPointsDelta: base.totalPointsDelta + item.pointsDelta,
        preferredMode: round.matchMode,
        preferredDifficulty: round.difficulty,
        byDifficulty: {
          ...base.byDifficulty,
          [round.difficulty]: diffStat,
        },
      });
    }

    this.insertRound(round);
  }

  /* ---------------- Bug 与交互异常聚合采集 ---------------- */

  private rowToIssue(r: SqlIssueRow): ObserverIssueRecord {
    const kind = VALID_ISSUE_KINDS.has(r.kind as IssueKind) ? (r.kind as IssueKind) : 'js_error';
    const severity: IssueSeverity =
      r.severity === 'error' || r.severity === 'warn' || r.severity === 'info' ? r.severity : 'error';
    const status: IssueStatus = r.status === 'resolved' ? 'resolved' : 'open';
    return {
      id: r.id,
      fingerprint: r.fingerprint,
      kind,
      severity,
      message: r.message,
      stack: r.stack,
      context: parseJsonRecord(r.context_json),
      clientId: r.client_id,
      playerName: r.player_name,
      os: r.os,
      deviceModel: r.device_model,
      browser: r.browser,
      viewport: r.viewport,
      appVersion: r.app_version,
      ip: r.ip,
      geo: r.geo,
      firstSeenAt: r.first_seen_at,
      lastSeenAt: r.last_seen_at,
      occurrences: r.occurrences,
      affectedClientIds: parseJsonArray<string>(r.affected_client_ids_json),
      status,
    };
  }

  recordIssue(
    evt: Extract<TelemetryClientEvent, { type: 'ISSUE' }>,
    network: NetworkMeta = emptyNetwork(),
    now = Date.now(),
  ): ObserverIssueRecord {
    const fingerprint = buildIssueFingerprint(evt.kind, evt.message, evt.fingerprint);
    const id = hashFingerprint(fingerprint);
    const geo = formatGeo(network);
    const player = evt.clientId !== 'anonymous' ? this.getPlayer(evt.clientId) : null;
    const os = evt.os || player?.os || '';
    const deviceModel = evt.deviceModel || player?.deviceModel || '';
    const browser = evt.browser || player?.browser || '';
    const viewport = evt.viewport || player?.viewport || '';
    const playerName = evt.playerName || player?.playerName || '匿名玩家';

    let existing: ObserverIssueRecord | null = null;
    if (!this.sql) {
      existing = this.memIssues.get(fingerprint) ?? null;
    } else {
      const rows = this.sql
        .exec<SqlIssueRow>(`SELECT * FROM observer_issues WHERE fingerprint = ? LIMIT 1`, fingerprint)
        .toArray();
      if (rows.length > 0) existing = this.rowToIssue(rows[0]!);
    }

    const clientSet = new Set(existing?.affectedClientIds ?? []);
    if (evt.clientId) clientSet.add(evt.clientId);
    const affectedClientIds = [...clientSet].slice(-64);

    // 若之前已解决但线上再次复现，自动重新打开为 open
    const next: ObserverIssueRecord = {
      id: existing?.id ?? id,
      fingerprint,
      kind: evt.kind,
      severity: evt.severity,
      message: evt.message,
      stack: evt.stack || existing?.stack || '',
      context: { ...(existing?.context ?? {}), ...(evt.context ?? {}) },
      clientId: evt.clientId,
      playerName,
      os,
      deviceModel,
      browser,
      viewport,
      appVersion: evt.appVersion || existing?.appVersion || '',
      ip: network.ip || existing?.ip || '',
      geo: geo || existing?.geo || '',
      firstSeenAt: existing?.firstSeenAt ?? now,
      lastSeenAt: now,
      occurrences: (existing?.occurrences ?? 0) + 1,
      affectedClientIds,
      status: 'open',
    };

    if (!this.sql) {
      this.memIssues.set(fingerprint, next);
      if (this.memIssues.size > MAX_ISSUES_RETAINED) {
        const sorted = [...this.memIssues.values()].sort((a, b) => b.lastSeenAt - a.lastSeenAt);
        this.memIssues.clear();
        for (const item of sorted.slice(0, MAX_ISSUES_RETAINED)) {
          this.memIssues.set(item.fingerprint, item);
        }
      }
      return next;
    }

    this.sql.exec(
      `INSERT INTO observer_issues (
        id, fingerprint, kind, severity, message, stack, context_json,
        client_id, player_name, os, device_model, browser, viewport, app_version,
        ip, geo, first_seen_at, last_seen_at, occurrences, affected_client_ids_json, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(fingerprint) DO UPDATE SET
        severity = excluded.severity,
        message = excluded.message,
        stack = excluded.stack,
        context_json = excluded.context_json,
        client_id = excluded.client_id,
        player_name = excluded.player_name,
        os = excluded.os,
        device_model = excluded.device_model,
        browser = excluded.browser,
        viewport = excluded.viewport,
        app_version = excluded.app_version,
        ip = excluded.ip,
        geo = excluded.geo,
        last_seen_at = excluded.last_seen_at,
        occurrences = excluded.occurrences,
        affected_client_ids_json = excluded.affected_client_ids_json,
        status = 'open'`,
      next.id,
      next.fingerprint,
      next.kind,
      next.severity,
      next.message,
      next.stack,
      JSON.stringify(next.context),
      next.clientId,
      next.playerName,
      next.os,
      next.deviceModel,
      next.browser,
      next.viewport,
      next.appVersion,
      next.ip,
      next.geo,
      next.firstSeenAt,
      next.lastSeenAt,
      next.occurrences,
      JSON.stringify(next.affectedClientIds),
      next.status,
    );
    this.sql.exec(
      `DELETE FROM observer_issues WHERE id NOT IN (
        SELECT id FROM observer_issues ORDER BY last_seen_at DESC LIMIT ?
      )`,
      MAX_ISSUES_RETAINED,
    );
    return next;
  }

  updateIssueStatus(id: string, status: IssueStatus): boolean {
    if (!this.sql) {
      for (const item of this.memIssues.values()) {
        if (item.id === id) {
          item.status = status;
          return true;
        }
      }
      return false;
    }
    const found = this.sql
      .exec<{ id: string }>(`SELECT id FROM observer_issues WHERE id = ? LIMIT 1`, id)
      .toArray();
    if (found.length === 0) return false;
    this.sql.exec(`UPDATE observer_issues SET status = ? WHERE id = ?`, status, id);
    return true;
  }

  clearResolvedIssues(): number {
    if (!this.sql) {
      let removed = 0;
      for (const [fp, item] of this.memIssues.entries()) {
        if (item.status === 'resolved') {
          this.memIssues.delete(fp);
          removed += 1;
        }
      }
      return removed;
    }
    const rows = this.sql
      .exec<{ c: number }>(`SELECT COUNT(*) AS c FROM observer_issues WHERE status = 'resolved'`)
      .toArray();
    const removed = rows[0]?.c ?? 0;
    this.sql.exec(`DELETE FROM observer_issues WHERE status = 'resolved'`);
    return removed;
  }

  ingestClientEvent(
    evt: TelemetryClientEvent,
    network: NetworkMeta = emptyNetwork(),
    now = Date.now(),
  ): void {
    switch (evt.type) {
      case 'VISIT':
        this.recordVisit(evt.device, network, evt.activity ?? '大厅空闲', now, true);
        break;
      case 'HEARTBEAT':
        this.recordHeartbeat(evt.clientId, evt.playerName, evt.activity, network, now);
        break;
      case 'ROUND_RESULT':
        this.recordRoundResult(evt, network, now);
        break;
      case 'ISSUE':
        this.recordIssue(evt, network, now);
        break;
    }
  }

  buildDashboard(
    live: {
      activeRooms: RoomSummary[];
      liveRoomDetails: ObserverLiveRoom[];
    },
    now = Date.now(),
  ): ObserverDashboardData {
    let players: ObserverPlayerRecord[];
    let recentRounds: ObserverRoundRecord[];
    let issues: ObserverIssueRecord[];

    if (!this.sql) {
      players = [...this.memPlayers.values()].map((p) => {
        const wsLive = this.activeWsClients.get(p.clientId);
        const onlineNow = wsLive !== undefined || now - p.lastSeenAt <= HEARTBEAT_ONLINE_MS;
        return {
          ...p,
          onlineNow,
          currentActivity: wsLive?.activity ?? (onlineNow ? p.currentActivity : '已离线'),
        };
      });
      players.sort((a, b) => b.lastSeenAt - a.lastSeenAt);
      recentRounds = [...this.memRounds].slice(0, 100);
      issues = [...this.memIssues.values()].sort(
        (a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || b.lastSeenAt - a.lastSeenAt,
      );
    } else {
      const pRows = this.sql
        .exec<SqlPlayerRow>(`SELECT * FROM observer_players ORDER BY last_seen_at DESC`)
        .toArray();
      players = pRows.map((r) => this.rowToPlayer(r, now));

      const rRows = this.sql
        .exec<SqlRoundRow>(`SELECT * FROM observer_rounds ORDER BY timestamp DESC LIMIT 100`)
        .toArray();
      recentRounds = rRows.map((r) => ({
        id: r.id,
        timestamp: r.timestamp,
        mode: r.mode === 'lan' ? 'lan' : 'solo',
        matchMode: parseMatchMode(r.match_mode),
        difficulty: parseDifficulty(r.difficulty),
        roomCode: r.room_code,
        winningTeam: r.winning_team === 1 ? 1 : 0,
        levelGain: r.level_gain,
        isDoubleDown: r.is_double_down === 1,
        passedA: r.passed_a === 1,
        participants: parseJsonArray<ObserverRoundParticipant>(r.participants_json),
      }));

      const iRows = this.sql
        .exec<SqlIssueRow>(
          `SELECT * FROM observer_issues ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, last_seen_at DESC LIMIT 200`,
        )
        .toArray();
      issues = iRows.map((r) => this.rowToIssue(r));
    }

    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();

    let onlinePlayers = 0;
    let todayActivePlayers = 0;
    let totalVisits = 0;
    let soloRounds = 0;
    let lanPlayerRounds = 0;
    let totalPlayerRounds = 0;
    let totalWins = 0;
    let doubleUps = 0;
    let passedA = 0;

    for (const p of players) {
      if (p.onlineNow) onlinePlayers += 1;
      if (p.lastSeenAt >= todayMs) todayActivePlayers += 1;
      totalVisits += p.visitCount;
      soloRounds += p.soloRounds;
      lanPlayerRounds += p.lanRounds;
      totalPlayerRounds += p.totalRounds;
      totalWins += p.wins;
      doubleUps += p.doubleUps;
      passedA += p.passedA;
    }

    const uniqueLanRounds = recentRounds.filter((r) => r.mode === 'lan').length;
    const displayLanRounds =
      uniqueLanRounds > 0 ? Math.max(uniqueLanRounds, Math.ceil(lanPlayerRounds / 4)) : lanPlayerRounds;

    let openIssues = 0;
    let totalIssueEvents = 0;
    for (const iss of issues) {
      if (iss.status === 'open') openIssues += 1;
      totalIssueEvents += iss.occurrences;
    }

    return {
      generatedAt: now,
      storageBackend: this.sql ? 'durable-object-sqlite' : 'memory',
      summary: {
        totalPlayers: players.length,
        onlinePlayers,
        todayActivePlayers,
        totalVisits,
        totalRounds: soloRounds + displayLanRounds,
        soloRounds,
        lanRounds: displayLanRounds,
        totalWins,
        overallWinRate: totalPlayerRounds > 0 ? (totalWins / totalPlayerRounds) * 100 : 0,
        doubleUps,
        passedA,
        activeRooms: live.activeRooms.length,
        openIssues,
        totalIssueEvents,
      },
      difficultyStats: buildDifficultyStats(players),
      activeRooms: live.activeRooms,
      liveRoomDetails: live.liveRoomDetails,
      players,
      regionNetworkGroups: buildRegionNetworkGroups(players),
      recentRounds,
      issues,
      aiParams: sanitizeAiParamsMap(this.aiParams),
      aiParamsUpdatedAt: this.aiParamsUpdatedAt,
    };
  }
}

/** 按四档 AI 难度汇总全站真实玩家的胜率、头游、双上与均升级数 */
export function buildDifficultyStats(players: readonly ObserverPlayerRecord[]): ObserverDifficultyStat[] {
  const acc = createEmptyByDifficulty();
  for (const p of players) {
    for (const d of DIFF_ORDER) {
      const src = p.byDifficulty[d];
      const dst = acc[d];
      dst.rounds += src.rounds;
      dst.wins += src.wins;
      dst.firstPlaces += src.firstPlaces;
      dst.doubleUps += src.doubleUps;
      dst.doubleDowns += src.doubleDowns;
      dst.passedA += src.passedA;
      dst.totalLevelGain += src.totalLevelGain;
    }
  }
  return DIFF_ORDER.map((d) => {
    const b = acc[d];
    return {
      difficulty: d,
      rounds: b.rounds,
      wins: b.wins,
      winRate: b.rounds > 0 ? (b.wins / b.rounds) * 100 : 0,
      firstPlaces: b.firstPlaces,
      doubleUps: b.doubleUps,
      doubleDowns: b.doubleDowns,
      passedA: b.passedA,
      avgLevelGain: b.wins > 0 ? b.totalLevelGain / b.wins : 0,
    };
  });
}

/** 按地域（国家/省市）与网络（运营商/IP）合并玩家设备，便于统计同一网络或同地区玩家真实表现 */
export function buildRegionNetworkGroups(
  players: readonly ObserverPlayerRecord[],
): ObserverRegionNetworkGroup[] {
  const map = new Map<string, ObserverRegionNetworkGroup>();
  const sorted = [...players].sort((a, b) => b.lastSeenAt - a.lastSeenAt);

  for (const p of sorted) {
    const country = p.country.trim();
    const region = p.region.trim();
    const city = p.city.trim();
    const isp = p.isp.trim();
    const ip = p.ip.trim();
    const groupKey = [country || '-', region || '-', city || '-', isp || '-', ip || '-'].join('|');
    const geoParts = [country, region, city].filter((x) => x.length > 0);
    const geoLabel = geoParts.length > 0 ? geoParts.join(' · ') : '未知地区';
    const netParts = [isp, ip].filter((x) => x.length > 0);
    const networkLabel = netParts.length > 0 ? netParts.join(' · ') : '未知网络';
    const deviceLabel = p.deviceModel ? `${p.os} · ${p.deviceModel}` : p.os || '未知设备';

    const cur = map.get(groupKey);
    if (!cur) {
      map.set(groupKey, {
        groupKey,
        country,
        region,
        city,
        isp,
        ip,
        geoLabel,
        networkLabel,
        playerCount: 1,
        onlineCount: p.onlineNow ? 1 : 0,
        visitCount: p.visitCount,
        totalRounds: p.totalRounds,
        soloRounds: p.soloRounds,
        lanRounds: p.lanRounds,
        wins: p.wins,
        firstPlaces: p.firstPlaces,
        doubleUps: p.doubleUps,
        doubleDowns: p.doubleDowns,
        passedA: p.passedA,
        bombsPlayed: p.bombsPlayed,
        totalPointsDelta: p.totalPointsDelta,
        firstSeenAt: p.firstSeenAt,
        lastSeenAt: p.lastSeenAt,
        playerNames: p.playerName ? [p.playerName] : [],
        deviceLabels: [deviceLabel],
        clientIds: [p.clientId],
      });
      continue;
    }

    cur.playerCount += 1;
    if (p.onlineNow) cur.onlineCount += 1;
    cur.visitCount += p.visitCount;
    cur.totalRounds += p.totalRounds;
    cur.soloRounds += p.soloRounds;
    cur.lanRounds += p.lanRounds;
    cur.wins += p.wins;
    cur.firstPlaces += p.firstPlaces;
    cur.doubleUps += p.doubleUps;
    cur.doubleDowns += p.doubleDowns;
    cur.passedA += p.passedA;
    cur.bombsPlayed += p.bombsPlayed;
    cur.totalPointsDelta += p.totalPointsDelta;
    cur.firstSeenAt = Math.min(cur.firstSeenAt, p.firstSeenAt);
    cur.lastSeenAt = Math.max(cur.lastSeenAt, p.lastSeenAt);
    if (p.playerName && !cur.playerNames.includes(p.playerName)) {
      cur.playerNames.push(p.playerName);
    }
    if (!cur.deviceLabels.includes(deviceLabel)) {
      cur.deviceLabels.push(deviceLabel);
    }
    cur.clientIds.push(p.clientId);
  }

  return [...map.values()].sort((a, b) => {
    if ((a.onlineCount > 0) !== (b.onlineCount > 0)) return a.onlineCount > 0 ? -1 : 1;
    return b.lastSeenAt - a.lastSeenAt;
  });
}
