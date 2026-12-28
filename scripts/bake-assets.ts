/**
 * 满级掼蛋 · 静态像素化资源一键烘焙脚本（npm run bake:assets）
 *
 * 设计原则「母版保留 + 自动出图」：
 * - 直接从 src/client/components/ 导入真实 React/SVG 母版组件（TableArt / PlayingCard / logoGlyphs）
 *   与原始双鹤底图，零重复维护；以后任何美术微调只需改原母版后重跑本脚本即可同步更新全部 WebP。
 * - 使用本机无头 Chrome 渲染高质量矢量与像素级织物/鎏金材质，再用 cwebp 压出极简体积：
 *   1) 四档一体化织物丝绒牌桌（felt-{easy,normal,hard,master}.webp，100% 不透明，
 *      将细斜纹羊毛绒布、柔和纺织边缘的提花金丝团花/海棠角纹、吊灯漫射光与护栏内阴影全部融为一体，零运行时半透明叠层）
 *   2) 升级版主徽章与顶栏 Logo（lobby-crest.webp / brand-logo.webp，
 *      精修双鹤徽章外圈锯齿并增配古法鎏金双丝镶边，书法字升级为 24K 錾金浮雕高光质感，零运行时 SVG 滤镜）
 *   3) 扑克牌中央图案 60 格拼版合图（cards-art-atlas.webp）与牌背纹理（card-back.webp），
 *      彻底消除局内上千条实时矢量路径与 clipPath，保留响应式高清角标。
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BRAND_GLYPHS } from '../src/client/components/logoGlyphs.ts';
import { CardArtwork, SuitGlyph } from '../src/client/components/PlayingCard.tsx';
import { TableCenterMotif, TableCornerHaitang } from '../src/client/components/TableArt.tsx';
import { isRedSuit } from '../src/engine/cards.ts';
import type { AiDifficulty, Rank, Suit } from '../src/engine/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(PROJECT_ROOT, 'src', 'client', 'assets', 'baked');
const CRANE_SRC = path.join(PROJECT_ROOT, 'src', 'client', 'assets', 'crane-emblem.webp');

const DIFFICULTIES: readonly AiDifficulty[] = ['easy', 'normal', 'hard', 'master'];

/** 寻找本机可用的 Chrome / Chromium / Edge 无头浏览器 */
function findChromeBinary(): string {
  const envBin = process.env.CHROME_BIN;
  if (envBin && fs.existsSync(envBin)) return envBin;

  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }

  // 回退查找 Playwright 缓存的 headless shell
  const pwDir = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright');
  if (fs.existsSync(pwDir)) {
    for (const entry of fs.readdirSync(pwDir)) {
      if (entry.startsWith('chromium_headless_shell-')) {
        const sub = path.join(pwDir, entry);
        for (const arch of ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64']) {
          const bin = path.join(sub, arch, 'chrome-headless-shell');
          if (fs.existsSync(bin)) return bin;
        }
      }
    }
  }
  throw new Error('未找到本机 Chrome/Chromium，请安装 Google Chrome 或设置 CHROME_BIN 环境变量');
}

function findCwebpBinary(): string | null {
  for (const c of ['/opt/homebrew/bin/cwebp', '/usr/local/bin/cwebp', '/usr/bin/cwebp']) {
    if (fs.existsSync(c)) return c;
  }
  try {
    const found = execFileSync('which', ['cwebp'], { encoding: 'utf8' }).trim();
    return found || null;
  } catch {
    return null;
  }
}

function svgToDataUri(svg: string): string {
  const withXmlns = svg.includes('xmlns=')
    ? svg
    : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return `data:image/svg+xml;base64,${Buffer.from(withXmlns, 'utf8').toString('base64')}`;
}

