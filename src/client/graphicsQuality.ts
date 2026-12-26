/**
 * 性能档位管理（借鉴开心麻将分级降载策略）：
 * - high：现代桌面端默认，全套毛玻璃、细腻投影与炸弹粒子特效
 * - balanced：老设备 / 窄屏，精简毛玻璃与粒子数，保持 60fps
 * - low：手机 / iPad 低功耗模式，关闭 backdrop-filter 与重投影，极速零发热
 */

export type GraphicsQualitySetting = 'auto' | 'high' | 'balanced' | 'low';
export type ResolvedGraphicsQuality = 'high' | 'balanced' | 'low';

export interface GraphicsProfile {
  tier: ResolvedGraphicsQuality;
  disableCssBlur: boolean;
  vfxParticles: number;
  reduceMotion: boolean;
}

export const GRAPHICS_PROFILES: Readonly<Record<ResolvedGraphicsQuality, GraphicsProfile>> = {
  high: { tier: 'high', disableCssBlur: false, vfxParticles: 48, reduceMotion: false },
  balanced: { tier: 'balanced', disableCssBlur: true, vfxParticles: 24, reduceMotion: false },
  low: { tier: 'low', disableCssBlur: true, vfxParticles: 12, reduceMotion: true },
};

export function isAppleTouchDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}

export function detectAutoGraphicsQuality(): ResolvedGraphicsQuality {
  if (typeof navigator === 'undefined') return 'high';
  if (navigator.webdriver === true) return 'high';
  if (isAppleTouchDevice()) return 'low';
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  ) {
    return 'low';
  }
  const ua = navigator.userAgent || '';
  if (/Macintosh/i.test(ua) && /Safari\//i.test(ua) && !/Chrome|Edg|Firefox/i.test(ua)) {
    const m = /Version\/(\d+)/i.exec(ua);
    if (m && Number(m[1]) <= 16) return 'balanced';
  }
  return 'high';
}

export function resolveGraphicsQuality(
  setting: GraphicsQualitySetting,
  auto: ResolvedGraphicsQuality,
): ResolvedGraphicsQuality {
  return setting === 'auto' ? auto : setting;
}
