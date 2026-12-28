/**
 * 经典 English Pattern 真实扑克牌面组件（纯矢量 SVG，零外部图片资源，针对小尺寸优化）：
 * - 更大更粗的左上角标 + 清晰高对比度花色轮廓，42~76px 小牌面上依然一目了然
 * - A♠ 经典英式华丽大黑桃；2~10 标准点数排布（放大点位，下半区倒置）
 * - J / Q / K 最经典的 English Pattern 双头对称人头牌（英式拱形王冠/都铎帽/风帽、持剑/玫瑰/戟、粗线轮廓保清晰）
 * - 小王 / 大王 经典三尖小丑帽图案
 */

import { memo } from 'react';
import { cardRank, cardSuit, isJoker, isRedSuit, isWildcard } from '../../engine/cards.ts';
import { RANK_LABEL } from '../../engine/config.ts';
import type { CardId, LevelRank, Rank, Suit, WildBinding } from '../../engine/types.ts';
import { compactSuitArtCell, fullCardArtCell, isVectorArtMode } from './cardArtAtlas.ts';
import { squircleRectPath } from './squirclePath.ts';

interface PlayingCardProps {
  cardId: CardId;
  levelRank: LevelRank;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  selected?: boolean;
  dimmed?: boolean;
  highlight?: boolean;
  wildAs?: WildBinding;
  interactive?: boolean;
  className?: string;
  onCardPointerDown?: (id: CardId, e: React.PointerEvent<HTMLDivElement>) => void;
  onCardPointerEnter?: (id: CardId) => void;
  onCardDoubleClick?: (id: CardId) => void;
}

/** 经典扑克四花色矢量路径（中心在 0,0，大致范围 -10..10） */
export function SuitGlyph({
  suit,
  x,
  y,
  scale = 1,
  flip = false,
  color,
}: {
  suit: Suit;
  x: number;
  y: number;
  scale?: number;
  flip?: boolean;
  color: string;
}) {
  const tf = `translate(${x} ${y}) scale(${scale})${flip ? ' rotate(180)' : ''}`;
  if (suit === 0) {
    // ♠ 黑桃
    return (
      <path
        transform={tf}
        fill={color}
        d="M0 -9.5 C1.8 -5.5 8.5 -1.6 8.5 3.1 C8.5 6.4 5.8 8.2 3.2 7.6 C1.8 7.3 1.1 6.4 0.9 5.6 C1.2 7.9 2.4 9.1 3.9 9.7 L-3.9 9.7 C-2.4 9.1 -1.2 7.9 -0.9 5.6 C-1.1 6.4 -1.8 7.3 -3.2 7.6 C-5.8 8.2 -8.5 6.4 -8.5 3.1 C-8.5 -1.6 -1.8 -5.5 0 -9.5 Z"
      />
    );
  }
  if (suit === 1) {
    // ♥ 红桃
    return (
      <path
        transform={tf}
        fill={color}
        d="M0 9.4 C-1.8 7.2 -8.6 2.2 -8.6 -3.2 C-8.6 -6.7 -6 -9 -3 -9 C-1.4 -9 -0.4 -8.1 0 -7 C0.4 -8.1 1.4 -9 3 -9 C6 -9 8.6 -6.7 8.6 -3.2 C8.6 2.2 1.8 7.2 0 9.4 Z"
      />
    );
  }
  if (suit === 2) {
    // ♣ 梅花
    return (
      <path
        transform={tf}
        fill={color}
        d="M0 -9.2 C2.8 -9.2 4.6 -7.2 4.6 -4.8 C4.6 -3.5 4 -2.4 3.2 -1.7 C4.1 -2.1 5 -2.2 5.9 -1.9 C8 -1.2 9.1 1 8.4 3.2 C7.7 5.5 5.3 6.8 3.1 6.1 C2.2 5.8 1.5 5.2 1 4.5 C1.3 7.2 2.4 8.8 3.8 9.6 L-3.8 9.6 C-2.4 8.8 -1.3 7.2 -1 4.5 C-1.5 5.2 -2.2 5.8 -3.1 6.1 C-5.3 6.8 -7.7 5.5 -8.4 3.2 C-9.1 1 -8 -1.2 -5.9 -1.9 C-5 -2.2 -4.1 -2.1 -3.2 -1.7 C-4 -2.4 -4.6 -3.5 -4.6 -4.8 C-4.6 -7.2 -2.8 -9.2 0 -9.2 Z"
      />
    );
  }
  // ♦ 方块
  return (
    <path
      transform={tf}
      fill={color}
      d="M0 -9.6 L7.6 0 L0 9.6 L-7.6 0 Z"
    />
  );
}

