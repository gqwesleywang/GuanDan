/**
 * 规则配置常量、牌点/牌型/难度名称表（零 DOM 依赖）。
 */

import type { AiDifficulty, Combo, ComboType, GameConfig, MatchMode, Rank, Suit } from './types.ts';

export const APP_BRAND_NAME = '满级掼蛋';
export const APP_VERSION = 'v0.5.2';

export const AI_DIFFICULTIES: readonly AiDifficulty[] = ['easy', 'normal', 'hard', 'master'];

export const AI_DIFFICULTY_LABEL: Readonly<Record<AiDifficulty, string>> = {
  easy: '简单',
  normal: '普通',
  hard: '困难',
  master: '大师',
};

export const MATCH_MODE_LABEL: Readonly<Record<MatchMode, string>> = {
  classicA: '经典过A',
  fastFour: '四副快赛',
};

export function configForMode(mode: MatchMode = 'classicA'): GameConfig {
  return {
    mode,
    startLevel: 2,
    tributeEnabled: true,
    maxAFailBeforeReset: 3,
    maxRounds: mode === 'fastFour' ? 4 : 0,
  };
}

export const SUIT_SYMBOL: Readonly<Record<Suit, string>> = {
  0: '♠',
  1: '♥',
  2: '♣',
  3: '♦',
  4: '',
};

export const RANK_LABEL: Readonly<Record<Rank, string>> = {
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'J',
  12: 'Q',
  13: 'K',
  14: 'A',
  15: '小王',
  16: '大王',
};

export const RANK_VOICE: Readonly<Record<Rank, string>> = {
  2: '二',
  3: '三',
  4: '四',
  5: '五',
  6: '六',
  7: '七',
  8: '八',
  9: '九',
  10: '十',
  11: '勾',
  12: '圈',
  13: '凯',
  14: '尖',
  15: '小王',
  16: '大王',
};

export const COMBO_LABEL: Readonly<Record<ComboType, string>> = {
  single: '单张',
  pair: '对子',
  triple: '三同张',
  fullHouse: '三带二',
  straight: '顺子',
  tube: '三连对',
  plate: '钢板',
  bomb: '炸弹',
  straightFlush: '同花顺',
  kingBomb: '天王炸',
};

export function formatComboBadge(combo: Combo): string {
  if (combo.type === 'bomb') return `${combo.length}炸`;
  return COMBO_LABEL[combo.type];
}

export const PLACE_LABEL: Readonly<Record<1 | 2 | 3 | 4, string>> = {
  1: '头游',
  2: '二游',
  3: '三游',
  4: '下游',
};
