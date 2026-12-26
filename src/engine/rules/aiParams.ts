/**
 * 四档 AI 难度可调策略参数表（零 DOM 依赖，支持开发工坊实时调参、导入导出与镜像推演）。
 */

import type { AiDifficulty } from '../types.ts';

export interface AiStrategyParams {
  /** 是否用逢人配凑 4+ 炸弹 */
  useWildForBombs: boolean;
  /** 是否用逢人配凑同花顺与升高级炸弹 */
  useWildForSF: boolean;
  /** 是否用逢人配补 4+1 长顺子 */
  useWildForFill: boolean;
  /** 是否启用公开记牌与动态绝张大牌（Boss Card）识别 */
  useCardCounting: boolean;
  /** 对搭档大牌让牌的单张牌力阈值（11=J, 12=Q, 13=K, 14=A, 15=级牌） */
  partnerRespectSingle: number;
  /** 对搭档牌数保护阈值（搭档余牌 <= 此值时坚决不压） */
  partnerProtectRem: number;
  /** 对手报牌警戒张数（任一对手余牌 <= 此值进入高压防守） */
  oppDangerRem: number;
  /** 跟牌过牌代价阈值（越大越积极压牌，越小越倾向过牌保型） */
  passThreshold: number;
  /** 炸弹使用克制手数（自身余手 <= 此值允许果断开炸） */
  bombFinishTurns: number;
  /** 动态绝张大牌保留惩罚权重（中局领出时） */
  bossRetentionWeight: number;
  /** 残局绝张大牌冲刺奖励权重（<= 3 手时） */
  bossSprintBonus: number;
  /** 跟牌候选评估深度（1~12） */
  followSearchWidth: number;
}

export const DEFAULT_AI_PARAMS: Readonly<Record<AiDifficulty, AiStrategyParams>> = {
  easy: {
    useWildForBombs: false,
    useWildForSF: false,
    useWildForFill: false,
    useCardCounting: false,
    partnerRespectSingle: 15,
    partnerProtectRem: 2,
    oppDangerRem: 3,
    passThreshold: 120,
    bombFinishTurns: 6,
    bossRetentionWeight: 0,
    bossSprintBonus: 0,
    followSearchWidth: 1,
  },
  normal: {
    useWildForBombs: true,
    useWildForSF: false,
    useWildForFill: false,
    useCardCounting: false,
    partnerRespectSingle: 13,
    partnerProtectRem: 5,
    oppDangerRem: 4,
    passThreshold: 105,
    bombFinishTurns: 4,
    bossRetentionWeight: 0,
    bossSprintBonus: 0,
    followSearchWidth: 1,
  },
  hard: {
    useWildForBombs: true,
    useWildForSF: false,
    useWildForFill: false,
    useCardCounting: false,
    partnerRespectSingle: 13,
    partnerProtectRem: 5,
    oppDangerRem: 4,
    passThreshold: 92,
    bombFinishTurns: 3,
    bossRetentionWeight: 0,
    bossSprintBonus: 0,
    followSearchWidth: 2,
  },
  master: {
    useWildForBombs: true,
    useWildForSF: true,
    useWildForFill: true,
    useCardCounting: true,
    partnerRespectSingle: 13,
    partnerProtectRem: 6,
    oppDangerRem: 5,
    passThreshold: 82,
    bombFinishTurns: 3,
    bossRetentionWeight: 22,
    bossSprintBonus: 36,
    followSearchWidth: 12,
  },
};

const AI_DIFF_LIST: readonly AiDifficulty[] = ['easy', 'normal', 'hard', 'master'];

const NUM_PARAM_BOUNDS: Readonly<Record<string, readonly [number, number]>> = {
  partnerRespectSingle: [10, 16],
  partnerProtectRem: [1, 8],
  oppDangerRem: [2, 7],
  passThreshold: [20, 150],
  bombFinishTurns: [1, 7],
  bossRetentionWeight: [0, 40],
  bossSprintBonus: [0, 60],
  followSearchWidth: [1, 12],
};

const BOOL_PARAM_KEYS = [
  'useWildForBombs',
  'useWildForSF',
  'useWildForFill',
  'useCardCounting',
] as const;

