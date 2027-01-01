/**
 * 设置弹窗（精简直观，无冗余段落说明）。
 */

import { useEffect } from 'react';
import { AI_DIFFICULTIES, AI_DIFFICULTY_LABEL } from '../../engine/config.ts';
import type { AiDifficulty } from '../../engine/types.ts';
import type { AiSpeed } from '../../shared/lanProtocol.ts';
import { BGM_TRACKS } from '../audio/sound.ts';
import type { GraphicsQualitySetting } from '../graphicsQuality.ts';
import type { GameSettings } from '../store.ts';

interface SettingsModalProps {
  settings: GameSettings;
  activeDifficulty: AiDifficulty;
  muted: boolean;
  canControlMatch: boolean;
  canChangeDifficulty: boolean;
  showResetMatch: boolean;
  onUpdate: (patch: Partial<GameSettings>) => void;
  onToggleMute: () => void;
  onResetMatch: () => void;
  onClose: () => void;
}

const SPEEDS: readonly { id: AiSpeed; label: string }[] = [
  { id: 'slow', label: '慢' },
  { id: 'normal', label: '标准' },
  { id: 'fast', label: '快' },
];

const QUALITIES: readonly { id: GraphicsQualitySetting; label: string }[] = [
  { id: 'auto', label: '自动' },
  { id: 'high', label: '高' },
  { id: 'balanced', label: '均衡' },
  { id: 'low', label: '流畅' },
];

export function SettingsModal({
  settings,
  activeDifficulty,
  muted,
  canControlMatch,
  canChangeDifficulty,
  showResetMatch,
  onUpdate,
  onToggleMute,
  onResetMatch,
  onClose,
}: SettingsModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      data-testid="settings-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card settings-card" role="dialog" aria-modal="true" aria-label="设置">
        <div className="modal-head">
          <h2>设置</h2>
          <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="settings-rows">
          <div className="set-row">
            <span>全部声音</span>
            <button
              type="button"
              className={`seg-pill${!muted ? ' is-active' : ''}`}
              data-testid="setting-mute-toggle"
              onClick={onToggleMute}
            >
              {muted ? '关' : '开'}
            </button>
          </div>

          <div className="set-row is-bgm-row">
            <div className="set-bgm-head">
              <span>背景音乐</span>
              <button
                type="button"
                className={`seg-pill${settings.bgm ? ' is-active' : ''}`}
                onClick={() => onUpdate({ bgm: !settings.bgm })}
              >
                {settings.bgm ? '开' : '关'}
              </button>
            </div>
            <div className="pill-group is-bgm-tracks">
              {BGM_TRACKS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`seg-pill${t.id === 'random' ? ' is-bgm-random' : ''}${settings.bgm && settings.bgmTrack === t.id ? ' is-active' : ''}`}
                  onClick={() => onUpdate({ bgmTrack: t.id, bgm: true })}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="set-row">
            <span>音效 / 报牌</span>
            <div className="pill-group">
              <button
                type="button"
                className={`seg-pill${settings.sfx ? ' is-active' : ''}`}
                onClick={() => onUpdate({ sfx: !settings.sfx })}
              >
                音效
              </button>
              <button
                type="button"
                className={`seg-pill${settings.voice ? ' is-active' : ''}`}
                onClick={() => onUpdate({ voice: !settings.voice })}
              >
                报牌
              </button>
            </div>
          </div>

          <div className="set-row">
            <span>手牌排布</span>
            <div className="pill-group">
              <button
                type="button"
                className={`seg-pill${settings.handLayout === 'columns' ? ' is-active' : ''}`}
                onClick={() => onUpdate({ handLayout: 'columns' })}
              >
                竖叠理牌
              </button>
              <button
                type="button"
                className={`seg-pill${settings.handLayout === 'fan' ? ' is-active' : ''}`}
                onClick={() => onUpdate({ handLayout: 'fan' })}
              >
                横排扇面
              </button>
            </div>
          </div>

          <div className="set-row">
            <span>电脑速度</span>
            <div className="pill-group">
              {SPEEDS.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  disabled={!canControlMatch}
                  className={`seg-pill${settings.aiSpeed === sp.id ? ' is-active' : ''}`}
                  onClick={() => onUpdate({ aiSpeed: sp.id })}
                >
                  {sp.label}
                </button>
              ))}
            </div>
          </div>

          <div
            className="set-row"
            title={canChangeDifficulty ? undefined : '对局中不可修改难度，请返回大厅切换'}
          >
            <span>电脑难度</span>
            <div className="pill-group">
              {AI_DIFFICULTIES.map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={!canChangeDifficulty}
                  className={`seg-pill${activeDifficulty === d ? ' is-active' : ''}`}
                  onClick={() => onUpdate({ aiDifficulty: d })}
                >
                  {AI_DIFFICULTY_LABEL[d]}
                </button>
              ))}
            </div>
          </div>

          <div className="set-row">
            <span>画质性能</span>
            <div className="pill-group">
              {QUALITIES.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  className={`seg-pill${settings.graphicsQuality === q.id ? ' is-active' : ''}`}
                  onClick={() => onUpdate({ graphicsQuality: q.id })}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>

          {showResetMatch ? (
            <div className="set-row is-footer">
              <button
                type="button"
                className="gd-btn is-pass is-wide"
                data-testid="setting-reset-match"
                onClick={() => {
                  onResetMatch();
                  onClose();
                }}
              >
                重新开赛
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
