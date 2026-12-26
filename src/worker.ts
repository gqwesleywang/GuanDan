/**
 * 满级掼蛋 Cloudflare Worker + Durable Object（SQLite 持久化）入口：
 * - 全局 `LobbyHub` Durable Object 统一承载：
 *   1) 在线多人联机房（WebSocket /ws）；
 *   2) 玩家访问、胜率、硬件指纹与地域网络遥测（/api/telemetry -> SQLite）；
 *   3) 客户端自动 Bug 与交互问题采集与处置（/api/admin/issues）；
 *   4) 后台远程四档 AI 策略参数配置（/api/ai-params 与 /api/admin/ai-params）；
 *   5) 全站周榜与积分总榜（/api/leaderboard 与 /api/stats/record）。
 * - 所有私有后台接口均严格要求 `OBSERVER_KEY` 鉴权（fail-closed）。
 */

import { DurableObject } from 'cloudflare:workers';
import { RoomManager } from './server/roomManager.ts';
import type { ClientConnection } from './server/roomManager.ts';
import type { ClientMsg, ServerMsg } from './shared/lanProtocol.ts';
import type { RoundRecordInput } from './shared/leaderboard.ts';
import {
  ObserverStore,
  extractNetworkMeta,
  sanitizeTelemetryEvent,
  verifyObserverRequest,
} from './shared/observer.ts';
import type { IssueStatus, NetworkMeta, SqlStorageLike } from './shared/observer.ts';

interface Env {
  LOBBY_HUB: DurableObjectNamespace<LobbyHub>;
  OBSERVER_KEY?: string;
}

const NO_STORE = { 'Cache-Control': 'no-store' };