/** 跨平台纯矢量单色花色图标（避免安卓/鸿蒙/Windows 将 ♥♠♣♦ 替换成彩色 Emoji） */
export const SuitIcon = memo(function SuitIcon({
  suit,
  className = 'suit-svg-icon',
}: {
  suit: Suit;
  className?: string;
}) {
  return (
    <svg className={className} viewBox="-10 -10.5 20 21" aria-hidden="true" focusable="false">
      <SuitGlyph suit={suit} x={0} y={0} scale={0.96} color="currentColor" />
    </svg>
  );
});

/** 真实扑克 2~10 标准花色点位坐标（基于中心画布 100x140，预留左右角标安全区 x<28 / x>72，格式 [x, y, flip]） */
const PIP_LAYOUTS: Record<number, readonly (readonly [number, number, boolean])[]> = {
  2: [
    [50, 32, false],
    [50, 108, true],
  ],
  3: [
    [50, 30, false],
    [50, 70, false],
    [50, 110, true],
  ],
  4: [
    [37, 32, false],
    [63, 32, false],
    [37, 108, true],
    [63, 108, true],
  ],
  5: [
    [37, 32, false],
    [63, 32, false],
    [50, 70, false],
    [37, 108, true],
    [63, 108, true],
  ],
  6: [
    [37, 32, false],
    [63, 32, false],
    [37, 70, false],
    [63, 70, false],
    [37, 108, true],
    [63, 108, true],
  ],
  7: [
    [37, 30, false],
    [63, 30, false],
    [50, 50, false],
    [37, 70, false],
    [63, 70, false],
    [37, 110, true],
    [63, 110, true],
  ],
  8: [
    [37, 30, false],
    [63, 30, false],
    [50, 50, false],
    [37, 70, false],
    [63, 70, false],
    [50, 90, true],
    [37, 110, true],
    [63, 110, true],
  ],
  9: [
    [37, 28, false],
    [63, 28, false],
    [37, 56, false],
    [63, 56, false],
    [50, 70, false],
    [37, 84, true],
    [63, 84, true],
    [37, 112, true],
    [63, 112, true],
  ],
  10: [
    [37, 27, false],
    [63, 27, false],
    [50, 44, false],
    [37, 56, false],
    [63, 56, false],
    [37, 84, true],
    [63, 84, true],
    [50, 96, true],
    [37, 113, true],
    [63, 113, true],
  ],
};

/**
 * 皇家黑金掐丝珐琅宫廷人头牌（J / Q / K，双头镜像对称，暖象牙底 + 掐丝金线 + 矿彩点缀）
 * - K：帝王龙冠冕旒 + 海水江崖云肩 + 玉璧玉剑
 * - Q：凤后步摇凤冠 + 宝相海棠花瓣 + 如意花枝
 * - J：御前侍将云纹盔 + 锁子如意金甲 + 鎏金画戟
 */