/** 从母版抽取 60 格扑克中央图案 SVG（0..51 常规牌，52..53 大小王，54..57 紧凑单花，58..59 迷你王星） */
function buildCardArtSvgs(): string[] {
  const svgs: string[] = [];

  // 0..51: suit * 13 + (rank - 2)
  for (let s = 0; s < 4; s++) {
    const suit = s as Suit;
    const color = isRedSuit(suit) ? '#c6241a' : '#18212b';
    for (let r = 2; r <= 14; r++) {
      const rank = r as Rank;
      const cardId = s * 13 + (r - 2);
      const markup = renderToStaticMarkup(
        createElement(
          'svg',
          { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 100 140', width: 180, height: 252 },
          createElement(CardArtwork, { cardId, rank, suit, color }),
        ),
      );
      // 仅保留完整牌面点位层（紧凑模式使用独立 54..57 槽位）
      const cleaned = markup.replace(/<g class="pcard-pips-compact">[\s\S]*?<\/g>/, '');
      svgs.push(svgToDataUri(cleaned));
    }
  }

  // 52: 小王 (rank 15), 53: 大王 (rank 16)
  for (const [cardId, rank, color] of [
    [52, 15 as Rank, '#16181d'],
    [53, 16 as Rank, '#c6241a'],
  ] as const) {
    const markup = renderToStaticMarkup(
      createElement(
        'svg',
        { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 100 140', width: 180, height: 252 },
        createElement(CardArtwork, { cardId, rank, suit: 0, color }),
      ),
    );
    svgs.push(svgToDataUri(markup));
  }

  // 54..57: 紧凑单花（小屏/出牌 2..10 中央单大花色）
  for (let s = 0; s < 4; s++) {
    const suit = s as Suit;
    const color = isRedSuit(suit) ? '#c6241a' : '#18212b';
    const markup = renderToStaticMarkup(
      createElement(
        'svg',
        { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 100 140', width: 180, height: 252 },
        createElement(SuitGlyph, { suit, x: 50, y: 76, scale: 2.4, color }),
      ),
    );
    svgs.push(svgToDataUri(markup));
  }

  // 58: 小王空心星, 59: 大王实心星（备用紧凑王标）
  for (const [isBig, color] of [
    [false, '#16181d'],
    [true, '#c6241a'],
  ] as const) {
    const starSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 140" width="180" height="252"><path d="M50 42 L57.2 56.7 L73.4 58.8 L61.4 70.2 L64.4 86.4 L50 78.3 L35.6 86.4 L38.6 70.2 L26.6 58.8 L42.8 56.7 Z" fill="${isBig ? color : 'none'}" stroke="${color}" stroke-width="4.8" stroke-linejoin="round"/></svg>`;
    svgs.push(svgToDataUri(starSvg));
  }

  return svgs;
}

/** 构造浏览器端离线烘焙 HTML（含织物合成器、24K 錾金浮雕徽章与 60 格扑克合图） */
function buildBakerHtml(payload: {
  craneDataUri: string;
  brandGlyphs: typeof BRAND_GLYPHS;
  motifs: Record<AiDifficulty, string>;
  corners: Record<AiDifficulty, string>;
  cardSvgs: string[];
}): string {
  const serialized = JSON.stringify(payload);
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>GuanDan Asset Baker</title></head>
<body>
<pre id="bake-result"></pre>
<script>
const PAYLOAD = ${serialized};

function loadImg(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error('Image load failed: ' + src.slice(0, 64)));
    img.src = src;
  });
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** 确定性平滑双线性值噪声（产生真实柔和羊毛绒面光影起伏，绝无脏颗粒噪点） */
function hash2(ix, iy, seed) {
  let n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967295;
}

function smoothNoise(x, y, period, seed) {
  const fx = x / period;
  const fy = y / period;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const ux = tx * tx * (3 - 2 * tx);
  const uy = ty * ty * (3 - 2 * ty);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}

/**
 * 1. 四档一体化织物丝绒桌面（1600×1040，100% 不透明）
 *    将细斜纹羊毛绒布 + 吊灯暖光 + 纺织柔和边缘提花金丝团花与四角海棠 + 护栏内阴影全部融为一体。
 */
const FELT_SPECS = {
  easy: {
    // 简单 · 墨翠绿金（沉稳私密绿绒 + 温润香槟古金提花）
    stops: [
      [0.0, [32, 62, 53]],
      [0.46, [19, 41, 35]],
      [0.82, [11, 24, 21]],
      [1.0, [6, 13, 11]],
    ],
    goldLit: [244, 218, 154],
    goldMid: [198, 152, 74],
    goldDeep: [132, 95, 42],
    centerStrength: 0.165,
    cornerStrength: 0.235,
    sheenTint: [186, 224, 206],
  },
  normal: {
    // 普通 · 午夜蓝金（深邃藏青丝绒 + 宫廷香槟金丝）
    stops: [
      [0.0, [33, 52, 78]],
      [0.46, [19, 32, 50]],
      [0.82, [11, 19, 31]],
      [1.0, [6, 10, 18]],
    ],
    goldLit: [247, 222, 160],
    goldMid: [204, 158, 78],
    goldDeep: [136, 98, 44],
    centerStrength: 0.168,
    cornerStrength: 0.238,
    sheenTint: [178, 204, 236],
  },
  hard: {
    // 困难 · 御酒红金（沉郁御酒绯绒 + 暖玫瑰香槟鎏金）
    stops: [
      [0.0, [69, 29, 38]],
      [0.46, [41, 16, 23]],
      [0.82, [23, 9, 13]],
      [1.0, [10, 4, 6]],
    ],
    goldLit: [250, 224, 170],
    goldMid: [208, 154, 82],
    goldDeep: [138, 92, 44],
    centerStrength: 0.172,
    cornerStrength: 0.242,
    sheenTint: [236, 184, 192],
  },
  master: {
    // 大师 · 极夜黑金（曜石黑绒 + 清雅冷香槟铂金丝）
    stops: [
      [0.0, [44, 41, 45]],
      [0.46, [27, 26, 29]],
      [0.82, [16, 15, 18]],
      [1.0, [8, 8, 9]],
    ],
    goldLit: [248, 224, 162],
    goldMid: [202, 158, 78],
    goldDeep: [132, 96, 42],
    centerStrength: 0.188,
    cornerStrength: 0.252,
    sheenTint: [218, 210, 196],
  },
};

function sampleStops(stops, t) {
  if (t <= stops[0][0]) return stops[0][1];
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (t <= t1) {
      const k = (t - t0) / Math.max(1e-6, t1 - t0);
      return [
        c0[0] + (c1[0] - c0[0]) * k,
        c0[1] + (c1[1] - c0[1]) * k,
        c0[2] + (c1[2] - c0[2]) * k,
      ];
    }
  }
  return stops[stops.length - 1][1];
}

async function bakeFelt(diff) {
  const W = 1600;
  const H = 1040;
  const spec = FELT_SPECS[diff];

  const [motifImg, cornerImg] = await Promise.all([
    loadImg(PAYLOAD.motifs[diff]),
    loadImg(PAYLOAD.corners[diff]),
  ]);

  // 构造中心团花与四角海棠的多层光学掩模（清晰核 / 纺纱柔边 / 织物光晕扩散 / 压花微凹投影）
  function renderPatternLayer(drawFn, blurPx, offsetY = 0) {
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    ctx.save();
    if (blurPx > 0) ctx.filter = 'blur(' + blurPx + 'px)';
    if (offsetY !== 0) ctx.translate(0, offsetY);
    drawFn(ctx);
    ctx.restore();
    return ctx.getImageData(0, 0, W, H).data;
  }

  // 中心团花几何布局（精确贴合原版居中略偏上 padding-bottom: 5% 的黄金视觉位）
  const motifSize = 486;
  const mx = (W - motifSize) / 2;
  const my = H * 0.478 - motifSize / 2;
  const drawCenter = (ctx) => {
    ctx.drawImage(motifImg, mx, my, motifSize, motifSize);
  };

  // 四角海棠几何布局（略向内呼吸留白，避开护栏最深边缘阴影）
  const cornerSize = 214;
  const padX = 34;
  const padY = 30;
  const drawCorners = (ctx) => {
    // TL
    ctx.drawImage(cornerImg, padX, padY, cornerSize, cornerSize);
    // TR
    ctx.save();
    ctx.translate(W - padX, padY);
    ctx.scale(-1, 1);
    ctx.drawImage(cornerImg, 0, 0, cornerSize, cornerSize);
    ctx.restore();
    // BL
    ctx.save();
    ctx.translate(padX, H - padY);
    ctx.scale(1, -1);
    ctx.drawImage(cornerImg, 0, 0, cornerSize, cornerSize);
    ctx.restore();
    // BR
    ctx.save();
    ctx.translate(W - padX, H - padY);
    ctx.scale(-1, -1);
    ctx.drawImage(cornerImg, 0, 0, cornerSize, cornerSize);
    ctx.restore();
  };

  const cSharp = renderPatternLayer(drawCenter, 0);
  const cSoft = renderPatternLayer(drawCenter, 1.55);
  const cHalo = renderPatternLayer(drawCenter, 4.4);
  const cShad = renderPatternLayer(drawCenter, 1.8, 1.6);

  const kSharp = renderPatternLayer(drawCorners, 0);
  const kSoft = renderPatternLayer(drawCorners, 1.35);
  const kHalo = renderPatternLayer(drawCorners, 3.6);
  const kShad = renderPatternLayer(drawCorners, 1.5, 1.4);

  const outCanvas = makeCanvas(W, H);
  const outCtx = outCanvas.getContext('2d');
  const outImg = outCtx.createImageData(W, H);
  const dst = outImg.data;

  // 预生成周期性织物斜纹与经纬纱线高度表（兼顾逼真斜织毛呢感与高 WebP 压缩率）
  const cx = W * 0.5;
  const cy = H * 0.38;
  const rx = W * 0.56;
  const ry = H * 0.62;

  for (let y = 0; y < H; y++) {
    const ny = (y - cy) / ry;
    const ny2 = ny * ny;

    // 护栏四边内投射阴影（替代原版 .felt-well-shadow 四层巨幅模糊 inset box-shadow）
    const topShad = Math.exp(-y / 32) * 0.54;
    const botShad = Math.exp(-(H - 1 - y) / 38) * 0.50;
    // 顶部暖金吊灯微漫射
    const lampY = (y - H * 0.33) / (H * 0.42);

    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      const nx = (x - cx) / rx;
      const rad = Math.min(1, Math.sqrt(nx * nx + ny2));

      // 1) 基础丝绒聚光底色
      const base = sampleStops(spec.stops, rad);
      let r = base[0];
      let g = base[1];
      let b = base[2];

      // 吊灯中心柔暖漫射高光（极克制，烘托丝绒绒面温润感）
      const lampX = (x - W * 0.5) / (W * 0.54);
      const lampD2 = lampX * lampX + lampY * lampY;
      const lampGlow = Math.max(0, 1 - lampD2);
      const lampSmooth = lampGlow * lampGlow;
      r += lampSmooth * 8.5 + (spec.sheenTint[0] - r) * lampSmooth * 0.032;
      g += lampSmooth * 7.2 + (spec.sheenTint[1] - g) * lampSmooth * 0.032;
      b += lampSmooth * 4.5 + (spec.sheenTint[2] - b) * lampSmooth * 0.032;

      // 2) 真实细腻拉绒斜纹呢织物微质感（极细微 2px 级斜织纹 + 柔和长波绒面刷光，彻底告别粗颗粒网点）
      const diagFine = (((x + y) & 1) === 0 ? 0.62 : 0.38);
      const twillPhase = ((x * 2 + y) % 3) === 0 ? 0.64 : 0.44;
      const weftMicro = (y & 1) === 0 ? 0.56 : 0.44;
      const twill = diagFine * 0.46 + twillPhase * 0.30 + weftMicro * 0.24;
      const napA = smoothNoise(x, y, 18, 17);
      const napB = smoothNoise(x, y, 56, 53);
      const nap = (napA * 0.52 + napB * 0.48) - 0.5;
      // 柔和微绒自然纤维变化（零生硬噪点，纯丝绒哑光手感）
      const fiber = (smoothNoise(x * 1.4, y * 0.8, 4.5, 73) - 0.5) * 0.036;
      const clothFactor = 1.0 + (twill - 0.5) * 0.042 + nap * 0.058 + fiber;

      r *= clothFactor;
      g *= clothFactor;
      b *= clothFactor;

      // 3) 纺织融合的提花金丝（中心团花 + 四角海棠）
      //    核心原理：更柔和的纺纱柔边掩模 × 细腻经纬纤维调制 × 吊灯灯光衰减，直接融入丝绒像素！
      const cA_sharp = cSharp[idx + 3] / 255;
      const cA_soft = cSoft[idx + 3] / 255;
      const cA_halo = cHalo[idx + 3] / 255;
      const cA_shad = cShad[idx + 3] / 255;

      const kA_sharp = kSharp[idx + 3] / 255;
      const kA_soft = kSoft[idx + 3] / 255;
      const kA_halo = kHalo[idx + 3] / 255;
      const kA_shad = kShad[idx + 3] / 255;

      const hasCenter = cA_halo > 0.002 || cA_shad > 0.002;
      const hasCorner = kA_halo > 0.002 || kA_shad > 0.002;

      if (hasCenter || hasCorner) {
        // 柔和丝线沿织物细微纤维起伏，彻底消除中心实心金珠上的粗网点
        const yarnMicro = 0.90 + smoothNoise(x, y, 3.2, 131) * 0.20;
        const weaveMod = (0.82 + 0.30 * twill) * yarnMicro;
        // 随吊灯距离自然明暗（中心偏暖亮香槟金，四周偏深邃古铜金）
        const lightK = 0.56 + 0.44 * lampSmooth;
        const gR = spec.goldDeep[0] + (spec.goldLit[0] - spec.goldDeep[0]) * lightK;
        const gG = spec.goldDeep[1] + (spec.goldLit[1] - spec.goldDeep[1]) * lightK;
        const gB = spec.goldDeep[2] + (spec.goldLit[2] - spec.goldDeep[2]) * lightK;

        if (hasCenter) {
          // 压花微凹暗影（让金色提花像是温柔织嵌进绒面里）
          const recess = Math.max(0, cA_shad - cA_soft * 0.7) * 0.17;
          r *= 1 - recess;
          g *= 1 - recess;
          b *= 1 - recess;

          // 82% 纺纱柔边 + 18% 细腻芯，边缘宛如丝绒织线自然过渡，绝无数码矢量贴纸硬边
          const cCore = (cA_sharp * 0.18 + cA_soft * 0.82) * weaveMod;
          // 丝线周遭轻柔光晕渗入邻近绒毛
          const cBleed = cA_halo * 0.23 * (0.90 + 0.20 * twill);
          const cLum = 0.78 + 0.26 * ((cSoft[idx] * 0.5 + cSoft[idx + 1] * 0.4 + cSoft[idx + 2] * 0.1) / 255);
          const blend = Math.min(0.40, (cCore + cBleed) * spec.centerStrength * cLum * (0.86 + 0.24 * lampSmooth));
          r = r + (gR - r) * blend;
          g = g + (gG - g) * blend;
          b = b + (gB - b) * blend;
        }

        if (hasCorner) {
          const recess = Math.max(0, kA_shad - kA_soft * 0.7) * 0.15;
          r *= 1 - recess;
          g *= 1 - recess;
          b *= 1 - recess;

          const kCore = (kA_sharp * 0.20 + kA_soft * 0.80) * weaveMod;
          const kBleed = kA_halo * 0.21 * (0.90 + 0.20 * twill);
          const kLum = 0.80 + 0.24 * ((kSoft[idx] * 0.5 + kSoft[idx + 1] * 0.4 + kSoft[idx + 2] * 0.1) / 255);
          const blend = Math.min(0.42, (kCore + kBleed) * spec.cornerStrength * kLum);
          r = r + (gR - r) * blend;
          g = g + (gG - g) * blend;
          b = b + (gB - b) * blend;
        }
      }

      // 4) 烘焙四边木质护栏内阴影 + 细微边缘柔和暗角（天然覆盖边角提花，浑然一体）
      const leftShad = Math.exp(-x / 28) * 0.34;
      const rightShad = Math.exp(-(W - 1 - x) / 28) * 0.34;
      const railOcclusion = Math.min(0.76, topShad + botShad + leftShad + rightShad);
      const occMult = 1 - railOcclusion;
      r *= occMult;
      g *= occMult;
      b *= occMult;

      // 护栏顶部极细微暖金漫反射边线（仅最上 2px，模拟实木唇边掠光）
      if (y <= 1) {
        const lip = y === 0 ? 0.085 : 0.035;
        r += (255 - r) * lip;
        g += (236 - g) * lip;
        b += (190 - b) * lip;
      }

      // 0.75-LSB 三角微抖动，彻底消除暗部丝绒渐变色带
      const dither = (hash2(x, y, 211) + hash2(x, y, 223) - 1.0) * 0.75;
      dst[idx] = Math.max(0, Math.min(255, Math.round(r + dither)));
      dst[idx + 1] = Math.max(0, Math.min(255, Math.round(g + dither)));
      dst[idx + 2] = Math.max(0, Math.min(255, Math.round(b + dither)));
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return exportCanvas(outCanvas, 0.91);
}

/** 24K 錾金浮雕书法字绘制原语（用于大厅主徽章与顶栏横标） */
function drawEmbossedGoldGlyph(ctx, ch, x, y, scale, rotateDeg, opts) {
  const glyph = PAYLOAD.brandGlyphs[ch];
  const p = new Path2D(glyph.d);
  const rad = (rotateDeg * Math.PI) / 180;
  const hi = Boolean(opts.hi);
  const strokeW = opts.strokeWidth;

  // 1) 柔和漆面投影 + 紧贴暗影（烘焙进像素，取代运行时 SVG feDropShadow）
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rad);
  ctx.scale(scale, scale);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
  ctx.shadowBlur = opts.shadowBlur;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = opts.shadowOffsetY;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#080605';
  ctx.lineWidth = strokeW;
  ctx.stroke(p);
  ctx.fillStyle = '#080605';
  ctx.fill(p);
  ctx.restore();

  // 2) 精锐深墨漆描边（保证在黑金海浪与深底上轮廓干脆利落）
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rad);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = opts.outlineColor || '#090706';
  ctx.lineWidth = strokeW;
  ctx.stroke(p);

  // 3) 24K 拉丝香槟鎏金多段金属渐变主面
  const grad = ctx.createLinearGradient(-440, -480, 460, 480);
  if (hi) {
    grad.addColorStop(0.0, '#fffef4');
    grad.addColorStop(0.28, '#fce9a8');
    grad.addColorStop(0.58, '#ecc66a');
    grad.addColorStop(0.84, '#c79033');
    grad.addColorStop(1.0, '#e3b85b');
  } else {
    grad.addColorStop(0.0, '#fffbe6');
    grad.addColorStop(0.26, '#f8dd8c');
    grad.addColorStop(0.56, '#dfa844');
    grad.addColorStop(0.84, '#a6701d');
    grad.addColorStop(1.0, '#d29e40');
  }
  ctx.fillStyle = grad;
  ctx.fill(p);

  // 4) 雅致拉丝金箔内切高光与下缘古铜暗槽（收细克制，呈真实博物馆錾金质感而非塑料立体）
  ctx.clip(p);

  // 左上受光细腻亮金切边
  ctx.save();
  ctx.translate(-opts.bevelShift, -opts.bevelShift * 1.15);
  ctx.strokeStyle = 'rgba(255, 250, 224, 0.50)';
  ctx.lineWidth = opts.bevelLine;
  ctx.stroke(p);
  ctx.restore();

  // 右下背光暖古铜暗槽
  ctx.save();
  ctx.translate(opts.bevelShift * 1.0, opts.bevelShift * 1.15);
  ctx.strokeStyle = 'rgba(78, 44, 6, 0.36)';
  ctx.lineWidth = opts.bevelLine * 1.1;
  ctx.stroke(p);
  ctx.restore();

  // 顶部斜掠细腻缎面高光带
  const sheen = ctx.createLinearGradient(-450, -460, 320, 120);
  sheen.addColorStop(0.0, 'rgba(255, 252, 236, 0.22)');
  sheen.addColorStop(0.42, 'rgba(255, 245, 210, 0.06)');
  sheen.addColorStop(0.58, 'rgba(255, 248, 220, 0.0)');
  sheen.addColorStop(1.0, 'rgba(0, 0, 0, 0.07)');
  ctx.fillStyle = sheen;
  ctx.fillRect(-520, -520, 1040, 1040);

  ctx.restore();
}

