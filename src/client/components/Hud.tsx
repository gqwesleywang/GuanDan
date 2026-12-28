/**
 * 牌桌 HUD 与桌面出牌区（V2 玉眉菱钉翠玉鎏金风格）：
 * - 零多余副标题：用同色队标（鎏金己方 vs 碧青对方）、皇冠主级标、报牌警戒色直接传达局势
 * - 始终按 mySeat 旋转四边：下=本家、上=队友、左=上家、右=下家
 */

import { memo, useEffect, useRef, useState } from 'react';
import { ALL_SEATS, teamOf } from '../../engine/cards.ts';
import { PLACE_LABEL, RANK_LABEL, formatComboBadge } from '../../engine/config.ts';
import type { Combo, GameState, Seat, WildBinding } from '../../engine/types.ts';
import type { HandLayoutMode } from '../store.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { CardBack, PlayingCard, SuitIcon } from './PlayingCard.tsx';

type HudIconName = 'sound' | 'mute' | 'fsEnter' | 'fsExit' | 'settings' | 'menu' | 'close' | 'back';

/** 跨平台单色极简矢量图标（杜绝各系统彩色 Emoji 风格不一与基线漂移） */
const HudIcon = memo(function HudIcon({ name }: { name: HudIconName }) {
  switch (name) {
    case 'sound':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M3.5 7.5 H6.8 L11 4 V16 L6.8 12.5 H3.5 Z" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
          <path d="M13.8 7.2 C15.2 8.6 15.2 11.4 13.8 12.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M16.1 4.9 C18.5 7.6 18.5 12.4 16.1 15.1" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'mute':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M3.5 7.5 H6.8 L11 4 V16 L6.8 12.5 H3.5 Z" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
          <path d="M14 7.5 L18 12.5 M18 7.5 L14 12.5" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
        </svg>
      );
    case 'fsEnter':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M3.5 7.5 V3.5 H7.5 M12.5 3.5 H16.5 V7.5 M16.5 12.5 V16.5 H12.5 M7.5 16.5 H3.5 V12.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'fsExit':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M7.5 3.5 V7.5 H3.5 M16.5 7.5 H12.5 V3.5 M12.5 16.5 V12.5 H16.5 M3.5 12.5 H7.5 V16.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'settings':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="2.8" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M10 2.6 V4.6 M10 15.4 V17.4 M2.6 10 H4.6 M15.4 10 H17.4 M4.8 4.8 L6.2 6.2 M13.8 13.8 L15.2 15.2 M15.2 4.8 L13.8 6.2 M6.2 13.8 L4.8 15.2" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
        </svg>
      );
    case 'menu':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M3.5 5.5 H16.5 M3.5 10 H16.5 M3.5 14.5 H16.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'close':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M5 5 L15 15 M15 5 L5 15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'back':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M8 5 L3.5 9.5 L8 14 M4 9.5 H13.5 C15.4 9.5 16.5 10.7 16.5 12.5 V15" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
});

type LevelTipKey = 'ally' | 'opp' | 'wild' | 'round' | 'room';

function relSeat(seat: Seat, mySeat: Seat): 0 | 1 | 2 | 3 {
  return (((seat - mySeat) + 4) % 4) as 0 | 1 | 2 | 3;
}

const DEFAULT_SEAT_LABELS = ['本家', '下家', '队友', '上家'] as const;

