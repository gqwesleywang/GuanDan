/**
 * 全局右上角功能按钮栏（声音 / 全屏 / 竞技榜 / 规则 / 设置 / 返回大厅）：
 * - 独立悬浮于舞台顶层，在大厅、房间候座、牌局进行中与结算界面全程可用
 * - 桌面端平铺展示，平板与手机端自动折叠为右上角菜单
 */

import { memo, useEffect, useRef, useState } from 'react';
import type { HandLayoutMode } from '../store.ts';

export type TopBarIconName =
  | 'sound'
  | 'mute'
  | 'fsEnter'
  | 'fsExit'
  | 'settings'
  | 'menu'
  | 'close'
  | 'back';

/** 跨平台单色极简矢量图标（杜绝各系统彩色 Emoji 风格不一与基线漂移） */
export const TopBarIcon = memo(function TopBarIcon({ name }: { name: TopBarIconName }) {
  switch (name) {
    case 'sound':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path
            d="M3.5 7.5 H6.8 L11 4 V16 L6.8 12.5 H3.5 Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinejoin="round"
          />
          <path
            d="M13.8 7.2 C15.2 8.6 15.2 11.4 13.8 12.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path
            d="M16.1 4.9 C18.5 7.6 18.5 12.4 16.1 15.1"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'mute':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path
            d="M3.5 7.5 H6.8 L11 4 V16 L6.8 12.5 H3.5 Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinejoin="round"
          />
          <path
            d="M14 7.5 L18 12.5 M18 7.5 L14 12.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'fsEnter':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path
            d="M3.5 7.5 V3.5 H7.5 M12.5 3.5 H16.5 V7.5 M16.5 12.5 V16.5 H12.5 M7.5 16.5 H3.5 V12.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'fsExit':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path
            d="M7.5 3.5 V7.5 H3.5 M16.5 7.5 H12.5 V3.5 M12.5 16.5 V12.5 H16.5 M3.5 12.5 H7.5 V16.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'settings':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="2.8" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="M10 2.6 V4.6 M10 15.4 V17.4 M2.6 10 H4.6 M15.4 10 H17.4 M4.8 4.8 L6.2 6.2 M13.8 13.8 L15.2 15.2 M15.2 4.8 L13.8 6.2 M6.2 13.8 L4.8 15.2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'menu':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path
            d="M3.5 5.5 H16.5 M3.5 10 H16.5 M3.5 14.5 H16.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'close':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path
            d="M5 5 L15 15 M15 5 L5 15"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'back':
      return (
        <svg className="hud-svg-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path
            d="M8 5 L3.5 9.5 L8 14 M4 9.5 H13.5 C15.4 9.5 16.5 10.7 16.5 12.5 V15"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
});

interface TopActionsBarProps {
  muted: boolean;
  fullscreen: boolean;
  layoutMode: HandLayoutMode;
  showLayoutToggle: boolean;
  showExitToLobby: boolean;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onToggleLayout: () => void;
  onOpenLeaderboard: () => void;
  onOpenRules: () => void;
  onOpenSettings: () => void;
  onExitToLobby: () => void;
}

export const TopActionsBar = memo(function TopActionsBar({
  muted,
  fullscreen,
  layoutMode,
  showLayoutToggle,
  showExitToLobby,
  onToggleMute,
  onToggleFullscreen,
  onToggleLayout,
  onOpenLeaderboard,
  onOpenRules,
  onOpenSettings,
  onExitToLobby,
}: TopActionsBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  return (
    <div
      className="global-top-actions"
      data-testid="global-top-actions"
      onClick={(e) => e.stopPropagation()}
    >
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
          <TopBarIcon name={muted ? 'mute' : 'sound'} />
        </button>
        <button
          type="button"
          className="icon-btn"
          data-testid="btn-fullscreen"
          aria-label={fullscreen ? '退出全屏' : '全屏'}
          title={fullscreen ? '退出全屏' : '全屏'}
          onClick={onToggleFullscreen}
        >
          <TopBarIcon name={fullscreen ? 'fsExit' : 'fsEnter'} />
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
          <TopBarIcon name="settings" />
        </button>
        {showExitToLobby ? (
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
        ) : null}
      </div>

      {/* 小屏幕右上角全折叠菜单 */}
      <div className="top-menu-compact" ref={menuRef}>
        <button
          type="button"
          className={`icon-btn is-menu-toggle${menuOpen ? ' is-open' : ''}`}
          data-testid="btn-compact-menu"
          aria-label="菜单"
          aria-expanded={menuOpen}
          onClick={(e) => {
            e.stopPropagation();
            setMenuOpen((prev) => !prev);
          }}
        >
          <TopBarIcon name={menuOpen ? 'close' : 'menu'} />
        </button>
        {menuOpen ? (
          <div className="top-menu-popover" role="menu" onClick={(e) => e.stopPropagation()}>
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
                <TopBarIcon name={muted ? 'mute' : 'sound'} />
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
                <TopBarIcon name={fullscreen ? 'fsExit' : 'fsEnter'} />
              </span>
              <span>{fullscreen ? '退出全屏' : '全屏'}</span>
            </button>
            {showLayoutToggle ? (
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
            ) : null}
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
                <TopBarIcon name="settings" />
              </span>
              <span>设置</span>
            </button>
            {showExitToLobby ? (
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
                  <TopBarIcon name="back" />
                </span>
                <span>返回大厅</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
});
