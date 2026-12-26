/**
 * 客户端遥测、自动 Bug/交互问题捕获、远程 AI 参数拉取与私有后台鉴权请求。
 * 全部网络请求静默容错（SSR / jsdom / 离线环境均不抛错）。
 */

import { APP_VERSION } from '../../engine/config.ts';
import {
  LS_AI_PARAMS_KEY,
  hydrateAiParamsFromStorage,
  setAllAiParams,
} from '../../engine/rules/aiParams.ts';
import type { AiStrategyParams } from '../../engine/rules/aiParams.ts';
import type { AiDifficulty } from '../../engine/types.ts';
import type {
  DeviceTelemetry,
  IssueKind,
  IssueSeverity,
  IssueStatus,
  ObserverDashboardData,
  TelemetryClientEvent,
} from '../../shared/observer.ts';

const LS_CLIENT_ID_KEY = 'happy-guandan:client-id:v1';
const MAX_ISSUES_PER_SESSION = 25;
const ISSUE_THROTTLE_MS = 60_000;

let sessionIssueCount = 0;
const recentIssueTs = new Map<string, number>();

export function resetIssueThrottleForTest(): void {
  sessionIssueCount = 0;
  recentIssueTs.clear();
}

/** 私有后台隐藏路由识别（大厅与牌桌无任何公开入口） */
export function isAdminRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.replace(/\/+$/, '');
  if (path === '/observer' || path === '/admin' || path === '/dev' || path === '/workbench') {
    return true;
  }
  const hash = window.location.hash || '';
  if (
    hash === '#observer' ||
    hash.startsWith('#observer=') ||
    hash === '#admin' ||
    hash.startsWith('#admin=') ||
    hash.startsWith('#key=') ||
    hash === '#dev'
  ) {
    return true;
  }
  try {
    const qs = new URLSearchParams(window.location.search);
    return qs.has('observer') || qs.has('admin') || qs.has('dev') || qs.has('ai-tuner');
  } catch {
    return false;
  }
}

/** 从专属书签链接 `#observer=<密钥>` / `#admin=<密钥>` / `?key=<密钥>` 提取口令 */
export function extractObserverKeyFromUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const hash = window.location.hash || '';
    for (const prefix of ['#observer=', '#admin=', '#key=']) {
      if (hash.startsWith(prefix)) {
        return decodeURIComponent(hash.slice(prefix.length)).trim();
      }
    }
    const qs = new URLSearchParams(window.location.search);
    const qKey = qs.get('key')?.trim();
    if (qKey) return qKey;
    for (const param of ['observer', 'admin']) {
      const val = qs.get(param)?.trim();
      if (val && val !== '1' && val.toLowerCase() !== 'true') {
        return val;
      }
    }
  } catch {
    /* ignore */
  }
  return '';
}

export function getOrCreateClientId(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const existing = localStorage.getItem(LS_CLIENT_ID_KEY);
      if (existing && existing.length >= 8) return existing;
      const fresh =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `gd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(LS_CLIENT_ID_KEY, fresh);
      return fresh;
    }
  } catch {
    /* 隐私模式降级 */
  }
  return `gd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

let cachedWebglRenderer: string | null = null;

function readWebglRenderer(): string {
  if (cachedWebglRenderer !== null) return cachedWebglRenderer;
  if (typeof document === 'undefined') return '';
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl) {
      cachedWebglRenderer = '';
      return '';
    }
    const ext = (gl as WebGLRenderingContext).getExtension('WEBGL_debug_renderer_info');
    if (!ext) {
      cachedWebglRenderer = '';
      return '';
    }
    cachedWebglRenderer = String(
      (gl as WebGLRenderingContext).getParameter(ext.UNMASKED_RENDERER_WEBGL) || '',
    ).trim();
    return cachedWebglRenderer;
  } catch {
    cachedWebglRenderer = '';
    return '';
  }
}