/** 海棠开光掐丝珐琅纹章（黑漆底 + 双层鎏金海棠丝 + 己方朱砂孔雀绿 / 敌方青金石松绿 + 金丝宝相浮雕） */
const QuatrefoilCrest = memo(function QuatrefoilCrest({ isAlly, seat }: { isAlly: boolean; seat: Seat }) {
  const gradId = `qf-gold-${seat}`;
  const enamelId = `qf-enamel-${seat}`;
  const jewelId = `qf-jewel-${seat}`;
  return (
    <svg className={`seat-crest ${isAlly ? 'is-ally' : 'is-opp'}`} viewBox="0 0 64 56" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fff0c0" />
          <stop offset="46%" stopColor="#dfa94f" />
          <stop offset="100%" stopColor="#9c6c22" />
        </linearGradient>
        <radialGradient id={enamelId} cx="50%" cy="50%" r="58%">
          {isAlly ? (
            <>
              <stop offset="0%" stopColor="#b8382c" />
              <stop offset="68%" stopColor="#691f18" />
              <stop offset="100%" stopColor="#2c0d0a" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#2c5d99" />
              <stop offset="68%" stopColor="#17335e" />
              <stop offset="100%" stopColor="#0a162b" />
            </>
          )}
        </radialGradient>
        <radialGradient id={jewelId} cx="50%" cy="40%" r="60%">
          {isAlly ? (
            <>
              <stop offset="0%" stopColor="#3b8d7b" />
              <stop offset="100%" stopColor="#1b4940" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#35808c" />
              <stop offset="100%" stopColor="#163e47" />
            </>
          )}
        </radialGradient>
      </defs>
      {/* 四瓣海棠外金框 */}
      <path
        d="M32 3 C41 3 47 8.5 48.5 14.5 C55.5 15.5 61 21 61 28 C61 35 55.5 40.5 48.5 41.5 C47 47.5 41 53 32 53 C23 53 17 47.5 15.5 41.5 C8.5 40.5 3 35 3 28 C3 21 8.5 15.5 15.5 14.5 C17 8.5 23 3 32 3 Z"
        fill="#0b0a0a"
        stroke={`url(#${gradId})`}
        strokeWidth="2.4"
      />
      {/* 内凹双金细线 */}
      <path
        d="M32 6.8 C39.2 6.8 44 11.2 45.4 16.5 C51.6 17.5 56.6 22 56.6 28 C56.6 34 51.6 38.5 45.4 39.5 C44 44.8 39.2 49.2 32 49.2 C24.8 49.2 20 44.8 18.6 39.5 C12.4 38.5 7.4 34 7.4 28 C7.4 22 12.4 17.5 18.6 16.5 C20 11.2 24.8 6.8 32 6.8 Z"
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth="0.9"
        opacity="0.76"
      />
      {/* 左右主矿彩珐琅月牙翼瓣 */}
      <path
        d="M18.2 18.6 C12.8 19.6 9.2 23.4 9.2 28 C9.2 32.6 12.8 36.4 18.2 37.4 C15.2 34.4 14.4 31.4 14.4 28 C14.4 24.6 15.2 21.6 18.2 18.6 Z"
        fill={`url(#${enamelId})`}
      />
      <path
        d="M45.8 18.6 C51.2 19.6 54.8 23.4 54.8 28 C54.8 32.6 51.2 36.4 45.8 37.4 C48.8 34.4 49.6 31.4 49.6 28 C49.6 24.6 48.8 21.6 45.8 18.6 Z"
        fill={`url(#${enamelId})`}
      />
      {/* 上下微翠点彩（掐丝冷暖点睛，极克制） */}
      <path
        d="M27.5 11.5 C30 9.8 34 9.8 36.5 11.5 C34.6 13.6 29.4 13.6 27.5 11.5 Z"
        fill={`url(#${jewelId})`}
        stroke={`url(#${gradId})`}
        strokeWidth="0.55"
      />
      <path
        d="M27.5 44.5 C30 46.2 34 46.2 36.5 44.5 C34.6 42.4 29.4 42.4 27.5 44.5 Z"
        fill={`url(#${jewelId})`}
        stroke={`url(#${gradId})`}
        strokeWidth="0.55"
      />
      {/* 中心鎏金宝相缠枝浮雕 */}
      <g fill={`url(#${gradId})`} stroke="#0b0a0a" strokeWidth="0.45" strokeLinejoin="round">
        <path d="M32 14.5 C34.6 16 35.2 19.4 33 22 C36.2 20.2 40 20.2 42.6 22.4 C39.8 24.4 37.8 27 36.6 29.6 C40 28.6 43.8 29.5 46 32 C42.4 34.2 38 34.6 34.4 33.2 C35.6 36.2 34.4 40 31.4 42 C30.4 39 30.8 36 32 33.6 C28.4 35.2 24 35 20.4 33 C23.2 30.4 25.6 29 28.4 28.4 C24.8 27.6 21.6 25.6 20.2 22.4 C24.2 21.2 28 22 30.6 24.2 C29.4 21 29.8 17 32 14.5 Z" />
        <circle cx="32" cy="28" r="2.2" fill={`url(#${enamelId})`} stroke={`url(#${gradId})`} strokeWidth="0.7" />
      </g>
    </svg>
  );
});

