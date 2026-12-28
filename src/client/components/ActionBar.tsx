/**
 * 悬浮上下文动作条（承袭开心麻将立体朱砂/翠玉/鎏金按钮风格）：
 * - 零多余说明文字：通过按钮可用态、实时牌型徽章、百搭多解切换胶囊直接解释系统状态
 * - 非本人回合自动收起主出牌键，保留轻量理牌工具胶囊
 */

import { memo } from 'react';
import { formatComboBadge } from '../../engine/config.ts';
import type { Combo, Phase } from '../../engine/types.ts';
import type { HandLayoutMode } from '../store.ts';

interface ActionBarProps {
  phase: Phase;
  isMyTurn: boolean;
  canPass: boolean;
  mustPass: boolean;
  selectedCount: number;
  legalCombos: readonly Combo[];
  chosenComboIdx: number;
  onSelectComboIdx: (idx: number) => void;
  canSubmitTribute: boolean;
  straightFlushCount: number;
  bombCount: number;
  layoutMode: HandLayoutMode;
  onPlay: () => void;
  onPass: () => void;
  onHint: () => void;
  onSubmitTribute: () => void;
  onSelectStraightFlush: () => void;
  onSelectBomb: () => void;
  onToggleLayout: () => void;
  onClearSelection: () => void;
}

export const ActionBar = memo(function ActionBar({
  phase,
  isMyTurn,
  canPass,
  mustPass,
  selectedCount,
  legalCombos,
  chosenComboIdx,
  onSelectComboIdx,
  canSubmitTribute,
  straightFlushCount,
  bombCount,
  layoutMode,
  onPlay,
  onPass,
  onHint,
  onSubmitTribute,
  onSelectStraightFlush,
  onSelectBomb,
  onToggleLayout,
  onClearSelection,
}: ActionBarProps) {
  const activeCombo = legalCombos[chosenComboIdx] ?? legalCombos[0] ?? null;

  return (
    <div className="action-dock" data-testid="action-bar">
      <div className="action-row">
        {/* 左侧快捷理牌工具（手机端将低频「横排/理牌」移入顶部折叠菜单，专注高频炸弹/同花顺/重选） */}
        <div className="hand-tools">
          <button
            type="button"
            className="tool-pill is-layout-toggle"
            data-testid="toggle-layout"
            onClick={onToggleLayout}
          >
            {layoutMode === 'columns' ? '横排' : '理牌'}
          </button>
          {bombCount > 0 && phase === 'playing' ? (
            <button
              type="button"
              className="tool-pill is-bomb-pick"
              data-testid="pick-bomb"
              onClick={onSelectBomb}
            >
              炸弹·{bombCount}
            </button>
          ) : null}
          {straightFlushCount > 0 && phase === 'playing' ? (
            <button
              type="button"
              className="tool-pill is-sf"
              data-testid="pick-sf"
              onClick={onSelectStraightFlush}
            >
              同花顺
            </button>
          ) : null}
          {selectedCount > 0 ? (
            <button
              type="button"
              className="tool-pill is-clear"
              data-testid="clear-sel"
              onClick={onClearSelection}
            >
              重选
            </button>
          ) : null}
        </div>

        {/* 右侧主操作按钮（固定宽防跳动 + 牌型胶囊浮于按钮正上方 + 不出安全间距 + 要不起高亮） */}
        <div className="action-primary-group">
          {phase === 'playing' && isMyTurn && legalCombos.length > 1 ? (
            <div className="combo-disambig is-floating" role="radiogroup" aria-label="牌型切换">
              {legalCombos.slice(0, 3).map((c, idx) => (
                <button
                  key={`${c.type}-${c.mainPower}`}
                  type="button"
                  role="radio"
                  aria-checked={idx === chosenComboIdx}
                  className={`combo-chip${idx === chosenComboIdx ? ' is-active' : ''}`}
                  onClick={() => onSelectComboIdx(idx)}
                >
                  {formatComboBadge(c)}
                </button>
              ))}
            </div>
          ) : phase === 'playing' && isMyTurn && activeCombo !== null ? (
            <div className="combo-preview-pill" aria-live="polite">
              {formatComboBadge(activeCombo)}
            </div>
          ) : null}

          {phase === 'tribute' && isMyTurn ? (
            <button
              type="button"
              className="gd-btn is-gold"
              data-testid="btn-tribute"
              disabled={!canSubmitTribute}
              onClick={onSubmitTribute}
            >
              进贡
            </button>
          ) : null}

          {phase === 'returnTribute' && isMyTurn ? (
            <button
              type="button"
              className="gd-btn is-gold"
              data-testid="btn-return-tribute"
              disabled={!canSubmitTribute}
              onClick={onSubmitTribute}
            >
              还贡
            </button>
          ) : null}

          {phase === 'playing' && isMyTurn ? (
            <>
              {canPass ? (
                <button
                  type="button"
                  className={`gd-btn is-pass${mustPass ? ' is-must-pass' : ''}`}
                  data-testid="btn-pass"
                  onClick={onPass}
                >
                  {mustPass ? '要不起' : '不出'}
                </button>
              ) : null}
              <button
                type="button"
                className="gd-btn is-hint"
                data-testid="btn-hint"
                disabled={mustPass}
                onClick={onHint}
              >
                提示
              </button>
              <button
                type="button"
                className={`gd-btn is-play${activeCombo && activeCombo.bombTier > 0 ? ' is-bomb-ready' : ''}`}
                data-testid="btn-play"
                disabled={activeCombo === null}
                onClick={onPlay}
              >
                出牌
              </button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
});