export function detectOs(ua: string): string {
  if (/iPhone|iPod/i.test(ua)) return 'iOS (iPhone)';
  if (
    /iPad/i.test(ua) ||
    (/Macintosh/i.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)
  ) {
    return 'iPadOS';
  }
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macOS';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Android/i.test(ua)) return 'Android';
  if (/Linux/i.test(ua)) return 'Linux';
  return '未知系统';
}

export function detectBrowser(ua: string): string {
  if (/MicroMessenger/i.test(ua)) return '微信内置浏览器';
  if (/Electron/i.test(ua)) return 'Electron 桌面端';
  const edg = ua.match(/Edg(?:A|iOS)?\/([\d.]+)/);
  if (edg?.[1]) return `Edge ${edg[1].split('.')[0]}`;
  const crios = ua.match(/CriOS\/([\d.]+)/);
  if (crios?.[1]) return `Chrome ${crios[1].split('.')[0]}`;
  const chrome = ua.match(/Chrome\/([\d.]+)/);
  if (chrome?.[1]) return `Chrome ${chrome[1].split('.')[0]}`;
  const firefox = ua.match(/Firefox\/([\d.]+)/);
  if (firefox?.[1]) return `Firefox ${firefox[1].split('.')[0]}`;
  const safari = ua.match(/Version\/([\d.]+).*Safari/);
  if (safari?.[1]) return `Safari ${safari[1].split('.')[0]}`;
  if (/Safari/i.test(ua)) return 'Safari';
  return '未知浏览器';
}

function detectDeviceModel(ua: string, renderer: string, highEntropyModel?: string): string {
  if (highEntropyModel && highEntropyModel.trim().length > 0) {
    return highEntropyModel.trim();
  }
  const appleM = renderer.match(/Apple\s+(M\d+(?:\s*(?:Pro|Max|Ultra))?)/i);
  if (appleM?.[1]) return appleM[1];
  const rtx = renderer.match(/\b((?:RTX|GTX)\s*\d{3,4}(?:\s*(?:Ti|Super))?)/i);
  if (rtx?.[1]) return rtx[1];
  const radeon = renderer.match(/Radeon\s+(RX\s*\d{3,4}[A-Za-z]*)/i);
  if (radeon?.[1]) return radeon[1];
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (
    /iPad/i.test(ua) ||
    (/Macintosh/i.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)
  ) {
    return 'iPad';
  }
  if (/Android/i.test(ua)) {
    const m = ua.match(/Android[^;]*;\s*([^;)]+?)\s*(?:Build\/|\))/i);
    const model = m?.[1]?.trim();
    if (model && model.length > 0 && !/^(?:K|Linux|U)$/i.test(model)) {
      return model;
    }
  }
  return '';
}

export function collectDeviceTelemetry(
  playerName: string,
  deviceTag: string,
  highEntropyModel?: string,
): DeviceTelemetry {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const renderer = readWebglRenderer();
  const screenStr =
    typeof window !== 'undefined' && window.screen
      ? `${window.screen.width}×${window.screen.height} @${window.devicePixelRatio || 1}x`
      : '';
  const viewportStr =
    typeof window !== 'undefined' ? `${window.innerWidth}×${window.innerHeight}` : '';
  let timezone = '';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    /* ignore */
  }
  return {
    clientId: getOrCreateClientId(),
    deviceTag,
    playerName,
    os: detectOs(ua),
    deviceModel: detectDeviceModel(ua, renderer, highEntropyModel),
    webglRenderer: renderer,
    browser: detectBrowser(ua),
    screen: screenStr,
    viewport: viewportStr,
    touchPoints: typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0,
    language: typeof navigator !== 'undefined' ? navigator.language || '' : '',
    timezone,
    userAgent: ua,
  };
}

function canSendTelemetry(): boolean {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return false;
  if (!window.location.origin || window.location.origin === 'null') return false;
  return true;
}

export function postTelemetry(event: TelemetryClientEvent): void {
  try {
    if (!canSendTelemetry()) return;
    void fetch('/api/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(event),
      keepalive: true,
    }).catch(() => {
      /* 遥测失败不影响正常游玩 */
    });
  } catch {
    /* ignore */
  }
}