const ComboFan = memo(function ComboFan({
  combo,
  levelRank,
}: {
  combo: Combo;
  levelRank: GameState['levelRank'];
}) {
  const wildMap = new Map<number, WildBinding>();
  for (const wb of combo.wildBindings) wildMap.set(wb.cardId, wb);
  const showTag = combo.length >= 4 || combo.bombTier > 0;

  return (
    <div className={`played-combo${combo.bombTier > 0 ? ' is-bomb' : ''}`}>
      <div className="played-cards-row">
        {combo.displayOrder.map((id) => (
          <PlayingCard
            key={id}
            cardId={id}
            levelRank={levelRank}
            size="sm"
            wildAs={wildMap.get(id)}
          />
        ))}
      </div>
      {showTag ? <span className="played-combo-tag">{formatComboBadge(combo)}</span> : null}
    </div>
  );
});

interface HudProps {
  state: GameState;
  mySeat: Seat;
  seatNames?: readonly string[];
  seatOffline?: readonly boolean[];
  seatTrustee?: readonly boolean[];
  countdownSec: number | null;
  muted: boolean;
  fullscreen: boolean;
  layoutMode: HandLayoutMode;
  roomCode?: string | null;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onToggleLayout: () => void;
  onOpenLeaderboard: () => void;
  onOpenRules: () => void;
  onOpenSettings: () => void;
  onExitToLobby: () => void;
}

