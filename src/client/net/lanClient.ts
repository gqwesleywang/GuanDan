/**
 * 浏览器端局域网 WebSocket 客户端（支持断线重连与 sessionStorage 房间恢复）。
 */

import type {
  ClientMsg,
  IdentifyDevicePayload,
  RoomSnapshot,
  RoomSummary,
  ServerMsg,
} from '../../shared/lanProtocol.ts';
import { reportClientIssue } from './telemetry.ts';

export interface LanInfo {
  hostIps: string[];
  port: number;
  urls: string[];
  localDeviceName?: string;
}

export type LanConnectionStatus = 'disconnected' | 'connecting' | 'connected';

export interface LanClientState {
  status: LanConnectionStatus;
  rooms: RoomSummary[];
  snapshot: RoomSnapshot | null;
  error: string | null;
}

const TOKEN_STORAGE_KEY = 'happy-guandan:lan-reconnect:v1';

interface StoredReconnect {
  roomId: string;
  token: string;
}

function loadStoredReconnect(): StoredReconnect | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredReconnect>;
    if (typeof parsed.roomId === 'string' && typeof parsed.token === 'string') {
      return { roomId: parsed.roomId, token: parsed.token };
    }
    return null;
  } catch {
    return null;
  }
}

function saveStoredReconnect(rec: StoredReconnect | null): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (rec === null) sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    else sessionStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(rec));
  } catch {
    /* 隐私模式忽略 */
  }
}

export function buildWsUrl(): string | null {
  if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return null;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export async function fetchLanInfo(): Promise<LanInfo | null> {
  try {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;
    const res = await fetch('/api/lan-info', { cache: 'no-store' });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') ?? '';
    if (!ct.includes('application/json')) return null;
    const data = (await res.json()) as Partial<LanInfo>;
    if (!data || !Array.isArray(data.urls)) return null;
    return data as LanInfo;
  } catch {
    return null;
  }
}

export class LanClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private hasEverOpened = false;
  private reconnectFailCount = 0;
  private deviceProvider: (() => IdentifyDevicePayload) | null = null;
  private state: LanClientState = {
    status: 'disconnected',
    rooms: [],
    snapshot: null,
    error: null,
  };
  private readonly listeners = new Set<(s: LanClientState) => void>();

  setDeviceProvider(fn: () => IdentifyDevicePayload): void {
    this.deviceProvider = fn;
  }

  identifyNow(): void {
    if (!this.deviceProvider) return;
    this.send({ type: 'IDENTIFY', device: this.deviceProvider() });
  }

  getState(): LanClientState {
    return this.state;
  }

  subscribe(fn: (s: LanClientState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  connect(): void {
    if (this.disposed) return;
    if (
      this.ws !== null &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    const url = buildWsUrl();
    if (url === null) return;

    this.setState({ ...this.state, status: 'connecting', error: null });
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws || this.disposed) return;
      this.hasEverOpened = true;
      this.reconnectFailCount = 0;
      this.setState({ ...this.state, status: 'connected', error: null });
      this.identifyNow();
      const saved = loadStoredReconnect();
      if (saved !== null) {
        this.send({ type: 'RECONNECT', roomId: saved.roomId, token: saved.token });
      } else {
        this.send({ type: 'LIST_ROOMS' });
      }
    });

    ws.addEventListener('message', (ev) => {
      if (this.ws !== ws || this.disposed) return;
      try {
        this.handleServerMsg(JSON.parse(String(ev.data)) as ServerMsg);
      } catch {
        /* 忽略畸形包 */
      }
    });

    ws.addEventListener('close', () => {
      if (this.ws !== ws || this.disposed) return;
      this.ws = null;
      this.setState({ ...this.state, status: 'disconnected' });
      if (this.hasEverOpened) {
        this.reconnectFailCount += 1;
        if (this.reconnectFailCount === 3) {
          reportClientIssue({
            kind: 'network_error',
            severity: 'warn',
            message: '联机 WebSocket 连续断线重连 3 次',
            fingerprint: 'network_error:ws-reconnect-3x',
          });
        }
      }
      this.scheduleReconnect();
    });

    ws.addEventListener('error', () => {
      if (this.ws !== ws || this.disposed) return;
      this.setState({ ...this.state, status: 'disconnected' });
    });
  }

  send(msg: ClientMsg): boolean {
    if (this.ws === null || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  clearError(): void {
    if (this.state.error !== null) this.setState({ ...this.state, error: null });
  }

  dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws !== null) {
      this.ws.close();
      this.ws = null;
    }
    this.listeners.clear();
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer !== null) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 1500);
  }

  private handleServerMsg(msg: ServerMsg): void {
    switch (msg.type) {
      case 'ROOM_LIST':
        this.setState({ ...this.state, rooms: msg.rooms });
        return;
      case 'ROOM_STATE':
        saveStoredReconnect({ roomId: msg.snapshot.roomId, token: msg.snapshot.token });
        this.setState({ ...this.state, snapshot: msg.snapshot, error: null });
        return;
      case 'LEFT_ROOM':
        saveStoredReconnect(null);
        this.setState({ ...this.state, snapshot: null, error: msg.reason ?? null });
        this.send({ type: 'LIST_ROOMS' });
        return;
      case 'ERROR':
        this.setState({ ...this.state, error: msg.message });
        reportClientIssue({
          kind: 'network_error',
          severity: 'warn',
          message: `联机服务提示：${msg.message}`,
          fingerprint: `network_error:server:${msg.message.slice(0, 48)}`,
        });
        return;
    }
  }

  private setState(next: LanClientState): void {
    this.state = next;
    for (const fn of this.listeners) fn(next);
  }
}