/**
 * 2. 升级版大厅双鹤海浪主徽章（640×640 透明底，零毛边 + 24K 双丝鎏金镶圈 + 錾金浮雕书法 + 烘焙光影）
 */
async function bakeLobbyCrest() {
  const S = 640;
  const cx = S / 2;
  const cy = S / 2 - 3;
  const R = 282; // 留出 38px 柔和投影与金晕呼吸边距，替代 CSS 双重 drop-shadow
  const craneImg = await loadImg(PAYLOAD.craneDataUri);

  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');

  // A) 烘焙柔和暗影与暖金气韵外晕
  ctx.save();
  const outerAura = ctx.createRadialGradient(cx, cy, R * 0.88, cx, cy, R + 34);
  outerAura.addColorStop(0.0, 'rgba(235, 192, 112, 0.22)');
  outerAura.addColorStop(0.45, 'rgba(218, 168, 76, 0.08)');
  outerAura.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = outerAura;
  ctx.beginPath();
  ctx.arc(cx, cy, R + 34, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 11;
  ctx.fillStyle = '#090807';
  ctx.beginPath();
  ctx.arc(cx, cy, R - 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // B) 干净裁切双鹤海浪底图（内收 2.5px 彻底切除原始外圈毛边锯齿）
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R - 2.5, 0, Math.PI * 2);
  ctx.clip();
  const bleed = 6; // 微放大 6px 覆盖原图边缘白灰毛边
  ctx.drawImage(craneImg, cx - R - bleed, cy - R - bleed, (R + bleed) * 2, (R + bleed) * 2);

  // 中央黑漆圆盘增添丝缎层次（保持纯黑金零红点，让金字更显尊贵立体）
  const centerDepth = ctx.createRadialGradient(cx - 20, cy - 10, 15, cx - 8, cy + 4, 128);
  centerDepth.addColorStop(0.0, 'rgba(246, 212, 126, 0.13)');
  centerDepth.addColorStop(0.55, 'rgba(196, 144, 52, 0.045)');
  centerDepth.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = centerDepth;
  ctx.beginPath();
  ctx.arc(cx - 12, cy + 2, 128, 0, Math.PI * 2);
  ctx.fill();

  // 徽章上半弧极轻玻璃漆面斜掠光泽（增添珠宝珐琅润度）
  const domeSheen = ctx.createLinearGradient(cx - R * 0.7, cy - R, cx + R * 0.4, cy + R * 0.25);
  domeSheen.addColorStop(0.0, 'rgba(255, 250, 232, 0.085)');
  domeSheen.addColorStop(0.38, 'rgba(255, 245, 210, 0.02)');
  domeSheen.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
  domeSheen.addColorStop(1.0, 'rgba(0, 0, 0, 0.10)');
  ctx.fillStyle = domeSheen;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  ctx.restore();

  // C) 古法 24K 鎏金双丝镶边（精准收口，赋予实心黑金珐琅徽章质感）
  ctx.save();
  ctx.strokeStyle = 'rgba(24, 16, 6, 0.92)';
  ctx.lineWidth = 6.2;
  ctx.beginPath();
  ctx.arc(cx, cy, R - 1.2, 0, Math.PI * 2);
  ctx.stroke();

  const rimGrad = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
  rimGrad.addColorStop(0.0, '#fffbe6');
  rimGrad.addColorStop(0.24, '#f3d482');
  rimGrad.addColorStop(0.52, '#b98229');
  rimGrad.addColorStop(0.76, '#f6dc96');
  rimGrad.addColorStop(1.0, '#8d5d15');
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.arc(cx, cy, R - 1.8, 0, Math.PI * 2);
  ctx.stroke();

  const rimHi = ctx.createLinearGradient(cx - R * 0.8, cy - R * 0.8, cx + R * 0.3, cy + R * 0.3);
  rimHi.addColorStop(0.0, 'rgba(255, 254, 244, 0.82)');
  rimHi.addColorStop(0.45, 'rgba(255, 248, 220, 0.15)');
  rimHi.addColorStop(1.0, 'rgba(255, 248, 220, 0)');
  ctx.strokeStyle = rimHi;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, R - 3.0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(244, 212, 134, 0.42)';
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.arc(cx, cy, R - 7.0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // D) 映射到原 480×480 精确避鹤坐标系，绘制升级版「满级」「掼蛋」与描金流云丝带
  const k = (R * 2) / 480;
  const ox = cx - R;
  const oy = cy - R;

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(k, k);

  // 上排「满级」（精确避开左上仙鹤头喙）
  drawEmbossedGoldGlyph(ctx, '满', 227, 183, 0.097, -3.5, {
    hi: true,
    strokeWidth: 35,
    shadowBlur: 10,
    shadowOffsetY: 5.0,
    bevelShift: 11,
    bevelLine: 15,
  });
  drawEmbossedGoldGlyph(ctx, '级', 317, 179, 0.095, 2, {
    hi: true,
    strokeWidth: 35,
    shadowBlur: 10,
    shadowOffsetY: 5.0,
    bevelShift: 11,
    bevelLine: 15,
  });

  // 描金流云丝带（温润香槟金丝，轻盈柔光，不再发白生硬）
  const ribMain = new Path2D('M122 240 C115 232 125 224 137 229 C143 232 140 240 133 238 C168 236 218 230 276 232');
  const ribSub = new Path2D('M150 242 C188 237 226 235 262 237');
  const ribGrad = ctx.createLinearGradient(115, 224, 280, 244);
  ribGrad.addColorStop(0.0, '#f9e29c');
  ribGrad.addColorStop(0.45, '#ecc76d');
  ribGrad.addColorStop(0.84, '#c99335');
  ribGrad.addColorStop(1.0, 'rgba(201, 147, 53, 0.42)');

  ctx.save();
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 2.4;
  ctx.strokeStyle = ribGrad;
  ctx.lineWidth = 3.1;
  ctx.stroke(ribMain);
  // 细微温金脊光
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(255, 244, 202, 0.42)';
  ctx.lineWidth = 0.85;
  ctx.stroke(ribMain);
  // 伴生细云丝
  ctx.strokeStyle = 'rgba(232, 192, 104, 0.58)';
  ctx.lineWidth = 1.25;
  ctx.stroke(ribSub);
  ctx.restore();

  // 下排「掼蛋」（精确避开右下仙鹤头喙与羽翼）
  drawEmbossedGoldGlyph(ctx, '掼', 148, 297, 0.122, -2, {
    hi: false,
    strokeWidth: 37,
    shadowBlur: 11,
    shadowOffsetY: 5.5,
    bevelShift: 12,
    bevelLine: 16,
  });
  drawEmbossedGoldGlyph(ctx, '蛋', 241, 303, 0.118, 1.6, {
    hi: false,
    strokeWidth: 37,
    shadowBlur: 11,
    shadowOffsetY: 5.5,
    bevelShift: 12,
    bevelLine: 16,
  });

  ctx.restore();
  return exportCanvas(c, 0.90);
}

/**
 * 3. 升级版局内顶栏横标（432×160 透明底，4× 超采样，24K 錾金浮雕 + 轻盈流云金线，零 SVG 滤镜）
 */
async function bakeBrandLogo() {
  const S = 4; // 4× 超采样（108×40 → 432×160）
  const c = makeCanvas(108 * S, 40 * S);
  const ctx = c.getContext('2d');
  ctx.scale(S, S);

  const items = [
    { ch: '满', x: 16, y: 15, s: 0.0252, r: -3, hi: true },
    { ch: '级', x: 40, y: 14.8, s: 0.0247, r: 2, hi: true },
    { ch: '掼', x: 65, y: 15.4, s: 0.0267, r: -1.5, hi: false },
    { ch: '蛋', x: 90, y: 15.8, s: 0.0257, r: 1.5, hi: false },
  ];

  for (const it of items) {
    drawEmbossedGoldGlyph(ctx, it.ch, it.x, it.y, it.s, it.r, {
      hi: it.hi,
      strokeWidth: 32,
      outlineColor: '#0b0907',
      shadowBlur: 2.2,
      shadowOffsetY: 1.35,
      bevelShift: 11,
      bevelLine: 14,
    });
  }

  // 底部流云金线（去掉生硬厚黑边，改以轻盈柔和投影 + 温润香槟金丝呈现书法飞白韵味）
  const rib1 = new Path2D('M7 35.2 C4.6 33.1 7.6 31.1 10.6 32.6 C12.2 33.4 11.2 35.2 9.5 34.6 C30 33.6 64 32.6 101 34.4');
  const rib2 = new Path2D('M20 36.8 C48 35.4 74 35.6 95 36.4');
  const ribG = ctx.createLinearGradient(5, 31, 102, 37);
  ribG.addColorStop(0.0, '#fae5a6');
  ribG.addColorStop(0.45, '#ecc76d');
  ribG.addColorStop(0.84, '#c89236');
  ribG.addColorStop(1.0, 'rgba(200, 146, 54, 0.45)');

  ctx.save();
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
  ctx.shadowBlur = 2.0;
  ctx.shadowOffsetY = 1.0;
  ctx.strokeStyle = ribG;
  ctx.lineWidth = 1.52;
  ctx.stroke(rib1);
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(255, 246, 210, 0.42)';
  ctx.lineWidth = 0.42;
  ctx.stroke(rib1);
  ctx.strokeStyle = 'rgba(230, 188, 102, 0.54)';
  ctx.lineWidth = 0.72;
  ctx.stroke(rib2);
  ctx.restore();

  return exportCanvas(c, 0.92);
}

/**
 * 4. 扑克牌中央图案 60 格高清拼版合图（10×6，单格 180×252 → 1800×1512 透明底）
 */
async function bakeCardsAtlas() {
  const COLS = 10;
  const ROWS = 6;
  const CW = 180;
  const CH = 252;
  const c = makeCanvas(COLS * CW, ROWS * CH);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const imgs = await Promise.all(PAYLOAD.cardSvgs.map(loadImg));
  for (let i = 0; i < imgs.length; i++) {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    ctx.drawImage(imgs[i], col * CW, row * CH, CW, CH);
  }
  return exportCanvas(c, 0.90);
}

/**
 * 5. 黑金星点红菱格扑克牌背静态纹理（160×236 不透明，替代 8×8px 重复 SVG 平铺）
 */
async function bakeCardBack() {
  const W = 160;
  const H = 236;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');

  // 深黑漆底 + 微暖中心高光
  const bg = ctx.createRadialGradient(W * 0.5, H * 0.45, 8, W * 0.5, H * 0.5, H * 0.7);
  bg.addColorStop(0.0, '#191718');
  bg.addColorStop(0.65, '#111011');
  bg.addColorStop(1.0, '#0a090a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 细金菱格锦纹（直接烘焙，不再运行时平铺 8px SVG）
  ctx.save();
  ctx.strokeStyle = 'rgba(229, 184, 92, 0.34)';
  ctx.lineWidth = 1.05;
  const step = 16;
  for (let y = -step; y <= H + step; y += step) {
    for (let x = -step; x <= W + step; x += step) {
      ctx.beginPath();
      ctx.moveTo(x + step / 2, y);
      ctx.lineTo(x + step, y + step / 2);
      ctx.lineTo(x + step / 2, y + step);
      ctx.lineTo(x, y + step / 2);
      ctx.closePath();
      ctx.stroke();
    }
  }
  ctx.restore();

  // 内嵌双细金框
  ctx.strokeStyle = 'rgba(217, 171, 82, 0.78)';
  ctx.lineWidth = 2.0;
  ctx.strokeRect(7, 7, W - 14, H - 14);
  ctx.strokeStyle = 'rgba(217, 171, 82, 0.35)';
  ctx.lineWidth = 0.9;
  ctx.strokeRect(12, 12, W - 24, H - 24);

  // 中央海棠黑金朱砂掐丝徽章（与原版牌背徽记一脉相承）
  const emblemSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="112" height="112"><path d="M14 2.5 C17.5 2.5 20 4.8 20.6 7.6 C23.4 8.2 25.5 10.6 25.5 14 C25.5 17.4 23.4 19.8 20.6 20.4 C20 23.2 17.5 25.5 14 25.5 C10.5 25.5 8 23.2 7.4 20.4 C4.6 19.8 2.5 17.4 2.5 14 C2.5 10.6 4.6 8.2 7.4 7.6 C8 4.8 10.5 2.5 14 2.5 Z" fill="#0d0c0c" stroke="#ebd07e" stroke-width="1.35"/><path d="M14 6.5 L16 12 L21.5 14 L16 16 L14 21.5 L12 16 L6.5 14 L12 12 Z" fill="#b53126" stroke="#f2d57c" stroke-width="0.8"/><circle cx="14" cy="14" r="2" fill="#2b7365" stroke="#f2d57c" stroke-width="0.7"/></svg>';
  const embImg = await loadImg('data:image/svg+xml;base64,' + btoa(emblemSvg));
  ctx.drawImage(embImg, (W - 104) / 2, (H - 104) / 2, 104, 104);

  return exportCanvas(c, 0.90);
}

function exportCanvas(canvas, quality) {
  return {
    png: canvas.toDataURL('image/png'),
    webp: canvas.toDataURL('image/webp', quality),
  };
}

(async () => {
  try {
    const out = {};
    for (const diff of ['easy', 'normal', 'hard', 'master']) {
      out['felt-' + diff] = await bakeFelt(diff);
    }
    out['lobby-crest'] = await bakeLobbyCrest();
    out['brand-logo'] = await bakeBrandLogo();
    out['cards-art-atlas'] = await bakeCardsAtlas();
    out['card-back'] = await bakeCardBack();
    document.getElementById('bake-result').textContent = ('BAKE_' + 'OK::') + JSON.stringify(out) + ('::BAKE_' + 'END');
  } catch (err) {
    document.getElementById('bake-result').textContent = ('BAKE_' + 'ERR::') + String(err && err.stack || err) + ('::BAKE_' + 'END');
  }
})();
</script>
</body>
</html>`;
}

function encodeWebp(
  pngPath: string,
  webpPath: string,
  cwebpBin: string | null,
  fallbackWebpUri: string,
  opts: { q: number; alphaQ?: number; lossless?: boolean },
): void {
  if (!cwebpBin) {
    const b64 = fallbackWebpUri.replace(/^data:image\/webp;base64,/, '');
    fs.writeFileSync(webpPath, Buffer.from(b64, 'base64'));
    return;
  }
  const args = opts.lossless
    ? ['-lossless', '-z', '9', '-quiet', pngPath, '-o', webpPath]
    : ['-q', String(opts.q), '-m', '6', ...(opts.alphaQ ? ['-alpha_q', String(opts.alphaQ)] : []), '-quiet', pngPath, '-o', webpPath];
  execFileSync(cwebpBin, args);
}

function main(): void {
  const t0 = Date.now();
  const chromeBin = findChromeBinary();
  const cwebpBin = findCwebpBinary();
  fs.mkdirSync(OUT_DIR, { recursive: true });

  console.log('1) 从 React/SVG 母版抽取矢量源...');
  const craneDataUri = `data:image/webp;base64,${fs.readFileSync(CRANE_SRC).toString('base64')}`;

  const motifs = {} as Record<AiDifficulty, string>;
  const corners = {} as Record<AiDifficulty, string>;
  for (const diff of DIFFICULTIES) {
    const mSvg = renderToStaticMarkup(createElement(TableCenterMotif, { difficulty: diff, idPrefix: `bk-m` }));
    const cSvg = renderToStaticMarkup(createElement(TableCornerHaitang, { difficulty: diff, corner: 'tl', idPrefix: `bk-c` }));
    motifs[diff] = svgToDataUri(mSvg);
    corners[diff] = svgToDataUri(cSvg);
  }
  const cardSvgs = buildCardArtSvgs();

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guandan-bake-'));
  const htmlPath = path.join(tmpDir, 'baker.html');
  const profileDir = path.join(tmpDir, 'chrome-profile');
  fs.writeFileSync(htmlPath, buildBakerHtml({ craneDataUri, brandGlyphs: BRAND_GLYPHS, motifs, corners, cardSvgs }), 'utf8');

  console.log('2) 无头 Chrome 像素合成（四档织物桌面 + 升级主徽章/顶标 + 60 格扑克合图）...');
  const domOut = execFileSync(
    chromeBin,
    [
      '--headless=new',
      `--user-data-dir=${profileDir}`,
      '--disable-gpu',
      '--no-sandbox',
      '--disable-crash-reporter',
      '--virtual-time-budget=25000',
      '--dump-dom',
      `file://${htmlPath}`,
    ],
    { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] },
  );

  const preMatch = domOut.match(/<pre id="bake-result">([\s\S]*?)<\/pre>/);
  const preBody = preMatch?.[1] ?? '';
  const errMatch = preBody.match(/BAKE_ERR::([\s\S]*?)::BAKE_END/);
  if (errMatch) {
    throw new Error(`无头渲染失败:\n${errMatch[1]}`);
  }
  const okMatch = preBody.match(/BAKE_OK::([\s\S]*?)::BAKE_END/);
  if (!okMatch) {
    throw new Error(`未在无头 Chrome 输出中找到 BAKE_OK 结果标记（pre 内容长度=${preBody.length}）`);
  }
  const raw = JSON.parse(okMatch[1]!) as Record<string, { png: string; webp: string }>;

  console.log('3) WebP 高质量压缩并写入 src/client/assets/baked/ ...');
  const encodePlan: Record<string, { q: number; alphaQ?: number }> = {
    'felt-easy': { q: 91 },
    'felt-normal': { q: 91 },
    'felt-hard': { q: 91 },
    'felt-master': { q: 91 },
    'lobby-crest': { q: 88, alphaQ: 96 },
    'brand-logo': { q: 92, alphaQ: 98 },
    'cards-art-atlas': { q: 90, alphaQ: 96 },
    'card-back': { q: 90 },
  };

  let totalBytes = 0;
  for (const [name, pair] of Object.entries(raw)) {
    const b64 = pair.png.replace(/^data:image\/png;base64,/, '');
    const pngPath = path.join(tmpDir, `${name}.png`);
    const webpPath = path.join(OUT_DIR, `${name}.webp`);
    fs.writeFileSync(pngPath, Buffer.from(b64, 'base64'));
    const spec = encodePlan[name] ?? { q: 88, alphaQ: 95 };
    encodeWebp(pngPath, webpPath, cwebpBin, pair.webp, spec);
    const sz = fs.statSync(webpPath).size;
    totalBytes += sz;
    console.log(`   ✓ ${name}.webp  ${(sz / 1024).toFixed(1)} KB`);
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(`完成！共生成 ${Object.keys(raw).length} 份素材，总计 ${(totalBytes / 1024).toFixed(1)} KB，用时 ${((Date.now() - t0) / 1000).toFixed(2)}s。`);
}

main();