function CourtHalf({ rank, suit, color }: { rank: 11 | 12 | 13; suit: Suit; color: string }) {
  const red = isRedSuit(suit);
  const gold = '#c69332';
  const goldBright = '#ebd07e';
  const primary = red ? '#b53126' : '#1b3f6e';
  const primaryDeep = red ? '#7d1e17' : '#112542';
  const jade = '#2b7365';
  const accent = red ? '#22497a' : '#b53126';
  const ink = '#1a1d24';

  if (rank === 13) {
    // K · 帝王：五峰龙冠冕旒 + 掐丝宝相云肩 + 帝王龙纹袍 + 仪式玉剑/金斧
    const isAxe = suit === 3;
    return (
      <g>
        {/* 帝王龙袍基底与海水江崖菱纹 */}
        <path
          d="M24 70 L26 48 C33 43.5 41 42 50 42 C59 42 67 43.5 74 48 L76 70 Z"
          fill={primary}
          stroke={gold}
          strokeWidth="1.25"
        />
        {/* 掐丝金线肩翼与矿彩云肩 */}
        <path
          d="M27 52 C33 46.5 41 45 50 45 C59 45 67 46.5 73 52 L66 61 C60 56.5 55 55 50 55 C45 55 40 56.5 34 61 Z"
          fill={jade}
          stroke={goldBright}
          strokeWidth="1.05"
          strokeLinejoin="round"
        />
        {/* 胸前深底鎏金玉璧团纹 */}
        <path
          d="M37 70 L41 53 L50 58 L59 53 L63 70 Z"
          fill={primaryDeep}
          stroke={goldBright}
          strokeWidth="1.05"
        />
        <circle cx="50" cy="64" r="5.4" fill={accent} stroke={goldBright} strokeWidth="1.1" />
        <path
          d="M50 60.4 L51.4 62.6 L53.6 64 L51.4 65.4 L50 67.6 L48.6 65.4 L46.4 64 L48.6 62.6 Z"
          fill={goldBright}
        />
        {/* 玉领与金丝如意扣 */}
        <path
          d="M40 44.5 Q50 50.5 60 44.5 L57 41.2 Q50 45.5 43 41.2 Z"
          fill="#fbf6ea"
          stroke={gold}
          strokeWidth="1"
        />
        {/* 帝王五峰龙冠（冕旒抽象礼冠，高辨识度贵族剪影） */}
        <path
          d="M36 40.5 L34.5 27.5 L41.5 31.5 L45.5 23.5 L50 28.5 L54.5 23.5 L58.5 31.5 L65.5 27.5 L64 40.5 Z"
          fill={primaryDeep}
          stroke={goldBright}
          strokeWidth="1.25"
          strokeLinejoin="round"
        />
        {/* 冠顶鎏金火珠与金丝云耳 */}
        <path
          d="M37.5 38.5 L62.5 38.5"
          stroke={goldBright}
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <circle cx="50" cy="21" r="2.6" fill={red ? goldBright : '#c83e32'} stroke={gold} strokeWidth="0.95" />
        <circle cx="43.5" cy="34.5" r="1.45" fill={goldBright} />
        <circle cx="50" cy="34" r="1.75" fill="#fbf6ea" stroke={gold} strokeWidth="0.7" />
        <circle cx="56.5" cy="34.5" r="1.45" fill={goldBright} />
        {/* 冕旒珠串（极简对称） */}
        <path
          d="M40.5 24 L59.5 24"
          stroke={gold}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="42" cy="26.8" r="1.05" fill={goldBright} />
        <circle cx="58" cy="26.8" r="1.05" fill={goldBright} />
        {/* 礼仪御器：鎏金剑 / 鎏金钺 */}
        {isAxe ? (
          <g>
            <line x1="69.5" y1="69" x2="69.5" y2="22" stroke={gold} strokeWidth="2.1" strokeLinecap="round" />
            <path
              d="M69.5 24 C74.5 25 76 31.5 74.2 37.5 L69.5 35 Z"
              fill={jade}
              stroke={goldBright}
              strokeWidth="1.05"
              strokeLinejoin="round"
            />
          </g>
        ) : (
          <g>
            <line x1="69.5" y1="69" x2="69.5" y2="21" stroke={ink} strokeWidth="2.4" strokeLinecap="round" />
            <line x1="69.5" y1="69" x2="69.5" y2="21" stroke="#f5edd8" strokeWidth="1.1" strokeLinecap="round" />
            <path d="M65 54 L74 54" stroke={goldBright} strokeWidth="2.3" strokeLinecap="round" />
            <circle cx="69.5" cy="54" r="1.5" fill={accent} stroke={goldBright} strokeWidth="0.7" />
          </g>
        )}
        <SuitGlyph suit={suit} x={30} y={24.5} scale={0.58} color={color} />
      </g>
    );
  }

  if (rank === 12) {
    // Q · 凤后：金丝凤冠步摇 + 掐丝宝相海棠礼领 + 翠玉荷瓣 + 宫廷花枝
    return (
      <g>
        {/* 凤袍华裳 */}
        <path
          d="M25 70 L28 49 C34 44.5 41.5 43 50 43 C58.5 43 66 44.5 72 49 L75 70 Z"
          fill={primary}
          stroke={gold}
          strokeWidth="1.2"
        />
        {/* 掐丝宝相莲瓣领（朱砂 / 孔雀绿 / 鎏金交错） */}
        <path
          d="M33 69 C35 56 42 50 50 49 C58 50 65 56 67 69 Z"
          fill={jade}
          stroke={goldBright}
          strokeWidth="1.05"
        />
        <path
          d="M41 70 C42.5 60 46 55.5 50 54.5 C54 55.5 57.5 60 59 70 Z"
          fill={accent}
          stroke={goldBright}
          strokeWidth="1"
        />
        {/* 胸心鎏金莲花蕊 */}
        <path
          d="M50 58 C52.2 61.5 52.8 65.5 50 68.5 C47.2 65.5 47.8 61.5 50 58 Z"
          fill={goldBright}
        />
        {/* 象牙曲领 */}
        <path
          d="M40.5 45 Q50 51 59.5 45 L56.5 41.8 Q50 46.2 43.5 41.8 Z"
          fill="#fbf6ea"
          stroke={gold}
          strokeWidth="0.95"
        />
        {/* 凤冠主冠与左右展翼金羽 */}
        <path
          d="M38 40 C36 33 41 25 50 22 C59 25 64 33 62 40 Z"
          fill={primaryDeep}
          stroke={goldBright}
          strokeWidth="1.2"
        />
        {/* 展翅金凤羽弧线 */}
        <path
          d="M36.5 34.5 C31.5 31.5 30.5 25.5 34 22.5 C35 27 38.5 29 42 30.5"
          fill={jade}
          stroke={goldBright}
          strokeWidth="1.05"
          strokeLinejoin="round"
        />
        <path
          d="M63.5 34.5 C68.5 31.5 69.5 25.5 66 22.5 C65 27 61.5 29 58 30.5"
          fill={jade}
          stroke={goldBright}
          strokeWidth="1.05"
          strokeLinejoin="round"
        />
        {/* 凤冠宝珠与步摇花钿 */}
        <path
          d="M50 18.5 C52.4 22.5 52.6 26.8 50 29.5 C47.4 26.8 47.6 22.5 50 18.5 Z"
          fill={goldBright}
          stroke={gold}
          strokeWidth="0.8"
        />
        <circle cx="50" cy="34.2" r="2.2" fill={red ? '#f8e09e' : '#c83e32'} stroke={goldBright} strokeWidth="0.85" />
        <circle cx="43.5" cy="35.8" r="1.25" fill={goldBright} />
        <circle cx="56.5" cy="35.8" r="1.25" fill={goldBright} />
        {/* 侧畔海棠花枝 */}
        <g>
          <path d="M31 69 C30.5 59 31.5 51 31.5 43" fill="none" stroke={jade} strokeWidth="1.65" strokeLinecap="round" />
          <path d="M31.2 54 C28 52 27.5 49 30.8 49.5" fill={jade} />
          <circle cx="31.5" cy="40.5" r="3.9" fill={red ? '#c93a2e' : '#2b7365'} stroke={goldBright} strokeWidth="0.95" />
          <circle cx="31.5" cy="40.5" r="1.45" fill={goldBright} />
        </g>
        <SuitGlyph suit={suit} x={70} y={24.5} scale={0.58} color={color} />
      </g>
    );
  }

  // J · 御前侍将：鎏金云纹战盔 + 掐丝菱甲护胸 + 方天画戟尖
  return (
    <g>
      {/* 侍将战袍与护肩 */}
      <path
        d="M25.5 70 L28 49 C34 44.5 42 43.2 50 43.2 C58 43.2 66 44.5 72 49 L74.5 70 Z"
        fill={primaryDeep}
        stroke={gold}
        strokeWidth="1.2"
      />
      {/* 掐丝菱格护心镜 */}
      <path
        d="M37.5 70 L40.5 48 L59.5 48 L62.5 70 Z"
        fill={primary}
        stroke={goldBright}
        strokeWidth="1.05"
      />
      <path
        d="M50 51.5 L57.5 60.5 L50 69 L42.5 60.5 Z"
        fill={jade}
        stroke={goldBright}
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <circle cx="50" cy="60.5" r="2.2" fill={goldBright} />
      {/* 交叉金丝甲带 */}
      <path
        d="M31 54 L43 60.5 M69 54 L57 60.5"
        stroke={goldBright}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      {/* 象牙立领 */}
      <path
        d="M41 45 L50 50.5 L59 45 L56.5 42 L43.5 42 Z"
        fill="#fbf6ea"
        stroke={gold}
        strokeWidth="0.95"
      />
      {/* 鎏金云纹战盔 */}
      <path
        d="M37.5 40 C37.5 30 42.5 23.5 50 22 C57.5 23.5 62.5 30 62.5 40 Z"
        fill={primary}
        stroke={goldBright}
        strokeWidth="1.2"
      />
      {/* 盔檐金丝云弧 */}
      <path
        d="M36 39.5 Q50 35 64 39.5"
        fill="none"
        stroke={goldBright}
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      {/* 盔顶红缨 / 飘羽 */}
      <path
        d="M50 22 C53 17 59.5 17 63.5 21.5 C58.5 21.5 54.8 23 52 25.5 Z"
        fill={red ? '#c93a2e' : jade}
        stroke={goldBright}
        strokeWidth="0.85"
        strokeLinejoin="round"
      />
      <circle cx="50" cy="22.5" r="2.1" fill={goldBright} stroke={gold} strokeWidth="0.8" />
      <path d="M50 26 L50 35.5" stroke={goldBright} strokeWidth="1.2" strokeLinecap="round" />
      {/* 鎏金方天画戟 */}
      <g>
        <line x1="30.5" y1="69" x2="30.5" y2="20.5" stroke={gold} strokeWidth="2.1" strokeLinecap="round" />
        <path
          d="M30.5 18.5 L34.2 26.5 L30.5 32.5 L26.8 26.5 Z"
          fill="#edf2f7"
          stroke={ink}
          strokeWidth="0.9"
          strokeLinejoin="round"
        />
        <path
          d="M30.5 25 C35 24 37.2 27.5 35.5 32 C34.2 29.5 32.5 28.5 30.5 28.5"
          fill={goldBright}
          stroke={gold}
          strokeWidth="0.75"
        />
      </g>
      <SuitGlyph suit={suit} x={70} y={24.5} scale={0.58} color={color} />
    </g>
  );
}

