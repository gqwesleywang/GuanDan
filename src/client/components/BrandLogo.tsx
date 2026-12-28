import { memo } from 'react';
import { BAKED_BRAND_LOGO_URL, BAKED_LOBBY_CREST_URL } from '../assets/bakedAssets.ts';
import craneEmblemUrl from '../assets/crane-emblem.webp';
import { isVectorArtMode } from './cardArtAtlas.ts';
import { BRAND_GLYPHS } from './logoGlyphs.ts';
import type { BrandChar } from './logoGlyphs.ts';

/**
 * 「满级掼蛋」主视觉徽章与局内纯字形横标（方案 C · 潮字社妙秀才金榜）：
 * - LobbyCrestLogo：大厅圆形双鹤海浪主徽章，纯粹黑金无红点，「满级」「掼蛋」紧凑错落，描金流云贯通双鹤
 * - BrandLogo：局内顶栏纯字形横标（无圆形底图），紧凑书法字距，流云金线干净置于字底下方零重叠
 */

function Glyph({
  ch,
  x,
  y,
  scale,
  rotate,
  fill,
  stroke = '#090807',
  strokeWidth = 30,
}: {
  ch: BrandChar;
  x: number;
  y: number;
  scale: number;
  rotate: number;
  fill: string;
  stroke?: string;
  strokeWidth?: number;
}) {
  return (
    <path
      d={BRAND_GLYPHS[ch].d}
      transform={`translate(${x} ${y}) rotate(${rotate}) scale(${scale})`}
      fill={fill}
      stroke={stroke}
      strokeWidth={strokeWidth}
      paintOrder="stroke fill"
      strokeLinejoin="round"
    />
  );
}

/** 大厅主卡片 3× 圆形双鹤海浪主徽章（默认使用 24K 錾金浮雕烘焙版，?vector=1 可切回矢量母版） */
export const LobbyCrestLogo = memo(function LobbyCrestLogo({
  className = 'lobby-crest-svg',
}: {
  className?: string;
}) {
  if (!isVectorArtMode()) {
    return (
      <img
        className={`${className} is-baked`}
        src={BAKED_LOBBY_CREST_URL}
        alt="满级掼蛋"
        width={640}
        height={640}
        decoding="async"
        draggable={false}
      />
    );
  }
  return (
    <svg className={className} viewBox="0 0 480 480" fill="none" role="img" aria-label="满级掼蛋">
      <title>满级掼蛋</title>
      <defs>
        <linearGradient id="mj-hero-gold" x1="12%" y1="0%" x2="88%" y2="100%">
          <stop offset="0%" stopColor="#fff9df" />
          <stop offset="44%" stopColor="#f3d485" />
          <stop offset="82%" stopColor="#ce983c" />
          <stop offset="100%" stopColor="#ab7622" />
        </linearGradient>
        <linearGradient id="mj-hero-hi" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fffbe8" />
          <stop offset="52%" stopColor="#f8df9c" />
          <stop offset="100%" stopColor="#d9a64c" />
        </linearGradient>
        <radialGradient id="mj-hero-halo" cx="48%" cy="48%" r="52%">
          <stop offset="0%" stopColor="#f4cf7a" stopOpacity="0.1" />
          <stop offset="65%" stopColor="#c58f35" stopOpacity="0.03" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
        <filter id="mj-hero-depth" x="-14%" y="-14%" width="128%" height="128%">
          <feDropShadow dx="0" dy="3.5" stdDeviation="3.5" floodColor="#000000" floodOpacity="0.72" />
        </filter>
      </defs>

      <image
        href={craneEmblemUrl}
        x="0"
        y="0"
        width="480"
        height="480"
        preserveAspectRatio="xMidYMid meet"
      />

      <circle cx="226" cy="240" r="98" fill="url(#mj-hero-halo)" />

      <g filter="url(#mj-hero-depth)">
        {/* 上排「满级」精炼轻扬、居中字距，顺势落入右上黑空，精准避开左上仙鹤头喙 */}
        <Glyph ch="满" x={227} y={183} scale={0.096} rotate={-3.5} fill="url(#mj-hero-hi)" strokeWidth={34} />
        <Glyph ch="级" x={317} y={179} scale={0.094} rotate={2} fill="url(#mj-hero-hi)" strokeWidth={34} />

        {/* 描金流云丝带穿行于两行专属留白通道，衔接上下并收锋于右下鹤喙前方 */}
        <path
          d="M122 240 C115 232 125 224 137 229 C143 232 140 240 133 238 C168 236 218 230 276 232"
          stroke="url(#mj-hero-hi)"
          strokeWidth="3.1"
          strokeLinecap="round"
          opacity="0.92"
        />
        <path
          d="M150 242 C188 237 226 235 262 237"
          stroke="url(#mj-hero-gold)"
          strokeWidth="1.3"
          strokeLinecap="round"
          opacity="0.64"
        />

        {/* 下排「掼蛋」雄浑坐镇左下海空、居中字距，精确避让右下仙鹤头喙与羽翼 */}
        <Glyph ch="掼" x={148} y={297} scale={0.121} rotate={-2} fill="url(#mj-hero-gold)" strokeWidth={36} />
        <Glyph ch="蛋" x={241} y={303} scale={0.117} rotate={1.6} fill="url(#mj-hero-gold)" strokeWidth={36} />
      </g>
    </svg>
  );
});

