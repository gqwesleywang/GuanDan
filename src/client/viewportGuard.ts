/**
 * 跨浏览器视口同步与系统字号膨胀反向补偿守卫：
 * 1) 实时同步 visualViewport 可用宽高到 `--vvw` / `--vvh`，兼容老版 Safari、微信 X5、夸克/UC 等
 *    不支持 `100dvh` 或带有动态上下工具栏的移动端浏览器；
 * 2) 通过隐形 16px 探针实测系统/浏览器字号放大倍率（如安卓/鸿蒙系统大字号或 Font Boosting），
 *    自动写入反向补偿系数 `--ui-font-fix`（正常 1.0x 环境下恒为 1，不影响桌面端观感），
 *    防止操作按钮、记分牌与叠牌角标被系统字号撑爆并互相重叠。
 */

export interface FontScaleReport {
  measuredPx: number;
  rootPx: number;
  scale: number;
  fix: number;
}

export function measureFontInflation(): FontScaleReport {
  if (typeof document === 'undefined' || typeof window === 'undefined' || !document.body) {
    return { measuredPx: 16, rootPx: 16, scale: 1, fix: 1 };
  }
  try {
    const rootPx = parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
    const probe = document.createElement('span');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:fixed;top:-9999px;left:-9999px;visibility:hidden;pointer-events:none;font-size:16px;line-height:16px;white-space:nowrap;';
    probe.textContent = '满级掼蛋22';
    document.body.appendChild(probe);
    const computedPx = parseFloat(window.getComputedStyle(probe).fontSize) || 16;
    const rectH = probe.getBoundingClientRect().height || 0;
    document.body.removeChild(probe);

    // 部分国产浏览器只改渲染高度不改 computed fontSize，综合两者取较大值
    const effectivePx = Math.max(computedPx, rectH > 0 ? rectH : computedPx);
    const scale = Math.max(1, effectivePx / 16, rootPx / 16);
    const fix = scale > 1.04 ? Math.max(0.64, Math.min(1, Number((1 / scale).toFixed(3)))) : 1;
    return {
      measuredPx: Number(effectivePx.toFixed(2)),
      rootPx: Number(rootPx.toFixed(2)),
      scale: Number(scale.toFixed(3)),
      fix,
    };
  } catch {
    return { measuredPx: 16, rootPx: 16, scale: 1, fix: 1 };
  }
}

export function installViewportAndFontGuard(
  onFontInflation?: (report: FontScaleReport) => void,
): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};

  const root = document.documentElement;
  let reportedInflation = false;

  const syncViewport = (): void => {
    const vv = window.visualViewport;
    const w = Math.round(vv?.width || window.innerWidth || 0);
    const h = Math.round(vv?.height || window.innerHeight || 0);
    if (w > 0) root.style.setProperty('--vvw', `${w}px`);
    if (h > 0) root.style.setProperty('--vvh', `${h}px`);
  };

  const syncFontScale = (): void => {
    const report = measureFontInflation();
    root.style.setProperty('--ui-font-fix', String(report.fix));
    if (report.scale >= 1.12 && !reportedInflation) {
      reportedInflation = true;
      onFontInflation?.(report);
    }
  };

  syncViewport();
  const fontTimer = window.setTimeout(syncFontScale, 120);

  const onResize = (): void => {
    syncViewport();
    syncFontScale();
  };

  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('orientationchange', onResize, { passive: true });
  window.visualViewport?.addEventListener('resize', onResize, { passive: true });

  return () => {
    window.clearTimeout(fontTimer);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('orientationchange', onResize);
    window.visualViewport?.removeEventListener('resize', onResize);
  };
}