/**
 * 皇家龙凤黑金开光大小王（参照 Refs/3a89da37ce807fba6791af56758ca4d3.jpg 的海棠拱形黑漆开光 + 细金丝浮雕）：
 * - 大王：黑金开光彩绘盘龙戏珠（鎏金龙身 + 朱砂龙脊火珠 + 宝石蓝/孔雀绿海水祥云）+ 红色窄款 JOCKER
 * - 小王：单色水墨/素银展翅凤凰（长翎凤尾 + 展翼羽鳞 + 祥云海水，严守单色规范）+ 黑色窄款 JOCKER
 */
function JokerArt({ isBig }: { isBig: boolean }) {
  const main = isBig ? '#b82c22' : '#181a1f';
  const wire = isBig ? '#d8a642' : '#525760';
  const wireBright = isBig ? '#f6de94' : '#e4e6eb';
  const wireMid = isBig ? '#c48d2d' : '#9aa0aa';
  const panelFill = isBig ? '#100e0d' : '#181a1e';
  const seaBlue = '#214b7a';
  const seaJade = '#2b7365';

  return (
    <g>
      {/* 外侧极细安全框（连续超椭圆圆角，两侧为小牌角标预留充裕留白） */}
      <path
        d={squircleRectPath(25.2, 15.5, 49.6, 109, 3.8)}
        fill={isBig ? '#fffcf6' : '#fafafa'}
        stroke={wire}
        strokeWidth="1.15"
        opacity="0.85"
      />

      {/* 参照参考图的海棠拱形黑漆开光底盘 */}
      <path
        d="M35 19.5 L65 19.5 C66 23.2 69 25.5 73 26.2 L73 94.5 C69 95.2 66 97.5 65 101.2 L35 101.2 C34 97.5 31 95.2 27 94.5 L27 26.2 C31 25.5 34 23.2 35 19.5 Z"
        fill={panelFill}
        stroke={wire}
        strokeWidth="1.25"
      />

      {isBig ? (
        /* 大王：彩绘黑金盘龙（龙首昂扬 + 盘旋金龙身 + 朱砂火珠 + 矿彩海水祥云） */
        <g>
          {/* 底部矿彩海水江崖波纹 */}
          <path
            d="M28.5 92.5 Q36 86.5 43.5 92.5 T58.5 92.5 T71.5 92.5 L71.5 95.5 C68 96 65.5 98 64.5 100 L35.5 100 C34.5 98 32 96 28.5 95.5 Z"
            fill={seaBlue}
            opacity="0.82"
          />
          <path
            d="M29.5 91 Q36 86 42.5 91 T55.5 91 T70.5 91"
            fill="none"
            stroke={wireBright}
            strokeWidth="0.95"
            opacity="0.8"
          />
          <path
            d="M32 95.5 Q38.5 91.5 45 95.5 T58 95.5 T69 95.5"
            fill="none"
            stroke={seaJade}
            strokeWidth="1.1"
          />
          {/* 祥云点缀（左上孔雀绿 / 右中宝石蓝） */}
          <path
            d="M30 34 C33 30.5 38 31 39.5 34 C41.5 34.5 41.5 37.5 38.5 38.2 C35 39 30.5 37.5 30 34 Z"
            fill={seaJade}
            stroke={wireBright}
            strokeWidth="0.7"
          />
          <path
            d="M59 64 C61.5 61.5 66 62 67.5 64.5 C69.5 65 69.5 67.8 66.5 68.4 C63.5 69 59.5 67.5 59 64 Z"
            fill={seaBlue}
            stroke={wireBright}
            strokeWidth="0.7"
          />
          {/* 盘旋苍龙主躯干（双层鎏金龙身 + 朱砂背鳍） */}
          <path
            d="M36 84 C30 76 34 65 46 62 C59 58.5 65 51 60 41 C56 33 45 31 38 37 C33 41.5 35.5 48.5 42.5 49.5 C47.5 50.2 51.5 47.5 52.5 43.5"
            fill="none"
            stroke={wireBright}
            strokeWidth="4.4"
            strokeLinecap="round"
          />
          <path
            d="M36 84 C30 76 34 65 46 62 C59 58.5 65 51 60 41 C56 33 45 31 38 37 C33 41.5 35.5 48.5 42.5 49.5 C47.5 50.2 51.5 47.5 52.5 43.5"
            fill="none"
            stroke={main}
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeDasharray="3.2 2.2"
          />
          {/* 龙爪与龙尾金丝 */}
          <path
            d="M42 63 L37 67 M44 64 L41 69 M58 52 L64 54 M36 84 C39 87 44 87 48 84"
            fill="none"
            stroke={wireBright}
            strokeWidth="1.25"
            strokeLinecap="round"
          />
          {/* 威严龙首（龙角、龙鬃、张口戏珠） */}
          <path
            d="M49 38.5 L53 33.5 L57.5 34.8 L61 38.5 L58.5 42.5 L53.5 43.5 L49.5 41.2 Z"
            fill={wireBright}
            stroke={main}
            strokeWidth="0.7"
            strokeLinejoin="round"
          />
          {/* 龙角与龙须 */}
          <path
            d="M52 34 L48.5 27.5 M55 34.5 L55.5 27.5 M60.5 39.5 C64.5 38 67 40 68 42.5"
            fill="none"
            stroke={wireBright}
            strokeWidth="1.1"
            strokeLinecap="round"
          />
          <circle cx="55.5" cy="38.2" r="1.05" fill="#100e0d" />
          {/* 朱砂金边烈焰火珠 */}
          <circle cx="49.5" cy="72.5" r="4.8" fill={main} stroke={wireBright} strokeWidth="1.25" />
          <path
            d="M49.5 64.5 C51.2 67 51.2 68.5 49.5 70 C47.8 68.5 47.8 67 49.5 64.5 Z"
            fill={wireBright}
          />
          <circle cx="48.4" cy="71.4" r="1.35" fill="#fff7d6" />
        </g>
      ) : (
        /* 小王：单色素银/墨灰展翅金凤（忠实呼应参考图 3a89da37ce807fba6791af56758ca4d3.jpg 的长翎飞凤构图） */
        <g>
          {/* 底部水墨海水纹 */}
          <path
            d="M29.5 92 Q36.5 87 43.5 92 T57.5 92 T70.5 92"
            fill="none"
            stroke={wireMid}
            strokeWidth="1"
            opacity="0.85"
          />
          <path
            d="M32 96 Q39 92 46 96 T60 96 T68.5 96"
            fill="none"
            stroke={wireBright}
            strokeWidth="0.75"
            opacity="0.6"
          />
          {/* 长翎华丽凤尾（自左下盘绕向上舒展至顶部，呼应参考图特征） */}
          <path
            d="M45 73 C34 65 30 50 34 37 C37 28 45 24 53 25 C47 29 42 35 40 44 C38 52 40 60 47 67"
            fill="none"
            stroke={wireBright}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d="M46 69 C37 61 36 48 42 39 C47 32 56 31 64 36 C56 36.5 50 39 46.5 46 C43.5 52 44 59 48.5 64"
            fill="none"
            stroke={wireMid}
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          {/* 凤尾羽眼 */}
          <ellipse cx="52.5" cy="25.5" rx="3.4" ry="2.1" transform="rotate(-18 52.5 25.5)" fill={wireBright} stroke={panelFill} strokeWidth="0.7" />
          <circle cx="52.8" cy="25.4" r="1" fill={panelFill} />
          <ellipse cx="63.5" cy="36" rx="3.1" ry="1.8" transform="rotate(14 63.5 36)" fill={wireBright} stroke={panelFill} strokeWidth="0.7" />
          <circle cx="63.8" cy="36" r="0.9" fill={panelFill} />
          {/* 凤身与展开双翼 */}
          <path
            d="M44 71 C46 64 52 60 58 62 C61.5 63.2 62.5 67 60 71 C56 75.5 48.5 76.5 44 71 Z"
            fill={wireBright}
            stroke={panelFill}
            strokeWidth="0.7"
          />
          {/* 上扬右翼 */}
          <path
            d="M52 62 C52 53 55 46 60.5 43.5 C59.5 50 58.5 55.5 56.5 61.5 Z"
            fill={wireBright}
            stroke={panelFill}
            strokeWidth="0.65"
            strokeLinejoin="round"
          />
          {/* 舒展左翼 */}
          <path
            d="M47 72 C40 74.5 34.5 78.5 31.5 82.5 C37.5 82 43.5 79.5 49 75.5 Z"
            fill={wireMid}
            stroke={wireBright}
            strokeWidth="0.6"
            strokeLinejoin="round"
          />
          {/* 昂首凤颈、凤首与冠羽 */}
          <path
            d="M57 65 C61 61 62 56.5 61 52.5 C63 51.5 65.5 51.8 68 53 C65.8 54 64.5 55.5 63.5 58 C62.5 62 60.5 66 57.5 68 Z"
            fill={wireBright}
          />
          {/* 凤冠翎毛 */}
          <path
            d="M61.5 52 C61.5 48.5 64 47 66 48.5 M60.5 52.5 C58 50.5 56.5 51.5 56 53.5"
            fill="none"
            stroke={wireBright}
            strokeWidth="1.05"
            strokeLinecap="round"
          />
          <circle cx="63.2" cy="53.2" r="0.8" fill={panelFill} />
          {/* 素雅单色祥云 */}
          <path
            d="M47 46.5 C49.5 44.5 53 45 54 47 C55.2 47.4 55 49.5 52.8 50 C50.2 50.4 47.2 49.2 47 46.5 Z"
            fill="none"
            stroke={wireMid}
            strokeWidth="0.85"
          />
          <path
            d="M58 76 C60.5 74 64.5 74.5 65.8 76.8 C67 77.2 66.8 79.4 64.5 79.8 C61.8 80.2 58.2 78.8 58 76 Z"
            fill="none"
            stroke={wireMid}
            strokeWidth="0.85"
          />
        </g>
      )}

      {/* 底部英文徽记（无衬线窄款字体，大王朱红 / 小王墨黑，无中文） */}
      <text
        x="50"
        y="115.5"
        textAnchor="middle"
        fontSize="11.5"
        fontWeight="700"
        letterSpacing="1.35"
        fontStretch="condensed"
        fontFamily='"DIN Condensed", "Avenir Next Condensed", "Helvetica Neue Condensed Bold", "Arial Narrow", "Roboto Condensed", sans-serif'
        fill={main}
      >
        JOCKER
      </text>
    </g>
  );
}

