/**
 * 苹果连续圆角（超椭圆 Squircle）SVG 路径生成器。
 * 采用与 CSS `corner-shape: superellipse(1.7)` + `1.5×` 视觉半径补偿等价的连续曲率三次贝塞尔曲线，
 * 令 SVG 牌面内框与徽章朱印在所有浏览器上均呈现与原生 iOS/macOS 一致的平滑角部过渡。
 */

export function squircleRectPath(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): string {
  const p = Math.min(r * 1.5, w / 2, h / 2);
  if (p <= 0) {
    return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
  }
  // 连续曲率控制点（端点曲率突变仅为普通圆弧的 1/6，45° 角深与名义圆角 r 等价）
  const a = p * 0.18;
  const x0 = x;
  const y0 = y;
  const x1 = x + w;
  const y1 = y + h;
  const f = (n: number) => Number(n.toFixed(2));
  return [
    `M${f(x0 + p)} ${f(y0)}`,
    `H${f(x1 - p)}`,
    `C${f(x1 - a)} ${f(y0)} ${f(x1)} ${f(y0 + a)} ${f(x1)} ${f(y0 + p)}`,
    `V${f(y1 - p)}`,
    `C${f(x1)} ${f(y1 - a)} ${f(x1 - a)} ${f(y1)} ${f(x1 - p)} ${f(y1)}`,
    `H${f(x0 + p)}`,
    `C${f(x0 + a)} ${f(y1)} ${f(x0)} ${f(y1 - a)} ${f(x0)} ${f(y1 - p)}`,
    `V${f(y0 + p)}`,
    `C${f(x0)} ${f(y0 + a)} ${f(x0 + a)} ${f(y0)} ${f(x0 + p)} ${f(y0)}`,
    'Z',
  ].join('');
}