export const Hud = memo(function Hud({
  state,
  mySeat,
  seatNames,
  seatOffline,
  seatTrustee,
  countdownSec,
  muted,
  fullscreen,
  layoutMode,
  roomCode,
  onToggleMute,
  onToggleFullscreen,
  onToggleLayout,
  onOpenLeaderboard,
  onOpenRules,
  onOpenSettings,
  onExitToLobby,
}: HudProps) {
  const [openTip, setOpenTip] = useState<LevelTipKey | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openTip && !menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (openTip && pillRef.current && !pillRef.current.contains(target)) {
        setOpenTip(null);
      }
      if (menuOpen && menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenTip(null);
        setMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openTip, menuOpen]);

  const toggleTip = (key: LevelTipKey) => {
    setOpenTip((prev) => (prev === key ? null : key));
  };

  const myTeam = teamOf(mySeat);
  const oppTeam = (1 - myTeam) as 0 | 1;
  const myLevel = state.teamLevels[myTeam];
  const oppLevel = state.teamLevels[oppTeam];
  const myDeclaring = state.declarerTeam === myTeam;
  const myAFail = state.aFailCounts[myTeam];
  const oppAFail = state.aFailCounts[oppTeam];

  const allyTip = `己方当前打 ${RANK_LABEL[myLevel]}${myDeclaring ? '（本副主级，级牌更大）' : ''}${
    myLevel === 14 && myAFail > 0 ? `；过A第${myAFail + 1}次` : ''
  }`;
  const oppTip = `对方当前打 ${RANK_LABEL[oppLevel]}${!myDeclaring ? '（本副主级，级牌更大）' : ''}${
    oppLevel === 14 && oppAFail > 0 ? `；过A第${oppAFail + 1}次` : ''
  }`;
  const wildTip = `逢人配：红桃 ${RANK_LABEL[state.levelRank]} 为百搭牌，可任意替代非大小王的牌`;
  const roundTip =
    state.config.mode === 'fastFour'
      ? `快四赛制：当前第 ${state.round} 副，共 ${state.config.maxRounds} 副`
      : `当前进行至第 ${state.round} 副，先过A者胜`;
  const roomTip = roomCode ? `联机房间号 ${roomCode}，好友输入此号即可入座` : '';

  const pendingActor: Seat | null =
    state.phase === 'tribute' && state.tribute
      ? (state.tribute.pendingTribute[0] ?? null)
      : state.phase === 'returnTribute' && state.tribute
        ? (state.tribute.pendingReturn[0] ?? null)
        : state.phase === 'playing'
          ? state.turn
          : null;

  return (
    <>
      {/* 顶部控制条：左上角横版融合招牌+计分铭板，右上角桌面展开 / 小屏全折叠 */}
      <header className="stage-top">
        <div className="top-left">
          <div className="level-pill is-unified" data-testid="level-pill" ref={pillRef}>
            <span className="level-pill-cloud" aria-hidden="true" />
            <span className="braid-rail" aria-hidden="true" />

            <div className="lvl-brand-zone">
              <BrandLogo className="brand-logo-svg" />
            </div>

            <span className="lvl-zone-divider" aria-hidden="true" />

            <div className="lvl-score-zone">
              <button
                type="button"
                className={`lvl-side is-ally lvl-tip-trigger${myDeclaring ? ' is-declarer' : ''}${openTip === 'ally' ? ' is-tip-open' : ''}`}
                aria-expanded={openTip === 'ally'}
                onClick={() => toggleTip('ally')}
              >
                <i className="lvl-dot" />
                <em className="lvl-label">己</em>
                <strong className="lvl-val">
                  {RANK_LABEL[myLevel]}
                  {myLevel === 14 && myAFail > 0 ? <sup>·{myAFail + 1}</sup> : null}
                </strong>
                <span className="lvl-tooltip" role="tooltip">
                  {allyTip}
                </span>
              </button>

              <span className="lvl-sep" aria-hidden="true" />

              <button
                type="button"
                className={`lvl-side is-opp lvl-tip-trigger${!myDeclaring ? ' is-declarer' : ''}${openTip === 'opp' ? ' is-tip-open' : ''}`}
                aria-expanded={openTip === 'opp'}
                onClick={() => toggleTip('opp')}
              >
                <i className="lvl-dot" />
                <em className="lvl-label">敌</em>
                <strong className="lvl-val">
                  {RANK_LABEL[oppLevel]}
                  {oppLevel === 14 && oppAFail > 0 ? <sup>·{oppAFail + 1}</sup> : null}
                </strong>
                <span className="lvl-tooltip" role="tooltip">
                  {oppTip}
                </span>
              </button>

              <span className="lvl-sep" aria-hidden="true" />

              <button
                type="button"
                className={`lvl-wild-chip lvl-tip-trigger${openTip === 'wild' ? ' is-tip-open' : ''}`}
                aria-expanded={openTip === 'wild'}
                onClick={() => toggleTip('wild')}
              >
                <span className="lvl-wild-heart">
                  <SuitIcon suit={1} />
                </span>
                <span className="lvl-wild-rank">{RANK_LABEL[state.levelRank]}</span>
                <span className="lvl-tooltip" role="tooltip">
                  {wildTip}
                </span>
              </button>
            </div>

            <div className="lvl-meta-zone">
              <button
                type="button"
                className={`lvl-round-chip lvl-tip-trigger${openTip === 'round' ? ' is-tip-open' : ''}`}
                aria-expanded={openTip === 'round'}
                onClick={() => toggleTip('round')}
              >
                {state.config.mode === 'fastFour' ? (
                  <>
                    <span className="lvl-round-num">{state.round}</span>
                    <em className="lvl-round-unit">/{state.config.maxRounds}</em>
                  </>
                ) : (
                  <>
                    <em className="lvl-round-unit">第</em>
                    <span className="lvl-round-num">{state.round}</span>
                    <em className="lvl-round-unit">副</em>
                  </>
                )}
                <span className="lvl-tooltip" role="tooltip">
                  {roundTip}
                </span>
              </button>
              {roomCode ? (
                <button
                  type="button"
                  className={`lvl-room-chip lvl-tip-trigger${openTip === 'room' ? ' is-tip-open' : ''}`}
                  aria-expanded={openTip === 'room'}
                  onClick={() => toggleTip('room')}
                >
                  <span className="lvl-room-hash">#</span>
                  <span className="lvl-room-num">{roomCode}</span>
                  <span className="lvl-tooltip" role="tooltip">
                    {roomTip}
                  </span>
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {/* 桌面端展开按钮组 */}
        <div className="top-actions">
          <button
            type="button"
            className={`icon-btn${muted ? ' is-muted' : ''}`}
            data-testid="btn-mute"
            aria-label={muted ? '开启声音' : '静音'}
            title={muted ? '开启声音' : '静音'}
            onClick={onToggleMute}
          >
            <HudIcon name={muted ? 'mute' : 'sound'} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={fullscreen ? '退出全屏' : '全屏'}
            title={fullscreen ? '退出全屏' : '全屏'}
            onClick={onToggleFullscreen}
          >
            <HudIcon name={fullscreen ? 'fsExit' : 'fsEnter'} />
          </button>
          <button
            type="button"
            className="icon-btn"
            data-testid="btn-leaderboard"
            aria-label="竞技榜"
            title="竞技榜"
            onClick={onOpenLeaderboard}
          >
            榜
          </button>
          <button
            type="button"
            className="icon-btn"
            data-testid="btn-rules"
            aria-label="对局规则"
            title="对局规则"
            onClick={onOpenRules}
          >
            ?
          </button>
          <button
            type="button"
            className="icon-btn"
            data-testid="btn-settings"
            aria-label="设置"
            title="设置"
            onClick={onOpenSettings}
          >
            <HudIcon name="settings" />
          </button>
          <button
            type="button"
            className="icon-btn is-exit"
            data-testid="btn-lobby"
            aria-label="返回大厅"
            title="返回大厅"
            onClick={onExitToLobby}
          >
            大厅
          </button>
        </div>

        {/* 小屏幕右上角全折叠菜单 */}
        <div className="top-menu-compact" ref={menuRef}>
          <button
            type="button"
            className={`icon-btn is-menu-toggle${menuOpen ? ' is-open' : ''}`}
            aria-label="菜单"
            aria-expanded={menuOpen}
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((prev) => !prev);
            }}
          >
            <HudIcon name={menuOpen ? 'close' : 'menu'} />
          </button>
          {menuOpen ? (
            <div
              className="top-menu-popover"
              role="menu"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                role="menuitem"
                className="top-menu-item"
                onClick={() => {
                  onToggleMute();
                  setMenuOpen(false);
                }}
              >
                <span className="top-menu-ico">
                  <HudIcon name={muted ? 'mute' : 'sound'} />
                </span>
                <span>{muted ? '开启声音' : '静音'}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="top-menu-item"
                onClick={() => {
                  onToggleFullscreen();
                  setMenuOpen(false);
                }}
              >
                <span className="top-menu-ico">
                  <HudIcon name={fullscreen ? 'fsExit' : 'fsEnter'} />
                </span>
                <span>{fullscreen ? '退出全屏' : '全屏'}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="top-menu-item"
                data-testid="menu-toggle-layout"
                onClick={() => {
                  onToggleLayout();
                  setMenuOpen(false);
                }}
              >
                <span className="top-menu-ico">⊞</span>
                <span>{layoutMode === 'columns' ? '切为横排' : '切为竖叠理牌'}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="top-menu-item"
                onClick={() => {
                  onOpenLeaderboard();
                  setMenuOpen(false);
                }}
              >
                <span className="top-menu-ico">榜</span>
                <span>竞技榜</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="top-menu-item"
                onClick={() => {
                  onOpenRules();
                  setMenuOpen(false);
                }}
              >
                <span className="top-menu-ico">?</span>
                <span>对局规则</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="top-menu-item"
                onClick={() => {
                  onOpenSettings();
                  setMenuOpen(false);
                }}
              >
                <span className="top-menu-ico">
                  <HudIcon name="settings" />
                </span>
                <span>设置</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="top-menu-item is-exit"
                onClick={() => {
                  onExitToLobby();
                  setMenuOpen(false);
                }}
              >
                <span className="top-menu-ico">
                  <HudIcon name="back" />
                </span>
                <span>返回大厅</span>
              </button>
            </div>
          ) : null}
        </div>
      </header>

      {/* 三边对手与队友玩家卡（本家手牌就在下方，移除多余的本家计分牌） */}
      <div className="hud-layer" data-testid="hud">
        {ALL_SEATS.filter((seat) => seat !== mySeat).map((seat) => {
          const r = relSeat(seat, mySeat);
          const isAlly = teamOf(seat) === myTeam;
          const rem = state.hands[seat].length;
          const placeIdx = state.finishOrder.indexOf(seat);
          const place = placeIdx >= 0 ? ((placeIdx + 1) as 1 | 2 | 3 | 4) : null;
          const isActive = pendingActor === seat;
          const displayName = seatNames?.[seat] ?? DEFAULT_SEAT_LABELS[r];
          const offline = seatOffline?.[seat] === true;
          const trustee = seatTrustee?.[seat] === true;

          const waitingTribute =
            state.phase === 'tribute' && state.tribute?.pendingTribute.includes(seat) === true;
          const waitingReturn =
            state.phase === 'returnTribute' && state.tribute?.pendingReturn.includes(seat) === true;

          const cls = [
            'seat-card',
            `seat-pos-${r}`,
            isAlly ? 'is-ally' : 'is-opp',
            isActive ? 'is-active' : '',
            place !== null ? 'is-finished' : '',
            offline ? 'is-offline' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <div key={seat} className={cls} data-testid={`hud-seat-${seat}`}>
              <QuatrefoilCrest isAlly={isAlly} seat={seat} />
              <div className="seat-card-body">
                <div className="seat-head">
                  <span className="seat-name">{displayName}</span>
                  {r === 2 ? <span className="seat-tag is-partner">搭档</span> : null}
                  {offline ? <span className="seat-tag is-warn">离线</span> : null}
                  {trustee ? <span className="seat-tag is-warn">托管</span> : null}
                  {waitingTribute ? <span className="seat-tag is-gold">进贡</span> : null}
                  {waitingReturn ? <span className="seat-tag is-gold">还贡</span> : null}
                  {isActive && countdownSec !== null ? (
                    <span className={`seat-timer${countdownSec <= 5 ? ' is-urgent' : ''}`}>
                      {countdownSec}
                    </span>
                  ) : null}
                </div>

                <div className="seat-cards-meta">
                  {place !== null ? (
                    <span className={`place-medal is-p${place}`}>{PLACE_LABEL[place]}</span>
                  ) : (
                    <>
                      <div className="mini-back-stack" aria-hidden="true">
                        <CardBack size="xs" />
                        {rem > 10 ? <CardBack size="xs" className="is-layer-2" /> : null}
                      </div>
                      <span
                        className={`rem-badge${rem <= 2 ? ' is-critical' : rem <= 10 ? ' is-report' : ''}`}
                        data-testid={`rem-${seat}`}
                      >
                        {rem === 1 ? '报单' : rem === 2 ? '报双' : rem}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 桌面四家出牌区 & 贡牌展示区 */}
      <div className="table-plays-layer" data-testid="table-plays">
        {state.phase === 'tribute' || state.phase === 'returnTribute' ? (
          <div className="tribute-stage" data-testid="tribute-stage">
            <span className="braid-rail" aria-hidden="true" />
            <div className="tribute-stage-badge">
              {state.phase === 'tribute' ? '进贡' : '还贡'}
            </div>
            <div className="tribute-cards-row">
              {state.tribute?.pairs.map((p, idx) => (
                <div key={idx} className="tribute-slot">
                  <span className="tribute-who">
                    {seatNames?.[p.from] ?? DEFAULT_SEAT_LABELS[relSeat(p.from, mySeat)]}
                  </span>
                  {p.tributeCard !== null ? (
                    p.tributeCard < 0 ? (
                      <CardBack size="sm" />
                    ) : (
                      <PlayingCard cardId={p.tributeCard} levelRank={state.levelRank} size="sm" />
                    )
                  ) : (
                    <div className="tribute-placeholder" />
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          ALL_SEATS.map((seat) => {
            const play = state.tablePlays[seat];
            if (play === null) return null;
            const r = relSeat(seat, mySeat);
            return (
              <div key={seat} className={`play-slot play-slot-${r}`} data-testid={`play-slot-${seat}`}>
                {play === 'pass' ? (
                  <span className="pass-stamp">不出</span>
                ) : (
                  <ComboFan combo={play} levelRank={state.levelRank} />
                )}
              </div>
            );
          })
        )}
      </div>
    </>
  );
});
