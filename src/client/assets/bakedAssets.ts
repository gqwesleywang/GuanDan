/**
 * 静态烘焙像素化素材索引（由 `npm run bake:assets` 从矢量母版自动生成）。
 * Vite 按独立静态资源分包，四档牌桌仅按当前所选难度按需加载对应单张底图。
 */

import type { AiDifficulty } from '../../engine/types.ts';
import brandLogoUrl from './baked/brand-logo.webp';
import feltEasyUrl from './baked/felt-easy.webp';
import feltHardUrl from './baked/felt-hard.webp';
import feltMasterUrl from './baked/felt-master.webp';
import feltNormalUrl from './baked/felt-normal.webp';
import lobbyCrestUrl from './baked/lobby-crest.webp';

export const BAKED_FELT_URL: Readonly<Record<AiDifficulty, string>> = {
  easy: feltEasyUrl,
  normal: feltNormalUrl,
  hard: feltHardUrl,
  master: feltMasterUrl,
};

export const BAKED_LOBBY_CREST_URL = lobbyCrestUrl;
export const BAKED_BRAND_LOGO_URL = brandLogoUrl;