const BAR_GLYPHS: readonly { ch: BrandChar; x: number; y: number; s: number; r: number; hi?: boolean }[] = [
  { ch: '满', x: 16, y: 15, s: 0.025, r: -3, hi: true },
  { ch: '级', x: 40, y: 14.8, s: 0.0245, r: 2, hi: true },
  { ch: '掼', x: 65, y: 15.4, s: 0.0265, r: -1.5 },
  { ch: '蛋', x: 90, y: 15.8, s: 0.0255, r: 1.5 },
];

/** 牌桌左上角纯字形横标（默认使用 4× 超采样 24K 錾金烘焙版，?vector=1 可切回矢量母版） */
export const BrandLogo = memo(function BrandLogo({
  className = 'brand-logo-svg',
}: {
  className?: string;
}) {
  if (!isVectorArtMode()) {
    return (
      <img
        className={`${className} is-baked`}
        src={BAKED_BRAND_LOGO_URL}
        alt="满级掼蛋"
        width={432}
        height={160}
        decoding="async"
        draggable={false}
      />
    );
  }
  return (
    <svg className={className} viewBox="0 0 108 40" fill="none" role="img" aria-label="满级掼蛋">
      <title>满级掼蛋</title>
      <defs>
        <linearGradient id="mj-bar-gold" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fff9e2" />
          <stop offset="48%" stopColor="#f3d485" />
          <stop offset="100%" stopColor="#c59038" />
        </linearGradient>
        <linearGradient id="mj-bar-hi" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fffbe8" />
          <stop offset="56%" stopColor="#f8df9c" />
          <stop offset="100%" stopColor="#d9a64c" />
        </linearGradient>
        <filter id="mj-bar-depth" x="-10%" y="-14%" width="120%" height="128%">
          <feDropShadow dx="0" dy="1.4" stdDeviation="1.3" floodColor="#000000" floodOpacity="0.72" />
        </filter>
      </defs>

      <g filter="url(#mj-bar-depth)">
        {BAR_GLYPHS.map((item) => (
          <Glyph
            key={item.ch}
            ch={item.ch}
            x={item.x}
            y={item.y}
            scale={item.s}
            rotate={item.r}
            fill={item.hi ? 'url(#mj-bar-hi)' : 'url(#mj-bar-gold)'}
            stroke="#0b0a09"
            strokeWidth={32}
          />
        ))}

        {/* 流云金线 cleanly placed at y=33.8..36.8 (6px+ below all character strokes y<=27.3) */}
        <path
          d="M7 35.2 C4.6 33.1 7.6 31.1 10.6 32.6 C12.2 33.4 11.2 35.2 9.5 34.6 C30 33.6 64 32.6 101 34.4"
          stroke="url(#mj-bar-hi)"
          strokeWidth="1.55"
          strokeLinecap="round"
          opacity="0.9"
        />
        <path
          d="M20 36.8 C48 35.4 74 35.6 95 36.4"
          stroke="url(#mj-bar-gold)"
          strokeWidth="0.72"
          strokeLinecap="round"
          opacity="0.58"
        />
      </g>
    </svg>
  );
});