export function sanitizeAiParamsPatch(raw: unknown): Partial<AiStrategyParams> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  const out: Partial<AiStrategyParams> = {};

  for (const key of BOOL_PARAM_KEYS) {
    if (typeof src[key] === 'boolean') {
      out[key] = src[key];
    }
  }

  for (const [key, bounds] of Object.entries(NUM_PARAM_BOUNDS)) {
    const v = src[key];
    if (typeof v === 'number' && Number.isFinite(v)) {
      const clamped = Math.round(Math.min(bounds[1], Math.max(bounds[0], v)));
      (out as Record<string, number>)[key] = clamped;
    }
  }

  return Object.keys(out).length > 0 ? out : null;
}

export function sanitizeAiParamsMap(raw: unknown): Record<AiDifficulty, AiStrategyParams> {
  const result: Record<AiDifficulty, AiStrategyParams> = {
    easy: { ...DEFAULT_AI_PARAMS.easy },
    normal: { ...DEFAULT_AI_PARAMS.normal },
    hard: { ...DEFAULT_AI_PARAMS.hard },
    master: { ...DEFAULT_AI_PARAMS.master },
  };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return result;
  const obj = raw as Record<string, unknown>;
  for (const diff of AI_DIFF_LIST) {
    const patch = sanitizeAiParamsPatch(obj[diff]);
    if (patch) result[diff] = { ...result[diff], ...patch };
  }
  return result;
}

export function isDiffParamsModified(diff: AiDifficulty, params: AiStrategyParams): boolean {
  const def = DEFAULT_AI_PARAMS[diff];
  for (const k of Object.keys(def) as (keyof AiStrategyParams)[]) {
    if (params[k] !== def[k]) return true;
  }
  return false;
}

export const LS_AI_PARAMS_KEY = 'happy-guandan:ai-params:v3';

const activeParams: Record<AiDifficulty, AiStrategyParams> = {
  easy: { ...DEFAULT_AI_PARAMS.easy },
  normal: { ...DEFAULT_AI_PARAMS.normal },
  hard: { ...DEFAULT_AI_PARAMS.hard },
  master: { ...DEFAULT_AI_PARAMS.master },
};

export function hydrateAiParamsFromStorage(): Record<AiDifficulty, AiStrategyParams> {
  try {
    if (typeof localStorage === 'undefined') return getAllAiParams();
    const raw = localStorage.getItem(LS_AI_PARAMS_KEY);
    if (!raw) return getAllAiParams();
    const sanitized = sanitizeAiParamsMap(JSON.parse(raw));
    for (const diff of AI_DIFF_LIST) {
      activeParams[diff] = sanitized[diff];
    }
  } catch {
    /* ignore */
  }
  return getAllAiParams();
}

hydrateAiParamsFromStorage();

function persistToStorage(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LS_AI_PARAMS_KEY, JSON.stringify(activeParams));
    }
  } catch {
    /* ignore */
  }
}

export function getAiParams(diff: AiDifficulty): AiStrategyParams {
  return activeParams[diff];
}

export function getAllAiParams(): Record<AiDifficulty, AiStrategyParams> {
  return {
    easy: { ...activeParams.easy },
    normal: { ...activeParams.normal },
    hard: { ...activeParams.hard },
    master: { ...activeParams.master },
  };
}

export function setAiParams(diff: AiDifficulty, patch: Partial<AiStrategyParams>): AiStrategyParams {
  const clean = sanitizeAiParamsPatch(patch);
  if (clean) {
    activeParams[diff] = { ...activeParams[diff], ...clean };
    persistToStorage();
  }
  return { ...activeParams[diff] };
}

export function setAllAiParams(
  next: Partial<Record<AiDifficulty, Partial<AiStrategyParams>>>,
  persist = true,
): Record<AiDifficulty, AiStrategyParams> {
  const merged = sanitizeAiParamsMap(next);
  for (const diff of AI_DIFF_LIST) {
    activeParams[diff] = merged[diff];
  }
  if (persist) persistToStorage();
  return getAllAiParams();
}

export function resetAiParams(diff?: AiDifficulty): Record<AiDifficulty, AiStrategyParams> {
  if (diff) {
    activeParams[diff] = { ...DEFAULT_AI_PARAMS[diff] };
  } else {
    activeParams.easy = { ...DEFAULT_AI_PARAMS.easy };
    activeParams.normal = { ...DEFAULT_AI_PARAMS.normal };
    activeParams.hard = { ...DEFAULT_AI_PARAMS.hard };
    activeParams.master = { ...DEFAULT_AI_PARAMS.master };
  }
  persistToStorage();
  return getAllAiParams();
}
