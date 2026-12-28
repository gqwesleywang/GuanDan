/**
 * 玩家手牌交互区（专为 27 张掼蛋牌打造，兼容手机竖/横屏、iPad 与桌面端）：
 * - 默认「竖叠理牌」：同牌点纵向叠成 10~14 列，单张极大清晰，绝不拥挤；
 *   炸弹列自动带鎏金底光与 ×4/×5 角标（点击角标或双击单牌一键整列选中）
 * - 支持一键切换「横排扇面」（双击任意牌同样一键全选同点数）
 * - 支持手指/鼠标滑动连续拖选 + 桌面端 Shift+点击区间连选
 * - 进贡/还贡阶段自动高亮合法牌并柔暗不可选牌，零文字即可理解操作规则
 */

import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { cardPower, cardRank, isWildcard, sortHand } from '../../engine/cards.ts';
import type { CardId, LevelRank } from '../../engine/types.ts';
import type { HandLayoutMode } from '../store.ts';
import { PlayingCard } from './PlayingCard.tsx';

interface HandAreaProps {
  cards: readonly CardId[];
  levelRank: LevelRank;
  selectedIds: ReadonlySet<CardId>;
  /** 非 null 时表示处于进贡/还贡选牌态：仅此集合内牌可选，其余置暗 */
  eligibleIds: ReadonlySet<CardId> | null;
  layoutMode: HandLayoutMode;
  dealing?: boolean;
  onToggleCard: (id: CardId) => void;
  onSetCardSelected: (id: CardId, selected: boolean) => void;
  onToggleColumn: (ids: readonly CardId[]) => void;
}

interface RankColumn {
  key: string;
  cards: CardId[];
  isBomb: boolean;
  isKingBombHalf: boolean;
}

function buildColumns(sorted: readonly CardId[], levelRank: LevelRank): RankColumn[] {
  const cols: RankColumn[] = [];
  const jokers: CardId[] = [];
  const byPower = new Map<number, CardId[]>();

  for (const id of sorted) {
    const r = cardRank(id);
    if (r >= 15) {
      jokers.push(id);
    } else {
      const p = cardPower(id, levelRank);
      const arr = byPower.get(p);
      if (arr) arr.push(id);
      else byPower.set(p, [id]);
    }
  }

  // 四大天王合为一列，否则大王小王各列
  if (jokers.length === 4) {
    cols.push({ key: 'joker-king', cards: jokers, isBomb: true, isKingBombHalf: false });
  } else {
    const bigs = jokers.filter((id) => cardRank(id) === 16);
    const smalls = jokers.filter((id) => cardRank(id) === 15);
    if (bigs.length > 0) cols.push({ key: 'r-16', cards: bigs, isBomb: false, isKingBombHalf: true });
    if (smalls.length > 0) cols.push({ key: 'r-15', cards: smalls, isBomb: false, isKingBombHalf: true });
  }

  const powers = [...byPower.keys()].sort((a, b) => b - a);
  for (const p of powers) {
    const arr = byPower.get(p)!;
    // 红桃级牌排在列最下方（最醒目最易点击）
    const ordered = [...arr].sort((a, b) => {
      const wa = isWildcard(a, levelRank) ? 1 : 0;
      const wb = isWildcard(b, levelRank) ? 1 : 0;
      return wa - wb;
    });
    cols.push({
      key: `p-${p}`,
      cards: ordered,
      isBomb: ordered.length >= 4,
      isKingBombHalf: false,
    });
  }

  return cols;
}