export interface ClientIssueInput {
  kind: IssueKind;
  severity: IssueSeverity;
  message: string;
  stack?: string;
  fingerprint?: string;
  playerName?: string;
  context?: Record<string, string | number | boolean>;
}

/** 上报客户端 Bug、崩溃或交互异常（内置会话配额与 60s 指纹节流） */
export function reportClientIssue(input: ClientIssueInput): void {
  try {
    if (!canSendTelemetry()) return;
    const msg = input.message.trim();
    if (!msg) return;
    if (sessionIssueCount >= MAX_ISSUES_PER_SESSION) return;

    const throttleKey = input.fingerprint || `${input.kind}:${msg.slice(0, 80)}`;
    const now = Date.now();
    const last = recentIssueTs.get(throttleKey) ?? 0;
    if (now - last < ISSUE_THROTTLE_MS) return;

    recentIssueTs.set(throttleKey, now);
    sessionIssueCount += 1;

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const viewport =
      typeof window !== 'undefined' ? `${window.innerWidth}×${window.innerHeight}` : '';

    postTelemetry({
      type: 'ISSUE',
      kind: input.kind,
      severity: input.severity,
      message: msg.slice(0, 320),
      stack: input.stack?.slice(0, 2400),
      fingerprint: input.fingerprint?.slice(0, 96),
      context: input.context,
      clientId: getOrCreateClientId(),
      playerName: input.playerName,
      os: detectOs(ua),
      deviceModel: detectDeviceModel(ua, cachedWebglRenderer ?? ''),
      browser: detectBrowser(ua),
      viewport,
      appVersion: APP_VERSION,
    });
  } catch {
    /* ignore */
  }
}

/** 注册全局 JS 错误、未处理 Promise 异常与长任务卡顿雷达 */
export function installGlobalErrorCollectors(
  getContext: () => {
    playerName: string;
    context: Record<string, string | number | boolean>;
  },
): () => void {
  if (typeof window === 'undefined') return () => {};

  const onError = (ev: ErrorEvent): void => {
    const msg = ev.message || (ev.error instanceof Error ? ev.error.message : 'Script error');
    const stack =
      ev.error instanceof Error && ev.error.stack
        ? ev.error.stack
        : ev.filename
          ? `${ev.filename}:${ev.lineno}:${ev.colno}`
          : undefined;
    const snap = getContext();
    reportClientIssue({
      kind: 'js_error',
      severity: 'error',
      message: msg,
      stack,
      playerName: snap.playerName,
      context: snap.context,
    });
  };

  const onRejection = (ev: PromiseRejectionEvent): void => {
    const reason = ev.reason;
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'Unhandled Promise rejection';
    const stack = reason instanceof Error ? reason.stack : undefined;
    const snap = getContext();
    reportClientIssue({
      kind: 'promise_rejection',
      severity: 'error',
      message: msg,
      stack,
      playerName: snap.playerName,
      context: snap.context,
    });
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);

  let perfObserver: PerformanceObserver | null = null;
  let jankCount = 0;
  try {
    if (
      typeof PerformanceObserver !== 'undefined' &&
      Array.isArray(PerformanceObserver.supportedEntryTypes) &&
      PerformanceObserver.supportedEntryTypes.includes('longtask')
    ) {
      perfObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.duration >= 600 && jankCount < 3) {
            jankCount += 1;
            const snap = getContext();
            reportClientIssue({
              kind: 'perf_jank',
              severity: 'info',
              message: `主线程卡顿 ${Math.round(entry.duration)}ms`,
              fingerprint: 'perf_jank:main-thread-600ms',
              playerName: snap.playerName,
              context: {
                ...snap.context,
                durationMs: Math.round(entry.duration),
              },
            });
          }
        }
      });
      perfObserver.observe({ type: 'longtask', buffered: false });
    }
  } catch {
    /* 部分浏览器不支持 longtask，静默忽略 */
  }

  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    try {
      perfObserver?.disconnect();
    } catch {
      /* ignore */
    }
  };
}

