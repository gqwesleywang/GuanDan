/**
 * 桌面爆发特效与高光徽章（炸弹 / 同花顺 / 天王炸 / 接风 / 抗贡 / 双上）：
 * 仅在关键事件触发时短时挂载，平时零渲染开销；自动遵循画质档位粒子上限。
 */

import { useEffect, useRef } from 'react';
import type { GraphicsProfile } from '../graphicsQuality.ts';

export type VfxKind = 'bomb' | 'straightFlush' | 'kingBomb' | 'catchWind' | 'antiTribute' | 'doubleWin';

export interface TableVfxTrigger {
  id: number;
  kind: VfxKind;
  label: string;
}

const VFX_COLORS: Record<VfxKind, readonly string[]> = {
  bomb: ['#fde047', '#f97316', '#ef4444', '#fff7ed'],
  straightFlush: ['#6ee7b7', '#fde047', '#34d399', '#fef9c3'],
  kingBomb: ['#fef08a', '#f59e0b', '#dc2626', '#fb7185'],
  catchWind: ['#a7f3d0', '#fef08a', '#38bdf8'],
  antiTribute: ['#fde68a', '#fb923c', '#f87171'],
  doubleWin: ['#fef08a', '#facc15', '#4ade80', '#ffffff'],
};

export function TableVfx({
  trigger,
  profile,
}: {
  trigger: TableVfxTrigger | null;
  profile: GraphicsProfile;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (trigger === null || profile.vfxParticles <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 360;
    const h = canvas.clientHeight || 220;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = w / 2;
    const cy = h / 2;
    const palette = VFX_COLORS[trigger.kind];
    const count =
      trigger.kind === 'kingBomb'
        ? profile.vfxParticles
        : trigger.kind === 'bomb' || trigger.kind === 'straightFlush'
          ? Math.round(profile.vfxParticles * 0.75)
          : Math.round(profile.vfxParticles * 0.45);

    const particles = Array.from({ length: count }, (_, i) => {
      const ang = (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.35;
      const spd = 95 + Math.random() * 195;
      return {
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: 2.2 + Math.random() * 4.2,
        color: palette[i % palette.length]!,
      };
    });

    const dur = 860;
    const start = performance.now();
    let raf = 0;

    const tick = (now: number): void => {
      const t = (now - start) / dur;
      if (t >= 1) {
        ctx.clearRect(0, 0, w, h);
        return;
      }
      ctx.clearRect(0, 0, w, h);

      // 中心扩散光环
      const ringR = 24 + t * Math.min(w, h) * 0.46;
      ctx.save();
      ctx.globalAlpha = (1 - t) * 0.42;
      ctx.strokeStyle = palette[0]!;
      ctx.lineWidth = Math.max(1.5, (1 - t) * 5);
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // 爆发星点
      const dt = t;
      for (const p of particles) {
        const px = p.x + p.vx * dt * (1 - dt * 0.35);
        const py = p.y + p.vy * dt * (1 - dt * 0.35) + 40 * dt * dt;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - t * 1.15);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(px, py, p.r * (1 - t * 0.45), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [trigger, profile.vfxParticles]);

  if (trigger === null) return null;

  return (
    <div key={trigger.id} className={`table-vfx is-${trigger.kind}`} aria-live="polite">
      <canvas ref={canvasRef} className="table-vfx-canvas" />
      <div className="table-vfx-stamp">{trigger.label}</div>
    </div>
  );
}