export const HandArea = memo(function HandArea({
  cards,
  levelRank,
  selectedIds,
  eligibleIds,
  layoutMode,
  dealing = false,
  onToggleCard,
  onSetCardSelected,
  onToggleColumn,
}: HandAreaProps) {
  const sorted = useMemo(() => sortHand(cards, levelRank), [cards, levelRank]);
  const columns = useMemo(() => buildColumns(sorted, levelRank), [sorted, levelRank]);

  // 稳定事件回调引用，令 27 张记忆化 PlayingCard 仅在自身选中态变化时重绘
  const latestRef = useRef({
    selectedIds,
    eligibleIds,
    sorted,
    columns,
    layoutMode,
    onToggleCard,
    onSetCardSelected,
    onToggleColumn,
  });
  useEffect(() => {
    latestRef.current = {
      selectedIds,
      eligibleIds,
      sorted,
      columns,
      layoutMode,
      onToggleCard,
      onSetCardSelected,
      onToggleColumn,
    };
  });

  // 滑动连选与桌面端 Shift+点击区间选牌状态
  const dragRef = useRef<{ active: boolean; targetSelected: boolean; seen: Set<CardId> }>({
    active: false,
    targetSelected: true,
    seen: new Set(),
  });
  const lastAnchorRef = useRef<CardId | null>(null);

  const endDrag = useCallback((): void => {
    dragRef.current.active = false;
    dragRef.current.seen.clear();
  }, []);

  const handleCardPointerDown = useCallback((id: CardId, e: React.PointerEvent<HTMLDivElement>): void => {
    e.stopPropagation();
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const cur = latestRef.current;
    if (cur.eligibleIds !== null && !cur.eligibleIds.has(id)) return;
    if (cur.eligibleIds !== null) {
      cur.onToggleCard(id);
      return;
    }

    // 桌面端 Shift+点击：快速连选区间内所有牌（顺子 / 三连对挑牌利器）
    if (e.shiftKey && lastAnchorRef.current !== null) {
      const a = cur.sorted.indexOf(lastAnchorRef.current);
      const b = cur.sorted.indexOf(id);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const slice = cur.sorted.slice(lo, hi + 1);
        for (const cid of slice) cur.onSetCardSelected(cid, true);
        lastAnchorRef.current = id;
        return;
      }
    }

    const willSelect = !cur.selectedIds.has(id);
    lastAnchorRef.current = id;
    dragRef.current = { active: true, targetSelected: willSelect, seen: new Set([id]) };
    cur.onToggleCard(id);
  }, []);

  const handleCardPointerEnter = useCallback((id: CardId): void => {
    const cur = latestRef.current;
    if (!dragRef.current.active || cur.eligibleIds !== null) return;
    if (dragRef.current.seen.has(id)) return;
    dragRef.current.seen.add(id);
    cur.onSetCardSelected(id, dragRef.current.targetSelected);
  }, []);

  const handleCardDoubleClick = useCallback((id: CardId): void => {
    const cur = latestRef.current;
    if (cur.eligibleIds !== null) return;
    if (cur.layoutMode === 'fan') {
      const r = cardRank(id);
      const sameRank = cur.sorted.filter((cid) => cardRank(cid) === r);
      if (sameRank.length > 1) cur.onToggleColumn(sameRank);
      return;
    }
    const col = cur.columns.find((c) => c.cards.includes(id));
    if (col && col.cards.length > 1) cur.onToggleColumn(col.cards);
  }, []);

  const handleTouchMove = useCallback((e: React.TouchEvent<HTMLDivElement>): void => {
    const cur = latestRef.current;
    if (!dragRef.current.active || cur.eligibleIds !== null) return;
    const touch = e.touches[0];
    if (!touch) return;
    const el = document.elementFromPoint(touch.clientX, touch.clientY)?.closest<HTMLElement>('[data-card-id]');
    if (!el) return;
    const id = Number(el.dataset.cardId);
    if (!Number.isNaN(id) && !dragRef.current.seen.has(id)) {
      dragRef.current.seen.add(id);
      cur.onSetCardSelected(id, dragRef.current.targetSelected);
    }
  }, []);

  if (layoutMode === 'fan') {
    const splitAt = sorted.length > 14 ? Math.ceil(sorted.length / 2) : sorted.length;
    const rows =
      splitAt < sorted.length ? [sorted.slice(0, splitAt), sorted.slice(splitAt)] : [sorted];

    return (
      <div
        className={`hand-area is-fan${rows.length > 1 ? ' is-two-rows' : ''}${dealing ? ' is-dealing' : ''}`}
        data-testid="hand-area"
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
        onPointerCancel={endDrag}
        onTouchEnd={endDrag}
        onTouchCancel={endDrag}
        onTouchMove={handleTouchMove}
      >
        {rows.map((rowCards, ri) => (
          <div
            key={ri}
            className="hand-fan-row"
            style={{ '--hand-count': Math.max(1, rowCards.length) } as React.CSSProperties}
          >
            {rowCards.map((id, ci) => {
              const isElig = eligibleIds === null || eligibleIds.has(id);
              const dealIdx = ri * splitAt + ci;
              return (
                <div
                  key={id}
                  className="hand-fan-slot"
                  style={{ '--deal-i': dealIdx } as React.CSSProperties}
                >
                  <PlayingCard
                    cardId={id}
                    levelRank={levelRank}
                    size="lg"
                    interactive={isElig}
                    selected={selectedIds.has(id)}
                    dimmed={eligibleIds !== null && !isElig}
                    highlight={eligibleIds !== null && isElig}
                    onCardPointerDown={handleCardPointerDown}
                    onCardPointerEnter={handleCardPointerEnter}
                    onCardDoubleClick={handleCardDoubleClick}
                  />
                </div>
              );
            })}
          </div>
        ))}
      </div>
    );
  }

  const colOffsets = columns.reduce<number[]>((acc, _col, i) => {
    acc.push(i === 0 ? 0 : acc[i - 1]! + columns[i - 1]!.cards.length);
    return acc;
  }, []);

  return (
    <div
      className={`hand-area is-columns${dealing ? ' is-dealing' : ''}`}
      data-testid="hand-area"
      onPointerUp={endDrag}
      onPointerLeave={endDrag}
      onPointerCancel={endDrag}
      onTouchEnd={endDrag}
      onTouchCancel={endDrag}
      onTouchMove={handleTouchMove}
    >
      <div
        className="hand-cols-track"
        style={{ '--col-count': Math.max(1, columns.length) } as React.CSSProperties}
      >
        {columns.map((col, colIdx) => {
          const allSelected = col.cards.every((id) => selectedIds.has(id));
          const colBase = colOffsets[colIdx] ?? 0;
          const tallCls =
            col.cards.length >= 7
              ? ' is-ultra-tall-col'
              : col.cards.length >= 5
                ? ' is-tall-col'
                : '';
          return (
            <div
              key={col.key}
              className={`hand-col${col.isBomb ? ' is-bomb-col' : ''}${tallCls}${allSelected ? ' is-col-selected' : ''}`}
            >
              <div className="hand-col-stack">
                {col.cards.map((id, idx) => {
                  const isElig = eligibleIds === null || eligibleIds.has(id);
                  const dealIdx = colBase + idx;
                  return (
                    <div
                      key={id}
                      className="hand-col-item"
                      style={{ '--stack-i': idx, '--deal-i': dealIdx } as React.CSSProperties}
                    >
                      <PlayingCard
                        cardId={id}
                        levelRank={levelRank}
                        size="lg"
                        interactive={isElig}
                        selected={selectedIds.has(id)}
                        dimmed={eligibleIds !== null && !isElig}
                        highlight={eligibleIds !== null && isElig}
                        onCardPointerDown={handleCardPointerDown}
                        onCardPointerEnter={handleCardPointerEnter}
                        onCardDoubleClick={handleCardDoubleClick}
                      />
                    </div>
                  );
                })}
              </div>
              {col.cards.length >= 2 && eligibleIds === null ? (
                <button
                  type="button"
                  className={`hand-col-pill${col.isBomb ? ' is-bomb' : ''}${allSelected ? ' is-on' : ''}`}
                  aria-label={`全选 ${col.cards.length} 张`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleColumn(col.cards);
                  }}
                >
                  ×{col.cards.length}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
});