/** 皇家掐丝团纹 A♠ 华丽大黑桃 */
function AceOfSpadesArt({ color }: { color: string }) {
  return (
    <g>
      <circle cx="50" cy="69" r="26.5" fill="none" stroke="#c89632" strokeWidth="1.1" opacity="0.58" />
      <circle cx="50" cy="69" r="22.8" fill="none" stroke="#18212b" strokeWidth="0.95" strokeDasharray="2.8 2.4" opacity="0.45" />
      {/* 四向金丝宝相微点 */}
      <path d="M50 39.5 L51.6 42.5 L50 45.5 L48.4 42.5 Z" fill="#c89632" opacity="0.8" />
      <path d="M50 92.5 L51.6 95.5 L50 98.5 L48.4 95.5 Z" fill="#c89632" opacity="0.8" />
      <SuitGlyph suit={0} x={50} y={69} scale={3.05} color={color} />
      <path
        d="M50 46.5 C53.2 55.8 61.2 60.5 61.2 69 C61.2 74 56 76 52 74.8 L50 69 L48 74.8 C44 76 38.8 74 38.8 69 C38.8 60.5 46.8 55.8 50 46.5 Z"
        fill="none"
        stroke="#f3d888"
        strokeWidth="0.95"
        opacity="0.55"
      />
      <path d="M40 102 L60 102" stroke="#c89632" strokeWidth="1.8" strokeLinecap="round" opacity="0.82" />
    </g>
  );
}

