/**
 * 开局发牌仪式（纯表现层，约 3 秒，不影响真实牌点分发）：
 * 牌桌中央浮现双副黑金牌靴，四方轮转发牌并同步驱动本家手牌逐列落位。
 */

import { useEffect } from 'react';
import { playSound } from '../audio/sound.ts';

interface DealCeremonyProps {
  active: boolean;
  round: number;
  dealKey: string;
}

const PACKETS = Array.from({ length: 16 }, (_, i) => ({
  id: i,
  dir: i % 4, // 0: 本家(下)  1: 右家  2: 对家(上)  3: 左家
  delayMs: 380 + i * 112,
  rot: ((i % 5) - 2) * 4,
}));

export function DealCeremony({ active, round, dealKey }: DealCeremonyProps) {
  useEffect(() => {
    if (!active) return;
    // 配合 3 秒发牌节奏补 3 组柔和洗发牌音效（首组由引擎 deal 事件触发）
    const timers = [580, 1220, 1860].map((ms) =>
      window.setTimeout(() => {
        playSound('deal');
      }, ms),
    );
    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [active, dealKey]);

  if (!active) return null;

  return (
    <div key={dealKey} className="deal-ceremony" aria-live="polite" data-testid="deal-ceremony">
      <div className="deal-halo" aria-hidden="true" />
      <div className="deal-deck-stack" aria-hidden="true">
        <span className="deal-deck-card is-layer-1" />
        <span className="deal-deck-card is-layer-2" />
        <span className="deal-deck-card is-layer-3" />
      </div>

      <div className="deal-packets" aria-hidden="true">
        {PACKETS.map((p) => (
          <span
            key={p.id}
            className={`deal-fly-card is-dir-${p.dir}`}
            style={
              {
                '--deal-delay': `${p.delayMs}ms`,
                '--deal-rot': `${p.rot}deg`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      <div className="deal-caption">
        <span className="deal-caption-text">第 {round} 副 · 发牌</span>
        <span className="deal-caption-bar" aria-hidden="true" />
      </div>
    </div>
  );
}