export class LobbyHub extends DurableObject<Env> {
  private observer!: ObserverStore;
  private manager!: RoomManager;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.observer = new ObserverStore(this.ctx.storage.sql as unknown as SqlStorageLike);
      this.manager = new RoomManager({ observer: this.observer });
    });
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/internal/telemetry' && request.method === 'POST') {
      try {
        const body = (await request.json()) as {
          event?: unknown;
          network?: Partial<NetworkMeta>;
        };
        const evt = sanitizeTelemetryEvent(body?.event ?? body);
        if (!evt) {
          return Response.json({ ok: false, error: 'INVALID_TELEMETRY' }, { status: 400, headers: NO_STORE });
        }
        const fallbackNet = extractNetworkMeta(request);
        const net: NetworkMeta = {
          ip: typeof body?.network?.ip === 'string' ? body.network.ip : fallbackNet.ip,
          country: typeof body?.network?.country === 'string' ? body.network.country : fallbackNet.country,
          region: typeof body?.network?.region === 'string' ? body.network.region : fallbackNet.region,
          city: typeof body?.network?.city === 'string' ? body.network.city : fallbackNet.city,
          isp: typeof body?.network?.isp === 'string' ? body.network.isp : fallbackNet.isp,
        };
        this.observer.ingestClientEvent(evt, net);
        return Response.json({ ok: true }, { headers: NO_STORE });
      } catch {
        return Response.json({ ok: false, error: 'BAD_JSON' }, { status: 400, headers: NO_STORE });
      }
    }

    if (url.pathname === '/internal/observer' && request.method === 'GET') {
      const data = this.observer.buildDashboard({
        activeRooms: this.manager.listSummaries(),
        liveRoomDetails: this.manager.listLiveRoomDetails(),
      });
      return Response.json(data, { headers: NO_STORE });
    }

    if (url.pathname === '/internal/ai-params') {
      if (request.method === 'GET') {
        return Response.json(this.observer.getAiParamsSnapshot(), { headers: NO_STORE });
      }
      if (request.method === 'PUT') {
        try {
          const body = (await request.json()) as { params?: unknown };
          const snap = this.observer.saveAiParams(body?.params ?? body);
          return Response.json({ ok: true, ...snap }, { headers: NO_STORE });
        } catch {
          return Response.json({ ok: false, error: 'BAD_JSON' }, { status: 400, headers: NO_STORE });
        }
      }
      if (request.method === 'DELETE') {
        const snap = this.observer.resetAiParams();
        return Response.json({ ok: true, ...snap }, { headers: NO_STORE });
      }
    }

    if (url.pathname === '/internal/issues') {
      if (request.method === 'PATCH') {
        try {
          const body = (await request.json()) as { id?: string; status?: IssueStatus };
          if (typeof body?.id !== 'string' || (body.status !== 'open' && body.status !== 'resolved')) {
            return Response.json({ ok: false, error: 'INVALID_PARAMS' }, { status: 400, headers: NO_STORE });
          }
          const ok = this.observer.updateIssueStatus(body.id, body.status);
          return Response.json({ ok }, { status: ok ? 200 : 404, headers: NO_STORE });
        } catch {
          return Response.json({ ok: false, error: 'BAD_JSON' }, { status: 400, headers: NO_STORE });
        }
      }
      if (request.method === 'DELETE') {
        const removed = this.observer.clearResolvedIssues();
        return Response.json({ ok: true, removed }, { headers: NO_STORE });
      }
    }

    if (url.pathname === '/internal/leaderboard' && request.method === 'GET') {
      return Response.json(this.observer.getLeaderboard(), { headers: NO_STORE });
    }

    if (url.pathname === '/internal/stats/record' && request.method === 'POST') {
      try {
        const parsed = (await request.json()) as Partial<RoundRecordInput>;
        if (
          typeof parsed.playerName !== 'string' ||
          (parsed.mode !== 'classicA' && parsed.mode !== 'fastFour') ||
          (parsed.difficulty !== 'easy' &&
            parsed.difficulty !== 'normal' &&
            parsed.difficulty !== 'hard' &&
            parsed.difficulty !== 'master') ||
          typeof parsed.won !== 'boolean'
        ) {
          return Response.json({ ok: false, error: 'INVALID_RECORD' }, { status: 400, headers: NO_STORE });
        }
        const entry = this.observer.recordLeaderboardRound({
          playerName: parsed.playerName.trim().slice(0, 12) || '牌友',
          mode: parsed.mode,
          difficulty: parsed.difficulty,
          source: 'solo',
          won: parsed.won,
          place: ([1, 2, 3, 4].includes(Number(parsed.place)) ? Number(parsed.place) : 4) as
            | 1
            | 2
            | 3
            | 4,
          isDoubleUp: Boolean(parsed.isDoubleUp),
          isDoubleDown: Boolean(parsed.isDoubleDown),
          passedA: Boolean(parsed.passedA),
          antiTribute: Boolean(parsed.antiTribute),
          bombsPlayed: Math.min(8, Math.max(0, Math.floor(Number(parsed.bombsPlayed) || 0))),
          levelGain: Math.min(3, Math.max(0, Math.floor(Number(parsed.levelGain) || 0))),
        });
        return Response.json(
          { ok: true, entry, leaderboard: this.observer.getLeaderboard() },
          { headers: NO_STORE },
        );
      } catch {
        return Response.json({ ok: false, error: 'BAD_JSON' }, { status: 400, headers: NO_STORE });
      }
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    const conn: ClientConnection = {
      send: (msg: ServerMsg) => {
        try {
          if (server.readyState === WebSocket.OPEN) {
            server.send(JSON.stringify(msg));
          }
        } catch {
          /* ignore closed socket */
        }
      },
      close: () => {
        try {
          server.close(1000);
        } catch {
          /* ignore */
        }
      },
    };

    const network = extractNetworkMeta(request);
    this.manager.registerClient(conn, network);

    server.addEventListener('message', (ev) => {
      try {
        if (typeof ev.data !== 'string') {
          conn.send({ type: 'ERROR', message: '消息格式无效' });
          return;
        }
        if (ev.data.length > 64 * 1024) {
          conn.send({ type: 'ERROR', message: '消息体积过大' });
          return;
        }
        if (!ev.data) return;
        const msg = JSON.parse(ev.data) as ClientMsg;
        this.manager.handleMessage(conn, msg);
      } catch {
        conn.send({ type: 'ERROR', message: '消息格式无效' });
      }
    });

    const cleanup = (): void => {
      this.manager.unregisterClient(conn);
    };
    server.addEventListener('close', cleanup);
    server.addEventListener('error', cleanup);

    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const stub = env.LOBBY_HUB.getByName('global-lobby');

    if (url.pathname === '/ws') {
      return stub.fetch(request);
    }

    if (url.pathname === '/api/telemetry' && request.method === 'POST') {
      const raw = await request.text();
      if (raw.length > 16_384) {
        return Response.json({ ok: false, error: 'PAYLOAD_TOO_LARGE' }, { status: 413, headers: NO_STORE });
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return Response.json({ ok: false, error: 'BAD_JSON' }, { status: 400, headers: NO_STORE });
      }
      return stub.fetch('https://lobby-hub/internal/telemetry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: parsed, network: extractNetworkMeta(request) }),
      });
    }

    if (url.pathname === '/api/ai-params' && request.method === 'GET') {
      return stub.fetch('https://lobby-hub/internal/ai-params', { method: 'GET' });
    }

    if (url.pathname === '/api/leaderboard' && request.method === 'GET') {
      return stub.fetch('https://lobby-hub/internal/leaderboard', { method: 'GET' });
    }

    if (url.pathname === '/api/stats/record' && request.method === 'POST') {
      return stub.fetch('https://lobby-hub/internal/stats/record', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: await request.text(),
      });
    }

    if (url.pathname === '/api/observer' && request.method === 'GET') {
      const denied = verifyObserverRequest(request, env.OBSERVER_KEY);
      if (denied) return denied;
      return stub.fetch('https://lobby-hub/internal/observer', { method: 'GET' });
    }

    if (url.pathname === '/api/admin/ai-params' && (request.method === 'PUT' || request.method === 'DELETE')) {
      const denied = verifyObserverRequest(request, env.OBSERVER_KEY);
      if (denied) return denied;
      return stub.fetch('https://lobby-hub/internal/ai-params', {
        method: request.method,
        headers: { 'Content-Type': 'application/json' },
        body: request.method === 'PUT' ? await request.text() : undefined,
      });
    }

    if (url.pathname === '/api/admin/issues' && (request.method === 'PATCH' || request.method === 'DELETE')) {
      const denied = verifyObserverRequest(request, env.OBSERVER_KEY);
      if (denied) return denied;
      return stub.fetch('https://lobby-hub/internal/issues', {
        method: request.method,
        headers: { 'Content-Type': 'application/json' },
        body: request.method === 'PATCH' ? await request.text() : undefined,
      });
    }

    if (url.pathname === '/api/lan-info') {
      return Response.json(
        {
          hostIps: [],
          port: url.port ? Number(url.port) : 443,
          urls: [url.origin],
        },
        { headers: NO_STORE },
      );
    }

    return Response.json({ ok: true, service: 'guandan-maxedout-hub' }, { headers: NO_STORE });
  },
};