/** 订阅跨标签页 AI 参数变更：后台调参发布后，已打开的游戏标签页自动热生效 */
export function subscribeAiParamsSync(
  onUpdate?: (params: Record<AiDifficulty, AiStrategyParams>) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (e: StorageEvent): void => {
    if (e.key !== null && e.key !== LS_AI_PARAMS_KEY) return;
    const next = hydrateAiParamsFromStorage();
    onUpdate?.(next);
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}

/** 启动时静默拉取全站发布的四档 AI 策略参数，使所有玩家自动与后台配置同步 */
export async function fetchAndApplyGlobalAiParams(): Promise<boolean> {
  if (!canSendTelemetry()) return false;
  try {
    const res = await fetch('/api/ai-params', { cache: 'no-store' });
    if (!res.ok) return false;
    const ct = res.headers.get('content-type') ?? '';
    if (!ct.includes('application/json')) return false;
    const data = (await res.json()) as {
      params?: Partial<Record<AiDifficulty, Partial<AiStrategyParams>>>;
      updatedAt?: number;
    };
    if (data && data.params && typeof data.updatedAt === 'number' && data.updatedAt > 0) {
      setAllAiParams(data.params, true);
      return true;
    }
  } catch {
    /* 离线/纯静态降级使用内置参数 */
  }
  return false;
}

/* ---------------- 私有后台鉴权 API ---------------- */

export type AdminApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code?: string; message: string };

async function adminJsonFetch<T>(
  url: string,
  observerKey: string,
  init?: RequestInit,
): Promise<AdminApiResult<T>> {
  try {
    const headers = new Headers(init?.headers);
    headers.set('X-Observer-Key', observerKey);
    if (init?.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const res = await fetch(url, {
      ...init,
      cache: 'no-store',
      headers,
    });
    if (!res.ok) {
      let code: string | undefined;
      let message = `请求失败 (${res.status})`;
      try {
        const err = (await res.json()) as { code?: string; message?: string; error?: string };
        code = err.code;
        if (err.message) message = err.message;
        else if (err.error) message = err.error;
      } catch {
        /* ignore */
      }
      return { ok: false, status: res.status, code, message };
    }
    const data = (await res.json()) as T;
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : '网络请求失败',
    };
  }
}

export function fetchAdminDashboard(
  observerKey: string,
): Promise<AdminApiResult<ObserverDashboardData>> {
  return adminJsonFetch<ObserverDashboardData>('/api/observer', observerKey, { method: 'GET' });
}

export function publishGlobalAiParams(
  observerKey: string,
  params: Record<AiDifficulty, AiStrategyParams>,
): Promise<AdminApiResult<{ ok: boolean; params: Record<AiDifficulty, AiStrategyParams>; updatedAt: number }>> {
  return adminJsonFetch('/api/admin/ai-params', observerKey, {
    method: 'PUT',
    body: JSON.stringify({ params }),
  });
}

export function resetGlobalAiParams(
  observerKey: string,
): Promise<AdminApiResult<{ ok: boolean; params: Record<AiDifficulty, AiStrategyParams>; updatedAt: number }>> {
  return adminJsonFetch('/api/admin/ai-params', observerKey, { method: 'DELETE' });
}

export function updateAdminIssueStatus(
  observerKey: string,
  id: string,
  status: IssueStatus,
): Promise<AdminApiResult<{ ok: boolean }>> {
  return adminJsonFetch('/api/admin/issues', observerKey, {
    method: 'PATCH',
    body: JSON.stringify({ id, status }),
  });
}

export function clearResolvedAdminIssues(
  observerKey: string,
): Promise<AdminApiResult<{ ok: boolean; removed: number }>> {
  return adminJsonFetch('/api/admin/issues', observerKey, { method: 'DELETE' });
}
