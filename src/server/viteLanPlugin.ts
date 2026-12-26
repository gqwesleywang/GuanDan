/**
 * Vite dev / preview 局域网联机插件：自动挂载 `/ws`、`/api/rooms`、`/api/lan-info`、`/api/leaderboard`、`/api/stats`。
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import type { Plugin, PreviewServer, ViteDevServer } from 'vite';
import type { ClientMsg, ServerMsg } from '../shared/lanProtocol.ts';
import type { RoundRecordInput } from '../shared/leaderboard.ts';
import {
  ObserverStore,
  constantTimeEqual,
  sanitizeTelemetryEvent,
} from '../shared/observer.ts';
import type { IssueStatus } from '../shared/observer.ts';
import { RoomManager } from './roomManager.ts';
import type { ClientConnection } from './roomManager.ts';
import { StatsStore } from './statsStore.ts';
import {
  WS_OP_BIN,
  WS_OP_CLOSE,
  WS_OP_CONT,
  WS_OP_PING,
  WS_OP_PONG,
  WS_OP_TEXT,
  computeAcceptKey,
  decodeWsFrames,
  encodeCloseFrame,
  encodePongFrame,
  encodeTextFrame,
} from './wsCodec.ts';

interface MinimalHttpServer {
  on(event: 'upgrade', listener: (req: IncomingMessage, socket: Duplex, head: Buffer) => void): unknown;
  on(event: 'close', listener: () => void): unknown;
  address(): AddressInfo | string | null;
}

export function getLanIpv4Addresses(): string[] {
  const nets = os.networkInterfaces();
  const out: string[] = [];
  for (const list of Object.values(nets)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family === 'IPv4' && !info.internal) out.push(info.address);
    }
  }
  const rank = (ip: string): number =>
    ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3;
  return out.sort((a, b) => rank(a) - rank(b));
}

export function attachLanToHttpServer(
  httpServer: MinimalHttpServer,
  rooms?: RoomManager,
  statsStore: StatsStore = new StatsStore(),
  observer: ObserverStore = new ObserverStore(null),
): {
  rooms: RoomManager;
  statsStore: StatsStore;
  observer: ObserverStore;
  handleHttpApi: (req: IncomingMessage, res: ServerResponse) => boolean;
} {
  const activeObserver = rooms?.observer ?? observer;
  const roomMgr = rooms ?? new RoomManager({ statsStore, observer: activeObserver });
  const attachedKey = Symbol.for('happy-guandan.lan-ws-attached');
  const tagged = httpServer as unknown as Record<symbol, boolean>;

  if (!tagged[attachedKey]) {
    tagged[attachedKey] = true;

    httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const urlPath = (req.url ?? '').split('?')[0];
      if (urlPath !== '/ws') return;

      const key = req.headers['sec-websocket-key'];
      if (typeof key !== 'string' || key.length === 0) {
        socket.destroy();
        return;
      }

      socket.write(
        [
          'HTTP/1.1 101 Switching Protocols',
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Accept: ${computeAcceptKey(key)}`,
          '',
          '',
        ].join('\r\n'),
      );

      let closed = false;
      let recvBuf: Buffer = head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);
      let fragOp = 0;
      let fragChunks: Buffer[] = [];
      let fragBytes = 0;
      const MAX_FRAG_BYTES = 64 * 1024;

      const conn: ClientConnection = {
        send(msg: ServerMsg): void {
          if (closed || socket.destroyed) return;
          socket.write(encodeTextFrame(JSON.stringify(msg)));
        },
        close(): void {
          if (closed) return;
          closed = true;
          if (!socket.destroyed) socket.end(encodeCloseFrame(1000));
        },
      };

      const cleanup = (): void => {
        if (closed) return;
        closed = true;
        roomMgr.unregisterClient(conn);
      };

      const remoteIp = (req.socket?.remoteAddress ?? '').replace(/^::ffff:/, '');
      roomMgr.registerClient(conn, {
        ip: remoteIp,
        country: '',
        region: '',
        city: remoteIp === '127.0.0.1' || remoteIp === '::1' ? '本机局域网' : '局域网',
        isp: 'LAN',
      });

      const processBuffer = (): void => {
        try {
          if (recvBuf.length > MAX_FRAG_BYTES * 2) {
            recvBuf = Buffer.alloc(0);
            throw new Error('消息体积超出限制');
          }
          const { frames, rest } = decodeWsFrames(recvBuf);
          recvBuf = rest;
          for (const frame of frames) {
            if (frame.payload.length > MAX_FRAG_BYTES) {
              throw new Error('单帧消息体积超出限制');
            }
            if (frame.opcode === WS_OP_PING) {
              if (!closed && !socket.destroyed) socket.write(encodePongFrame(frame.payload));
              continue;
            }
            if (frame.opcode === WS_OP_PONG) continue;
            if (frame.opcode === WS_OP_CLOSE) {
              if (!closed && !socket.destroyed) socket.end(encodeCloseFrame(1000));
              cleanup();
              return;
            }
            if (frame.opcode === WS_OP_TEXT || frame.opcode === WS_OP_BIN) {
              if (frame.fin) {
                roomMgr.handleMessage(conn, JSON.parse(frame.payload.toString('utf8')) as ClientMsg);
              } else {
                fragOp = frame.opcode;
                fragChunks = [frame.payload];
                fragBytes = frame.payload.length;
              }
              continue;
            }
            if (frame.opcode === WS_OP_CONT && fragOp !== 0) {
              fragBytes += frame.payload.length;
              if (fragBytes > MAX_FRAG_BYTES) {
                fragOp = 0;
                fragChunks = [];
                fragBytes = 0;
                throw new Error('WebSocket fragmented payload exceeds limit');
              }
              fragChunks.push(frame.payload);
              if (frame.fin) {
                const text = Buffer.concat(fragChunks).toString('utf8');
                fragOp = 0;
                fragChunks = [];
                fragBytes = 0;
                roomMgr.handleMessage(conn, JSON.parse(text) as ClientMsg);
              }
            }
          }
        } catch (err) {
          conn.send({
            type: 'ERROR',
            message: err instanceof Error ? err.message : '消息解析错误',
          });
        }
      };

      if (recvBuf.length > 0) processBuffer();
      socket.on('data', (chunk: Buffer) => {
        recvBuf = recvBuf.length > 0 ? Buffer.concat([recvBuf, chunk]) : chunk;
        processBuffer();
      });
      socket.on('close', cleanup);
      socket.on('error', cleanup);
    });

    httpServer.on('close', () => roomMgr.dispose());
  }

  const checkLocalAdminAuth = (req: IncomingMessage, res: ServerResponse): boolean => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const expected = process.env.OBSERVER_KEY?.trim() ?? '';
    if (!expected) {
      res.statusCode = 503;
      res.end(
        JSON.stringify({
          ok: false,
          code: 'OBSERVER_KEY_NOT_CONFIGURED',
          message: '本地服务尚未配置 OBSERVER_KEY 环境变量，暂禁止访问私有后台。',
        }),
      );
      return false;
    }
    const provided = (
      (typeof req.headers['x-observer-key'] === 'string' ? req.headers['x-observer-key'] : '') ||
      (typeof req.headers.authorization === 'string'
        ? req.headers.authorization.replace(/^Bearer\s+/i, '')
        : '')
    ).trim();
    if (!provided || !constantTimeEqual(provided, expected)) {
      res.statusCode = 401;
      res.end(JSON.stringify({ ok: false, code: 'UNAUTHORIZED', message: '后台口令无效或缺失' }));
      return false;
    }
    return true;
  };

  const readJsonBody = (
    req: IncomingMessage,
    maxBytes: number,
    onDone: (err: { status: number; message: string } | null, parsed?: unknown) => void,
  ): void => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes <= maxBytes) chunks.push(chunk);
    });
    req.on('end', () => {
      if (totalBytes > maxBytes) {
        onDone({ status: 413, message: 'PAYLOAD_TOO_LARGE' });
        return;
      }
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        onDone(null, text.trim() ? JSON.parse(text) : {});
      } catch {
        onDone({ status: 400, message: 'BAD_JSON' });
      }
    });
  };

  const handleHttpApi = (req: IncomingMessage, res: ServerResponse): boolean => {
    const pathname = (req.url ?? '').split('?')[0];
    if (pathname === '/api/telemetry' && req.method === 'POST') {
      readJsonBody(req, 16_384, (err, parsed) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        if (err) {
          res.statusCode = err.status;
          res.end(JSON.stringify({ ok: false, error: err.message }));
          return;
        }
        const evt = sanitizeTelemetryEvent(parsed);
        if (!evt) {
          res.statusCode = 400;
          res.end(JSON.stringify({ ok: false, error: 'INVALID_TELEMETRY' }));
          return;
        }
        const remoteIp = (req.socket?.remoteAddress ?? '').replace(/^::ffff:/, '');
        activeObserver.ingestClientEvent(evt, {
          ip: remoteIp,
          country: '',
          region: '',
          city: remoteIp === '127.0.0.1' || remoteIp === '::1' ? '本机局域网' : '局域网',
          isp: 'LAN',
        });
        res.statusCode = 200;
        res.end(JSON.stringify({ ok: true }));
      });
      return true;
    }
    if (pathname === '/api/ai-params' && req.method === 'GET') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(activeObserver.getAiParamsSnapshot()));
      return true;
    }
    if (pathname === '/api/observer' && req.method === 'GET') {
      if (!checkLocalAdminAuth(req, res)) return true;
      const data = activeObserver.buildDashboard({
        activeRooms: roomMgr.listSummaries(),
        liveRoomDetails: roomMgr.listLiveRoomDetails(),
      });
      res.statusCode = 200;
      res.end(JSON.stringify(data));
      return true;
    }
    if (pathname === '/api/admin/ai-params' && req.method === 'PUT') {
      if (!checkLocalAdminAuth(req, res)) return true;
      readJsonBody(req, 16_384, (err, parsed) => {
        if (err) {
          res.statusCode = err.status;
          res.end(JSON.stringify({ ok: false, error: err.message }));
          return;
        }
        const snap = activeObserver.saveAiParams((parsed as { params?: unknown })?.params ?? parsed);
        res.statusCode = 200;
        res.end(JSON.stringify({ ok: true, ...snap }));
      });
      return true;
    }
    if (pathname === '/api/admin/ai-params' && req.method === 'DELETE') {
      if (!checkLocalAdminAuth(req, res)) return true;
      const snap = activeObserver.resetAiParams();
      res.statusCode = 200;
      res.end(JSON.stringify({ ok: true, ...snap }));
      return true;
    }
    if (pathname === '/api/admin/issues' && req.method === 'PATCH') {
      if (!checkLocalAdminAuth(req, res)) return true;
      readJsonBody(req, 8192, (err, parsed) => {
        if (err) {
          res.statusCode = err.status;
          res.end(JSON.stringify({ ok: false, error: err.message }));
          return;
        }
        const body = parsed as { id?: string; status?: IssueStatus };
        if (typeof body?.id !== 'string' || (body.status !== 'open' && body.status !== 'resolved')) {
          res.statusCode = 400;
          res.end(JSON.stringify({ ok: false, error: 'INVALID_PARAMS' }));
          return;
        }
        const updated = activeObserver.updateIssueStatus(body.id, body.status);
        res.statusCode = updated ? 200 : 404;
        res.end(JSON.stringify({ ok: updated }));
      });
      return true;
    }
    if (pathname === '/api/admin/issues' && req.method === 'DELETE') {
      if (!checkLocalAdminAuth(req, res)) return true;
      const removed = activeObserver.clearResolvedIssues();
      res.statusCode = 200;
      res.end(JSON.stringify({ ok: true, removed }));
      return true;
    }
    if (pathname === '/api/rooms') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ rooms: roomMgr.listSummaries() }));
      return true;
    }
    if (pathname === '/api/leaderboard') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(statsStore.getLeaderboard()));
      return true;
    }
    if (pathname === '/api/stats') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(statsStore.getFullStats()));
      return true;
    }
    if (pathname === '/api/stats/record' && req.method === 'POST') {
      let body = '';
      let tooLarge = false;
      req.on('data', (chunk: Buffer) => {
        if (body.length + chunk.length > 8192) {
          tooLarge = true;
          return;
        }
        body += chunk.toString('utf8');
      });
      req.on('end', () => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        if (tooLarge) {
          res.statusCode = 413;
          res.end(JSON.stringify({ error: '请求体过大' }));
          return;
        }
        try {
          const parsed = JSON.parse(body) as Partial<RoundRecordInput>;
          if (
            typeof parsed.playerName !== 'string' ||
            (parsed.mode !== 'classicA' && parsed.mode !== 'fastFour') ||
            (parsed.difficulty !== 'easy' &&
              parsed.difficulty !== 'normal' &&
              parsed.difficulty !== 'hard' &&
              parsed.difficulty !== 'master') ||
            typeof parsed.won !== 'boolean'
          ) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: '无效战绩参数' }));
            return;
          }
          const entry = statsStore.recordRound({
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
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, entry, leaderboard: statsStore.getLeaderboard() }));
        } catch {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'JSON 解析失败' }));
        }
      });
      return true;
    }
    if (pathname === '/api/lan-info') {
      const addr = httpServer.address();
      const port = typeof addr === 'object' && addr !== null ? addr.port : 0;
      const hostHeader = req.headers.host ?? '';
      const hostIps = getLanIpv4Addresses();
      const remoteAddr = req.socket?.remoteAddress ?? '';
      const isLocalClient =
        remoteAddr === '127.0.0.1' ||
        remoteAddr === '::1' ||
        remoteAddr === '::ffff:127.0.0.1' ||
        hostIps.some((ip) => remoteAddr === ip || remoteAddr === `::ffff:${ip}`);
      const localDeviceName = isLocalClient
        ? os.hostname().replace(/\.local$/i, '').trim().slice(0, 14) || undefined
        : undefined;
      const urls =
        port > 0
          ? hostIps.map((ip) => `http://${ip}:${port}`)
          : hostHeader
            ? [`http://${hostHeader}`]
            : [];
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(
        JSON.stringify({ hostIps, port, urls, ...(localDeviceName ? { localDeviceName } : {}) }),
      );
      return true;
    }
    return false;
  };

  return { rooms: roomMgr, statsStore, observer: activeObserver, handleHttpApi };
}

function mountConnect(
  middlewares: {
    use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => unknown;
  },
  httpServer: MinimalHttpServer | null,
): void {
  if (httpServer === null) return;
  const { handleHttpApi } = attachLanToHttpServer(httpServer);
  middlewares.use((req, res, next) => {
    if (!handleHttpApi(req, res)) next();
  });
}

export function lanServerPlugin(): Plugin {
  return {
    name: 'happy-guandan-lan-server',
    configureServer(server: ViteDevServer) {
      mountConnect(server.middlewares, server.httpServer);
    },
    configurePreviewServer(server: PreviewServer) {
      mountConnect(server.middlewares, server.httpServer);
    },
  };
}