export function CardArtwork({
  cardId,
  rank,
  suit,
  color,
}: {
  cardId: CardId;
  rank: Rank;
  suit: Suit;
  color: string;
}) {
  if (rank >= 15) return <JokerArt isBig={rank === 16} />;
  if (rank === 14) {
    if (suit === 0) return <AceOfSpadesArt color={color} />;
    return <SuitGlyph suit={suit} x={50} y={70} scale={2.6} color={color} />;
  }
  if (rank === 11 || rank === 12 || rank === 13) {
    const clipId = `court-clip-${cardId}`;
    return (
      <g>
        <path d={squircleRectPath(26.5, 16, 47, 108, 3)} fill="#fffdf8" stroke="#c89632" strokeWidth="1.35" />
        <path d={squircleRectPath(28.5, 18.2, 43, 103.6, 1.8)} fill="none" stroke="#c89632" strokeWidth="0.55" opacity="0.48" />
        <clipPath id={clipId}>
          <path d={squircleRectPath(27.5, 17.2, 45, 105.6, 1.6)} />
        </clipPath>
        <g clipPath={`url(#${clipId})`}>
          <g transform="translate(50 70) scale(0.8 1) translate(-50 -70)">
            <CourtHalf rank={rank} suit={suit} color={color} />
            <g transform="rotate(180 50 70)">
              <CourtHalf rank={rank} suit={suit} color={color} />
            </g>
          </g>
          <line x1="27.8" y1="70" x2="72.2" y2="70" stroke="#c89632" strokeWidth="1.05" opacity="0.72" />
          <path d="M50 67.6 L52.4 70 L50 72.4 L47.6 70 Z" fill="#ebd07e" stroke="#c89632" strokeWidth="0.65" />
        </g>
      </g>
    );
  }
  const pips = PIP_LAYOUTS[rank] ?? [];
  const pipScale = rank >= 9 ? 0.84 : 0.88;
  return (
    <g>
      <g className="pcard-pips-full">
        {pips.map(([x, y, flip], i) => (
          <SuitGlyph key={i} suit={suit} x={x} y={y} scale={pipScale} flip={flip} color={color} />
        ))}
      </g>
      <g className="pcard-pips-compact">
        <SuitGlyph suit={suit} x={50} y={76} scale={2.4} color={color} />
      </g>
    </g>
  );
}

