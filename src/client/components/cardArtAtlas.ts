/**
 * 扑克牌中央图案 60 格拼版合图（10×6）索引约定（母版烘焙脚本与 PlayingCard 共用唯一真源）。
 * - 0..51：常规牌（suit * 13 + (rank - 2)，覆盖 2..10、J/Q/K、A）
 * - 52：小王（单色素银飞凤 + JOCKER）
 * - 53：大王（彩绘黑金盘龙 + JOCKER）
 * - 54..57：小屏/出牌紧凑单花色（黑桃 / 红桃 / 梅花 / 方块）
 * - 58..59：小王 / 大王微型星标
 */

import type { Rank, Suit } from '../../engine/types.ts';

export const CARD_ATLAS_COLS = 10;
export const CARD_ATLAS_ROWS = 6;

export interface AtlasCell {
  readonly index: number;
  readonly col: number;
  readonly row: number;
}

function cellOf(index: number): AtlasCell {
  return {
    index,
    col: index % CARD_ATLAS_COLS,
    row: Math.floor(index / CARD_ATLAS_COLS),
  };
}

/** 完整牌面图案格位（桌面大牌、J/Q/K、A 与大小王） */
export function fullCardArtCell(rank: Rank, suit: Suit): AtlasCell {
  if (rank === 15) return cellOf(52);
  if (rank === 16) return cellOf(53);
  return cellOf(suit * 13 + (rank - 2));
}

/** 紧凑单花格位（小屏或中/小出牌区下 2..10 中央单花色） */
export function compactSuitArtCell(suit: Suit): AtlasCell {
  return cellOf(54 + suit);
}

/** 是否启用实时矢量母版预览模式（URL 带 ?vector=1 时切换回原实时 SVG，便于美术调优后一键重烘） */
export function isVectorArtMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('vector') === '1';
  } catch {
    return false;
  }
}