export const PlayingCard = memo(function PlayingCard({
  cardId,
  levelRank,
  size = 'md',
  selected = false,
  dimmed = false,
  highlight = false,
  wildAs,
  interactive = false,
  className = '',
  onCardPointerDown,
  onCardPointerEnter,
  onCardDoubleClick,
}: PlayingCardProps) {
  if (cardId < 0) {
    return <CardBack size={size} className={className} />;
  }

  const rank = cardRank(cardId);
  const suit = cardSuit(cardId);
  const joker = isJoker(cardId);
  const isBig = rank === 16;
  const red = joker ? isBig : isRedSuit(suit);
  const color = joker ? (isBig ? '#c6241a' : '#16181d') : red ? '#c6241a' : '#18212b';
  const isLevel = !joker && rank === levelRank;
  const wild = isWildcard(cardId, levelRank);
  const rankStr = joker ? 'J\nO\nC\nK\nE\nR' : RANK_LABEL[rank];
  const isTen = !joker && rank === 10;
  const suitOpticalBoost = !joker && (suit === 0 || suit === 3);

  const cls = [
    'pcard',
    `is-${size}`,
    red ? 'is-red' : 'is-black',
    joker ? (isBig ? 'is-big-joker' : 'is-small-joker') : '',
    isLevel ? 'is-level' : '',
    wild ? 'is-wild' : '',
    selected ? 'is-selected' : '',
    dimmed ? 'is-dimmed' : '',
    highlight ? 'is-highlight' : '',
    interactive ? 'is-interactive' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={cls}
      data-card-id={cardId}
      onPointerDown={onCardPointerDown ? (e) => onCardPointerDown(cardId, e) : undefined}
      onPointerEnter={onCardPointerEnter ? () => onCardPointerEnter(cardId) : undefined}
      onDoubleClick={onCardDoubleClick ? () => onCardDoubleClick(cardId) : undefined}
    >
      {/* 左上标准角标 */}
      <div className="pcard-corner is-tl">
        <span className={`pcard-rank${isTen ? ' is-ten' : ''}`}>{rankStr}</span>
        {!joker ? (
          <span className={`pcard-suit${suitOpticalBoost ? ' is-optical-boost' : ''}`}>
            <SuitIcon suit={suit} />
          </span>
        ) : null}
      </div>

      {/* 右下倒置角标（仅大/中/小牌展示，微型结算牌保持简洁） */}
      {size !== 'xs' ? (
        <div className="pcard-corner is-br" aria-hidden="true">
          <span className={`pcard-rank${isTen ? ' is-ten' : ''}`}>{rankStr}</span>
          {!joker ? (
            <span className={`pcard-suit${suitOpticalBoost ? ' is-optical-boost' : ''}`}>
              <SuitIcon suit={suit} />
            </span>
          ) : null}
        </div>
      ) : null}

      {wild ? <span className="pcard-wild-seal">配</span> : isLevel ? <span className="pcard-level-dot" /> : null}

      {/* 中央真实扑克图案（默认走 60 格静态拼版合图零矢量开销，?vector=1 可切回实时 SVG 母版） */}
      {size === 'xs' ? (
        <div className="pcard-center" aria-hidden="true">
          <span className="pcard-big-suit">
            {joker ? (
              <svg className="suit-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
                <path
                  d="M10 2.2 L12.4 7.1 L17.8 7.8 L13.8 11.6 L14.8 17 L10 14.3 L5.2 17 L6.2 11.6 L2.2 7.8 L7.6 7.1 Z"
                  fill={isBig ? 'currentColor' : 'none'}
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <SuitIcon suit={suit} />
            )}
          </span>
        </div>
      ) : isVectorArtMode() ? (
        <svg className="pcard-art" viewBox="0 0 100 140" aria-hidden="true">
          <CardArtwork cardId={cardId} rank={rank} suit={suit} color={color} />
        </svg>
      ) : rank >= 2 && rank <= 10 ? (
        (() => {
          const fullCell = fullCardArtCell(rank, suit);
          const compactCell = compactSuitArtCell(suit);
          return (
            <>
              <span
                className="pcard-art pcard-art-sprite pcard-pips-full"
                style={{ '--art-col': fullCell.col, '--art-row': fullCell.row } as React.CSSProperties}
                aria-hidden="true"
              />
              <span
                className="pcard-art pcard-art-sprite pcard-pips-compact"
                style={{ '--art-col': compactCell.col, '--art-row': compactCell.row } as React.CSSProperties}
                aria-hidden="true"
              />
            </>
          );
        })()
      ) : (
        (() => {
          const fullCell = fullCardArtCell(rank, suit);
          return (
            <span
              className="pcard-art pcard-art-sprite"
              style={{ '--art-col': fullCell.col, '--art-row': fullCell.row } as React.CSSProperties}
              aria-hidden="true"
            />
          );
        })()
      )}

      {wildAs ? (
        <span className="pcard-wild-as">
          <SuitIcon suit={wildAs.asSuit} className="suit-svg-icon is-inline" />
          {RANK_LABEL[wildAs.asRank]}
        </span>
      ) : null}
    </div>
  );
});

export const CardBack = memo(function CardBack({
  size = 'sm',
  className = '',
}: {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}) {
  return (
    <div className={`pcard-back is-${size} ${className}`.trim()} aria-hidden="true">
      <div className="pcard-back-inner" />
    </div>
  );
});
