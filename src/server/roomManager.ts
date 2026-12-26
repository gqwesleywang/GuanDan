/**
 * 满级掼蛋局域网联机房间管理器（纯 Node / 零 DOM 依赖，可单测）。
 */

import { randomInt, randomUUID } from 'node:crypto';
import { ALL_SEATS, isValidCardId, teamOf } from '../engine/cards.ts';
import { configForMode } from '../engine/config.ts';
import { createMatch, reduce, startNextRound, totalCardsInGame } from '../engine/game.ts';
import { aiAction } from '../engine/rules/ai.ts';
import type { Action, AiDifficulty, ComboType, GameEvent, GameState, MatchMode, Seat } from '../engine/types.ts';
import type { StatsStore } from './statsStore.ts';
import {
  AI_SPEED_DELAY_MS,
  maskEventsForSeat,
  maskGameStateForSeat,
} from '../shared/lanProtocol.ts';
import type {
  AiSpeed,
  ClientMsg,
  RoomSeatInfo,
  RoomSnapshot,
  RoomSummary,
  ServerMsg,
} from '../shared/lanProtocol.ts';
import { computePointsDelta } from '../shared/leaderboard.ts';
import { sanitizeDeviceTelemetry } from '../shared/observer.ts';
import type { NetworkMeta, ObserverLiveRoom, ObserverStore } from '../shared/observer.ts';

export interface ClientConnection {
  send(msg: ServerMsg): void;
  close(): void;
}

interface InternalSeat extends RoomSeatInfo {
  token: string | null;
  clientId: string | null;
  consecutiveTimeouts: number;
}

interface InternalRoom {
  id: string;
  code: string;
  name: string;
  hostSeat: Seat;
  phase: 'lobby' | 'playing' | 'ended';
  seats: [InternalSeat, InternalSeat, InternalSeat, InternalSeat];
  aiSpeed: AiSpeed;
  aiDifficulty: AiDifficulty;
  matchMode: MatchMode;
  round: number;
  dealSeq: number;
  game: GameState | null;
  lastEvents: GameEvent[];
  aiTimer: ReturnType<typeof setTimeout> | null;
  humanTimer: ReturnType<typeof setTimeout> | null;
  turnDeadline: number | null;
  pruneTimer: ReturnType<typeof setTimeout> | null;
  roundBombs: [number, number, number, number];
  roundAntiTribute: [boolean, boolean, boolean, boolean];
}

interface ClientBinding {
  conn: ClientConnection;
  roomId: string | null;
  playerId: string | null;
  clientId: string | null;
  network: NetworkMeta;
  rateTokens: number;
  lastRateTs: number;
  violations: number;
}

const SEAT_EMPTY_LABELS = ['南 · 空位', '东 · 空位', '北 · 空位', '西 · 空位'] as const;
const CONSECUTIVE_TIMEOUT_LIMIT = 3;
const MAX_ROOMS = 64;
const RATE_BURST = 28;
const RATE_PER_SEC = 14;
const MAX_VIOLATIONS = 12;
const COMBO_TYPES = new Set<string>([
  'single',
  'pair',
  'triple',
  'fullHouse',
  'straight',
  'tube',
  'plate',
  'bomb',
  'straightFlush',
  'kingBomb',
]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isValidSeat(v: unknown): v is Seat {
  return v === 0 || v === 1 || v === 2 || v === 3;
}

function isValidSpeed(v: unknown): v is AiSpeed {
  return v === 'slow' || v === 'normal' || v === 'fast';
}

function isValidDifficulty(v: unknown): v is AiDifficulty {
  return v === 'easy' || v === 'normal' || v === 'hard' || v === 'master';
}

function isValidMatchMode(v: unknown): v is MatchMode {
  return v === 'classicA' || v === 'fastFour';
}

function isValidAction(v: unknown): v is Action {
  if (!isRecord(v) || typeof v.t !== 'string' || !isValidSeat(v.seat)) return false;
  switch (v.t) {
    case 'tribute':
    case 'returnTribute':
      return isValidCardId(v.card);
    case 'play':
      return (
        Array.isArray(v.cards) &&
        v.cards.length > 0 &&
        v.cards.length <= 10 &&
        v.cards.every(isValidCardId) &&
        (v.comboType === undefined || (typeof v.comboType === 'string' && COMBO_TYPES.has(v.comboType))) &&
        (v.mainPower === undefined || typeof v.mainPower === 'number')
      );
    case 'pass':
      return true;
    default:
      return false;
  }
}

function sanitizeName(raw: string | undefined, fallback: string): string {
  const s = (raw ?? '').trim().slice(0, 12);
  return s.length > 0 ? s : fallback;
}

function randomSeed(): number {
  return randomInt(1, 1_000_000_000);
}

function createEmptySeat(seat: Seat): InternalSeat {
  return {
    seat,
    mode: 'empty',
    playerId: null,
    name: SEAT_EMPTY_LABELS[seat],
    ready: false,
    connected: false,
    isHost: false,
    trustee: false,
    token: null,
    clientId: null,
    consecutiveTimeouts: 0,
  };
}

const EMPTY_NET: NetworkMeta = { ip: '', country: '', region: '', city: '', isp: '' };

export class RoomManager {
  private readonly rooms = new Map<string, InternalRoom>();
  private readonly byCode = new Map<string, string>();
  private readonly clients = new Map<ClientConnection, ClientBinding>();
  private readonly playerConns = new Map<string, ClientConnection>();
  private readonly humanTimeoutMs: number;
  private readonly disconnectedPruneMs: number;
  private readonly allowClientSeed: boolean;
  private readonly statsStore: StatsStore | null;
  readonly observer: ObserverStore | null;

  constructor(opts?: {
    humanTimeoutMs?: number;
    disconnectedPruneMs?: number;
    allowClientSeed?: boolean;
    statsStore?: StatsStore | null;
    observer?: ObserverStore | null;
  }) {
    this.humanTimeoutMs = opts?.humanTimeoutMs ?? 25_000;
    this.disconnectedPruneMs = opts?.disconnectedPruneMs ?? 10 * 60 * 1000;
    this.allowClientSeed = opts?.allowClientSeed ?? false;
    this.statsStore = opts?.statsStore ?? null;
    this.observer = opts?.observer ?? null;
  }

  registerClient(conn: ClientConnection, network: NetworkMeta = EMPTY_NET): void {
    this.clients.set(conn, {
      conn,
      roomId: null,
      playerId: null,
      clientId: null,
      network,
      rateTokens: RATE_BURST,
      lastRateTs: Date.now(),
      violations: 0,
    });
    conn.send({ type: 'ROOM_LIST', rooms: this.listSummaries() });
  }

  unregisterClient(conn: ClientConnection): void {
    const binding = this.clients.get(conn);
    if (!binding) return;
    this.clients.delete(conn);

    if (binding.clientId) {
      this.observer?.setWsPresence(binding.clientId, null);
    }

    if (binding.playerId !== null && this.playerConns.get(binding.playerId) === conn) {
      this.playerConns.delete(binding.playerId);
    }
    if (binding.roomId === null || binding.playerId === null) return;
    const room = this.rooms.get(binding.roomId);
    if (!room) return;

    const seat = room.seats.find((s) => s.playerId === binding.playerId);
    if (!seat) return;

    if (room.phase === 'lobby') {
      this.removeHumanFromLobby(room, seat.seat);
    } else {
      seat.connected = false;
      this.syncHostOnDisconnect(room);
      this.scheduleNextAutoStep(room);
      this.broadcastRoomState(room);
      this.schedulePruneIfAllOffline(room);
    }
    this.broadcastRoomList();
  }

  private consumeRateToken(conn: ClientConnection): boolean {
    const b = this.clients.get(conn);
    if (!b) return false;
    const now = Date.now();
    const elapsed = Math.max(0, (now - b.lastRateTs) / 1000);
    b.rateTokens = Math.min(RATE_BURST, b.rateTokens + elapsed * RATE_PER_SEC);
    b.lastRateTs = now;
    if (b.rateTokens < 1) return false;
    b.rateTokens -= 1;
    return true;
  }

  private recordViolation(conn: ClientConnection, reason: string): void {
    const b = this.clients.get(conn);
    conn.send({ type: 'ERROR', message: reason });
    if (!b) return;
    b.violations += 1;
    if (b.violations >= MAX_VIOLATIONS) {
      conn.close();
      this.unregisterClient(conn);
    }
  }

  handleMessage(conn: ClientConnection, msg: ClientMsg): void {
    if (!this.consumeRateToken(conn)) {
      this.recordViolation(conn, '操作过于频繁，请稍候');
      return;
    }
    if (!isRecord(msg) || typeof msg.type !== 'string') {
      this.recordViolation(conn, '无效消息格式');
      return;
    }
    try {
      switch (msg.type) {
        case 'IDENTIFY':
          this.handleIdentify(conn, msg);
          return;
        case 'LIST_ROOMS':
          conn.send({ type: 'ROOM_LIST', rooms: this.listSummaries() });
          return;
        case 'CREATE_ROOM':
          this.handleCreateRoom(conn, msg);
          return;
        case 'JOIN_ROOM':
          if (typeof msg.code !== 'string') {
            conn.send({ type: 'ERROR', message: '无效房号' });
            return;
          }
          this.handleJoinRoom(conn, msg);
          return;
        case 'RECONNECT':
          if (typeof msg.roomId !== 'string' || typeof msg.token !== 'string') {
            conn.send({ type: 'LEFT_ROOM' });
            return;
          }
          this.handleReconnect(conn, msg);
          return;
        case 'LEAVE_ROOM':
          this.handleLeaveRoom(conn);
          return;
        case 'SET_READY':
          if (typeof msg.ready === 'boolean') this.handleSetReady(conn, msg.ready);
          return;
        case 'SWITCH_SEAT':
          if (isValidSeat(msg.seat)) this.handleSwitchSeat(conn, msg.seat);
          return;
        case 'SET_SEAT_AI':
          if (isValidSeat(msg.seat) && typeof msg.enabled === 'boolean') {
            this.handleSetSeatAi(conn, msg.seat, msg.enabled);
          }
          return;
        case 'UPDATE_ROOM_SPEED':
          if (isValidSpeed(msg.aiSpeed)) this.handleUpdateSpeed(conn, msg.aiSpeed);
          return;
        case 'UPDATE_ROOM_DIFFICULTY':
          if (isValidDifficulty(msg.aiDifficulty)) this.handleUpdateDifficulty(conn, msg.aiDifficulty);
          return;
        case 'UPDATE_ROOM_MODE':
          if (isValidMatchMode(msg.matchMode)) this.handleUpdateMode(conn, msg.matchMode);
          return;
        case 'START_GAME':
          this.handleStartGame(conn, typeof msg.seed === 'number' ? msg.seed : undefined);
          return;
        case 'GAME_ACTION':
          if (!isValidAction(msg.action)) {
            this.recordViolation(conn, '无效出牌动作');
            return;
          }
          this.handleGameAction(conn, msg.action);
          return;
        case 'NEXT_ROUND':
          this.handleNextRound(conn, typeof msg.seed === 'number' ? msg.seed : undefined);
          return;
        case 'RESET_MATCH':
          this.handleResetMatch(conn, typeof msg.seed === 'number' ? msg.seed : undefined);
          return;
      }
    } catch (err) {
      this.recordViolation(conn, err instanceof Error ? err.message : '操作失败');
    }
  }

  listSummaries(): RoomSummary[] {
    const list: RoomSummary[] = [];
    for (const r of this.rooms.values()) {
      const host = r.seats[r.hostSeat];
      list.push({
        id: r.id,
        code: r.code,
        name: r.name,
        phase: r.phase,
        round: r.round,
        humanCount: r.seats.filter((s) => s.mode === 'human').length,
        aiCount: r.seats.filter((s) => s.mode === 'ai').length,
        hostName: host.name,
        matchMode: r.matchMode,
      });
    }
    return list;
  }

  listLiveRoomDetails(): ObserverLiveRoom[] {
    const out: ObserverLiveRoom[] = [];
    for (const r of this.rooms.values()) {
      out.push({
        code: r.code,
        name: r.name,
        phase: r.phase,
        round: r.round,
        matchMode: r.matchMode,
        aiDifficulty: r.aiDifficulty,
        seats: r.seats.map((s) => ({
          seat: s.seat,
          mode: s.mode,
          name: s.name,
          connected: s.connected,
          isHost: s.isHost,
          clientId: s.clientId,
        })) as ObserverLiveRoom['seats'],
      });
    }
    return out;
  }

  private handleIdentify(
    conn: ClientConnection,
    msg: Extract<ClientMsg, { type: 'IDENTIFY' }>,
  ): void {
    const binding = this.clients.get(conn);
    if (!binding) return;
    const dev = sanitizeDeviceTelemetry(msg.device);
    if (!dev) return;
    binding.clientId = dev.clientId;
    const room = binding.roomId ? this.rooms.get(binding.roomId) : null;
    const activity = room
      ? room.phase === 'playing'
        ? `房间 #${room.code} 对局中`
        : room.phase === 'ended'
          ? `房间 #${room.code} 结算`
          : `房间 #${room.code} 等候`
      : '大厅空闲';
    if (room && binding.playerId) {
      const seat = room.seats.find((s) => s.playerId === binding.playerId);
      if (seat) seat.clientId = dev.clientId;
    }
    this.observer?.recordVisit(dev, binding.network, activity, Date.now(), false);
    this.observer?.setWsPresence(dev.clientId, activity);
  }

  dispose(): void {
    for (const r of this.rooms.values()) {
      this.clearTimers(r);
    }
    this.rooms.clear();
    this.byCode.clear();
    this.clients.clear();
    this.playerConns.clear();
  }

  /* ---------------- 内部辅助 ---------------- */

  private clearTimers(room: InternalRoom): void {
    if (room.aiTimer !== null) {
      clearTimeout(room.aiTimer);
      room.aiTimer = null;
    }
    if (room.humanTimer !== null) {
      clearTimeout(room.humanTimer);
      room.humanTimer = null;
    }
    if (room.pruneTimer !== null) {
      clearTimeout(room.pruneTimer);
      room.pruneTimer = null;
    }
    room.turnDeadline = null;
  }

  private nextRoomCode(): string {
    for (let i = 0; i < 64; i++) {
      const code = String(randomInt(1000, 10000));
      if (!this.byCode.has(code)) return code;
    }
    return String(randomInt(10000, 99999));
  }

  private getClientRoom(conn: ClientConnection): { room: InternalRoom; seat: InternalSeat } {
    const binding = this.clients.get(conn);
    if (!binding || binding.roomId === null || binding.playerId === null) {
      throw new Error('当前不在房间内');
    }
    const room = this.rooms.get(binding.roomId);
    if (!room) throw new Error('房间不存在');
    const seat = room.seats.find((s) => s.playerId === binding.playerId);
    if (!seat) throw new Error('座位信息失效');
    return { room, seat };
  }

  private handleCreateRoom(
    conn: ClientConnection,
    msg: Extract<ClientMsg, { type: 'CREATE_ROOM' }>,
  ): void {
    const binding = this.clients.get(conn);
    if (!binding) return;
    if (this.rooms.size >= MAX_ROOMS && binding.roomId === null) {
      throw new Error('房间数量已达上限');
    }
    if (binding.roomId !== null) this.handleLeaveRoom(conn);

    const id = randomUUID();
    const code = this.nextRoomCode();
    const playerId = randomUUID();
    const token = randomUUID();
    const playerName = sanitizeName(msg.playerName, '房主');
    const roomName = sanitizeName(msg.name, `${playerName}的牌桌`);

    const seats: [InternalSeat, InternalSeat, InternalSeat, InternalSeat] = [
      createEmptySeat(0),
      createEmptySeat(1),
      createEmptySeat(2),
      createEmptySeat(3),
    ];
    seats[0] = {
      seat: 0,
      mode: 'human',
      playerId,
      name: playerName,
      ready: true,
      connected: true,
      isHost: true,
      trustee: false,
      token,
      clientId: binding.clientId,
      consecutiveTimeouts: 0,
    };

    const room: InternalRoom = {
      id,
      code,
      name: roomName,
      hostSeat: 0,
      phase: 'lobby',
      seats,
      aiSpeed: isValidSpeed(msg.aiSpeed) ? msg.aiSpeed : 'normal',
      aiDifficulty: isValidDifficulty(msg.aiDifficulty) ? msg.aiDifficulty : 'normal',
      matchMode: isValidMatchMode(msg.matchMode) ? msg.matchMode : 'classicA',
      round: 0,
      dealSeq: 0,
      game: null,
      lastEvents: [],
      aiTimer: null,
      humanTimer: null,
      turnDeadline: null,
      pruneTimer: null,
      roundBombs: [0, 0, 0, 0],
      roundAntiTribute: [false, false, false, false],
    };

    this.rooms.set(id, room);
    this.byCode.set(code, id);
    binding.roomId = id;
    binding.playerId = playerId;
    this.playerConns.set(playerId, conn);
    if (binding.clientId) {
      this.observer?.setWsPresence(binding.clientId, `房间 #${code} 等候`);
    }

    this.broadcastRoomState(room);
    this.broadcastRoomList();
  }

  private handleJoinRoom(
    conn: ClientConnection,
    msg: Extract<ClientMsg, { type: 'JOIN_ROOM' }>,
  ): void {
    const binding = this.clients.get(conn);
    if (!binding) return;
    const code = msg.code.trim();
    const roomId = this.byCode.get(code);
    if (!roomId) throw new Error('未找到对应房号');
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('房间已关闭');
    if (room.phase !== 'lobby') throw new Error('牌局已开始');

    if (binding.roomId !== null && binding.roomId !== roomId) {
      this.handleLeaveRoom(conn);
    }

    const preferred = msg.preferredSeat;
    let targetSeat: InternalSeat | undefined;
    if (preferred !== undefined && room.seats[preferred].mode !== 'human') {
      targetSeat = room.seats[preferred];
    } else {
      // 优先坐对家(2)方便双人组队，其次 1、3、0
      for (const s of [2, 1, 3, 0] as const) {
        if (room.seats[s].mode === 'empty') {
          targetSeat = room.seats[s];
          break;
        }
      }
      if (!targetSeat) {
        targetSeat = room.seats.find((s) => s.mode !== 'human');
      }
    }
    if (!targetSeat) throw new Error('房间已满');

    const playerId = randomUUID();
    const token = randomUUID();
    const name = sanitizeName(msg.playerName, `玩家${targetSeat.seat + 1}`);
    room.seats[targetSeat.seat] = {
      seat: targetSeat.seat,
      mode: 'human',
      playerId,
      name,
      ready: false,
      connected: true,
      isHost: false,
      trustee: false,
      token,
      clientId: binding.clientId,
      consecutiveTimeouts: 0,
    };

    binding.roomId = room.id;
    binding.playerId = playerId;
    this.playerConns.set(playerId, conn);
    if (binding.clientId) {
      this.observer?.setWsPresence(binding.clientId, `房间 #${room.code} 等候`);
    }

    this.broadcastRoomState(room);
    this.broadcastRoomList();
  }

  private handleReconnect(
    conn: ClientConnection,
    msg: Extract<ClientMsg, { type: 'RECONNECT' }>,
  ): void {
    const binding = this.clients.get(conn);
    if (!binding) return;
    const room = this.rooms.get(msg.roomId);
    if (!room) {
      conn.send({ type: 'LEFT_ROOM' });
      return;
    }
    const seat = room.seats.find((s) => s.mode === 'human' && s.token === msg.token);
    if (!seat || seat.playerId === null) {
      conn.send({ type: 'LEFT_ROOM' });
      return;
    }

    if (room.pruneTimer !== null) {
      clearTimeout(room.pruneTimer);
      room.pruneTimer = null;
    }
    seat.connected = true;
    seat.trustee = false;
    seat.consecutiveTimeouts = 0;

    binding.roomId = room.id;
    binding.playerId = seat.playerId;
    if (binding.clientId && !seat.clientId) seat.clientId = binding.clientId;
    this.playerConns.set(seat.playerId, conn);
    if (seat.clientId) {
      this.observer?.setWsPresence(
        seat.clientId,
        room.phase === 'playing' ? `房间 #${room.code} 对局中` : `房间 #${room.code} 等候`,
      );
    }

    this.scheduleNextAutoStep(room);
    this.broadcastRoomState(room);
  }

  private handleLeaveRoom(conn: ClientConnection): void {
    const binding = this.clients.get(conn);
    if (!binding || binding.roomId === null || binding.playerId === null) return;
    const room = this.rooms.get(binding.roomId);
    const playerId = binding.playerId;

    binding.roomId = null;
    binding.playerId = null;
    if (this.playerConns.get(playerId) === conn) {
      this.playerConns.delete(playerId);
    }

    conn.send({ type: 'LEFT_ROOM' });

    if (!room) return;
    const seat = room.seats.find((s) => s.playerId === playerId);
    if (!seat) return;

    if (room.phase === 'lobby') {
      this.removeHumanFromLobby(room, seat.seat);
    } else {
      // 对局中主动离开：该座转由电脑接管，保证其余真人继续打完
      room.seats[seat.seat] = {
        seat: seat.seat,
        mode: 'ai',
        playerId: null,
        name: '电脑',
        ready: true,
        connected: false,
        isHost: false,
        trustee: false,
        token: null,
        clientId: null,
        consecutiveTimeouts: 0,
      };
      this.syncHostOnDisconnect(room);
      const anyHuman = room.seats.some((s) => s.mode === 'human');
      if (!anyHuman) {
        this.destroyRoom(room);
      } else {
        this.broadcastRoomState(room);
        this.scheduleNextAutoStep(room);
      }
    }
    this.broadcastRoomList();
  }

  private removeHumanFromLobby(room: InternalRoom, seatIdx: Seat): void {
    const wasHost = room.hostSeat === seatIdx;
    room.seats[seatIdx] = createEmptySeat(seatIdx);
    const nextHuman = room.seats.find((s) => s.mode === 'human');
    if (!nextHuman) {
      this.destroyRoom(room);
      return;
    }
    if (wasHost) {
      room.hostSeat = nextHuman.seat;
      nextHuman.isHost = true;
      nextHuman.ready = true;
    }
    this.broadcastRoomState(room);
  }

  private syncHostOnDisconnect(room: InternalRoom): void {
    const host = room.seats[room.hostSeat];
    if (host.mode === 'human' && host.connected) return;
    const candidate = room.seats.find((s) => s.mode === 'human' && s.connected);
    if (!candidate) return;
    host.isHost = false;
    room.hostSeat = candidate.seat;
    candidate.isHost = true;
  }

  private schedulePruneIfAllOffline(room: InternalRoom): void {
    const anyConnected = room.seats.some((s) => s.mode === 'human' && s.connected);
    if (anyConnected) return;
    if (room.pruneTimer !== null) return;
    room.pruneTimer = setTimeout(() => {
      const stillOffline = !room.seats.some((s) => s.mode === 'human' && s.connected);
      if (stillOffline) {
        this.destroyRoom(room);
        this.broadcastRoomList();
      }
    }, this.disconnectedPruneMs);
  }

  private destroyRoom(room: InternalRoom): void {
    this.clearTimers(room);
    this.rooms.delete(room.id);
    this.byCode.delete(room.code);
  }

  private handleSetReady(conn: ClientConnection, ready: boolean): void {
    const { room, seat } = this.getClientRoom(conn);
    if (room.phase !== 'lobby') return;
    if (seat.isHost) return;
    seat.ready = ready;
    this.broadcastRoomState(room);
  }

  private handleSwitchSeat(conn: ClientConnection, target: Seat): void {
    const { room, seat } = this.getClientRoom(conn);
    if (room.phase !== 'lobby') throw new Error('开局后不能换座');
    if (seat.seat === target) return;
    const dst = room.seats[target];
    if (dst.mode === 'human') throw new Error('该座位已有玩家');

    const prevSeat = seat.seat;
    const wasHost = seat.isHost;
    room.seats[target] = { ...seat, seat: target, isHost: wasHost };
    room.seats[prevSeat] =
      dst.mode === 'ai'
        ? { ...dst, seat: prevSeat }
        : createEmptySeat(prevSeat);
    if (wasHost) room.hostSeat = target;
    this.broadcastRoomState(room);
  }

  private handleSetSeatAi(conn: ClientConnection, target: Seat, enabled: boolean): void {
    const { room, seat } = this.getClientRoom(conn);
    if (!seat.isHost || room.phase !== 'lobby') return;
    const dst = room.seats[target];
    if (dst.mode === 'human') return;
    room.seats[target] = enabled
      ? {
          seat: target,
          mode: 'ai',
          playerId: null,
          name: '电脑',
          ready: true,
          connected: false,
          isHost: false,
          trustee: false,
          token: null,
          clientId: null,
          consecutiveTimeouts: 0,
        }
      : createEmptySeat(target);
    this.broadcastRoomState(room);
  }

  private handleUpdateSpeed(conn: ClientConnection, aiSpeed: AiSpeed): void {
    const { room, seat } = this.getClientRoom(conn);
    if (!seat.isHost) return;
    room.aiSpeed = aiSpeed;
    this.broadcastRoomState(room);
  }

  private handleUpdateDifficulty(conn: ClientConnection, aiDifficulty: AiDifficulty): void {
    const { room, seat } = this.getClientRoom(conn);
    if (!seat.isHost || room.phase !== 'lobby') return;
    room.aiDifficulty = aiDifficulty;
    this.broadcastRoomState(room);
  }

  private handleUpdateMode(conn: ClientConnection, matchMode: MatchMode): void {
    const { room, seat } = this.getClientRoom(conn);
    if (!seat.isHost || room.phase !== 'lobby') return;
    room.matchMode = matchMode;
    this.broadcastRoomState(room);
    this.broadcastRoomList();
  }

  private handleStartGame(conn: ClientConnection, clientSeed?: number): void {
    const { room, seat } = this.getClientRoom(conn);
    if (!seat.isHost) throw new Error('仅房主可以开始');
    if (room.phase !== 'lobby') throw new Error('牌局已开始');

    const unready = room.seats.some((s) => s.mode === 'human' && !s.isHost && !s.ready);
    if (unready) throw new Error('尚有玩家未准备');

    for (const s of ALL_SEATS) {
      if (room.seats[s].mode === 'empty') {
        room.seats[s] = {
          seat: s,
          mode: 'ai',
          playerId: null,
          name: '电脑',
          ready: true,
          connected: false,
          isHost: false,
          trustee: false,
          token: null,
          clientId: null,
          consecutiveTimeouts: 0,
        };
      }
    }

    const seed = this.allowClientSeed && clientSeed !== undefined ? clientSeed : randomSeed();
    const res = createMatch(seed, configForMode(room.matchMode));
    room.phase = 'playing';
    room.round = 1;
    room.dealSeq += 1;
    room.game = res.state;
    room.lastEvents = res.events;
    room.roundBombs = [0, 0, 0, 0];
    room.roundAntiTribute = [false, false, false, false];

    this.scheduleNextAutoStep(room);
    this.broadcastRoomState(room);
    this.broadcastRoomList();
  }

  private handleNextRound(conn: ClientConnection, clientSeed?: number): void {
    const { room, seat } = this.getClientRoom(conn);
    if (!seat.isHost) throw new Error('仅房主可开启下一副');
    if (room.game === null || room.game.phase !== 'roundOver') {
      throw new Error('当前无法开启下一副');
    }

    const seed = this.allowClientSeed && clientSeed !== undefined ? clientSeed : randomSeed();
    const res = startNextRound(room.game, seed);
    room.phase = 'playing';
    room.round = res.state.round;
    room.dealSeq += 1;
    room.game = res.state;
    room.lastEvents = res.events;
    room.roundBombs = [0, 0, 0, 0];
    room.roundAntiTribute = [false, false, false, false];
    for (const ev of res.events) {
      if (ev.t === 'antiTribute') {
        for (const s of ev.seats) room.roundAntiTribute[s] = true;
      }
    }

    this.scheduleNextAutoStep(room);
    this.broadcastRoomState(room);
  }

  private handleResetMatch(conn: ClientConnection, clientSeed?: number): void {
    const { room, seat } = this.getClientRoom(conn);
    if (!seat.isHost) throw new Error('仅房主可重新开赛');

    this.clearTimers(room);
    const seed = this.allowClientSeed && clientSeed !== undefined ? clientSeed : randomSeed();
    const res = createMatch(seed, configForMode(room.matchMode));
    room.phase = 'playing';
    room.round = 1;
    room.dealSeq += 1;
    room.game = res.state;
    room.lastEvents = res.events;
    room.roundBombs = [0, 0, 0, 0];
    room.roundAntiTribute = [false, false, false, false];

    this.scheduleNextAutoStep(room);
    this.broadcastRoomState(room);
  }

  private handleGameAction(conn: ClientConnection, action: Action): void {
    const { room, seat } = this.getClientRoom(conn);
    if (room.game === null || room.phase !== 'playing') {
      throw new Error('牌局未在进行中');
    }
    if (action.seat !== seat.seat) {
      throw new Error('不能替其他座位出牌');
    }

    seat.trustee = false;
    seat.consecutiveTimeouts = 0;

    this.applyAction(room, action);
  }

  private applyAction(room: InternalRoom, action: Action): void {
    if (room.game === null) return;
    const res = reduce(room.game, action);
    if (totalCardsInGame(res.state) !== 108) {
      throw new Error('牌张守恒校验失败');
    }
    room.game = res.state;
    room.lastEvents = res.events;

    for (const ev of res.events) {
      if (ev.t === 'play' && ev.combo.bombTier > 0) {
        room.roundBombs[ev.seat] += 1;
      }
    }

    if (res.state.phase === 'roundOver' || res.state.phase === 'matchOver') {
      room.phase = 'ended';
      this.recordLanRoundStats(room, res.state);
      this.clearTimers(room);
      this.broadcastRoomState(room);
      this.broadcastRoomList();
      return;
    }

    this.scheduleNextAutoStep(room);
    this.broadcastRoomState(room);
  }

  private recordLanRoundStats(room: InternalRoom, state: GameState): void {
    if (!state.roundSummary) return;
    const summary = state.roundSummary;
    const now = Date.now();
    const participants: Array<{
      clientId: string | null;
      name: string;
      isAi: boolean;
      won: boolean;
      place: 1 | 2 | 3 | 4;
      pointsDelta: number;
    }> = [];
    const perPlayer: Array<{
      clientId: string;
      playerName: string;
      won: boolean;
      place: 1 | 2 | 3 | 4;
      isDoubleUp: boolean;
      isDoubleDown: boolean;
      passedA: boolean;
      antiTribute: boolean;
      bombsPlayed: number;
      levelGain: number;
      pointsDelta: number;
    }> = [];

    for (const s of room.seats) {
      const myTeam = teamOf(s.seat);
      const won = summary.winningTeam === myTeam;
      const placeIdx = summary.finishOrder.indexOf(s.seat);
      const place = (placeIdx >= 0 ? placeIdx + 1 : 4) as 1 | 2 | 3 | 4;
      const input = {
        playerName: s.name,
        mode: room.matchMode,
        difficulty: room.aiDifficulty,
        source: 'lan' as const,
        won,
        place,
        isDoubleUp: won && summary.isDoubleDown,
        isDoubleDown: !won && summary.isDoubleDown,
        passedA: won && summary.passedA,
        antiTribute: room.roundAntiTribute[s.seat],
        bombsPlayed: room.roundBombs[s.seat],
        levelGain: won ? summary.levelGain : 0,
      };
      const pts = computePointsDelta(input);
      participants.push({
        clientId: s.clientId,
        name: s.name,
        isAi: s.mode !== 'human',
        won,
        place,
        pointsDelta: pts,
      });

      if (s.mode !== 'human') continue;
      this.statsStore?.recordRound(input);
      this.observer?.recordLeaderboardRound(input);
      const cid = s.clientId ?? `lan-${s.playerId ?? s.name}`;
      perPlayer.push({
        clientId: cid,
        playerName: s.name,
        won,
        place,
        isDoubleUp: input.isDoubleUp,
        isDoubleDown: input.isDoubleDown,
        passedA: input.passedA,
        antiTribute: input.antiTribute,
        bombsPlayed: input.bombsPlayed,
        levelGain: input.levelGain,
        pointsDelta: pts,
      });
    }

    if (this.observer && perPlayer.length > 0) {
      this.observer.recordLanRound(
        {
          id: `lan-${room.id}-${room.dealSeq}-${room.round}-${now}`,
          timestamp: now,
          mode: 'lan',
          matchMode: room.matchMode,
          difficulty: room.aiDifficulty,
          roomCode: room.code,
          winningTeam: summary.winningTeam,
          levelGain: summary.levelGain,
          isDoubleDown: summary.isDoubleDown,
          passedA: summary.passedA,
          participants,
        },
        perPlayer,
      );
    }
  }

  /** 判断当前应执行动作的座位，决定由 AI 自动执行还是开启真人倒计时 */
  private scheduleNextAutoStep(room: InternalRoom): void {
    if (room.aiTimer !== null) {
      clearTimeout(room.aiTimer);
      room.aiTimer = null;
    }
    if (room.humanTimer !== null) {
      clearTimeout(room.humanTimer);
      room.humanTimer = null;
    }
    room.turnDeadline = null;

    const g = room.game;
    if (g === null || room.phase !== 'playing') return;

    const actor = this.nextRequiredActor(g);
    if (actor === null) return;

    const seatInfo = room.seats[actor];
    const autoControlled = seatInfo.mode === 'ai' || !seatInfo.connected || seatInfo.trustee;

    if (autoControlled) {
      const delay = AI_SPEED_DELAY_MS[room.aiSpeed];
      room.aiTimer = setTimeout(() => {
        room.aiTimer = null;
        if (room.game === null || room.phase !== 'playing') return;
        const aiOverride = this.observer?.getAiParamsSnapshot().params[room.aiDifficulty];
        const act = aiAction(room.game, actor, room.aiDifficulty, aiOverride);
        this.applyAction(room, act);
      }, delay);
      return;
    }

    // 真人玩家操作倒计时（由调用方统一 broadcastRoomState，避免重复广播触发双倍音效/特效）
    room.turnDeadline = Date.now() + this.humanTimeoutMs;
    room.humanTimer = setTimeout(() => {
      room.humanTimer = null;
      if (room.game === null || room.phase !== 'playing') return;
      seatInfo.consecutiveTimeouts += 1;
      if (seatInfo.consecutiveTimeouts >= CONSECUTIVE_TIMEOUT_LIMIT) {
        seatInfo.trustee = true;
      }
      const aiOverride = this.observer?.getAiParamsSnapshot().params[room.aiDifficulty];
      const act = aiAction(room.game, actor, room.aiDifficulty, aiOverride);
      this.applyAction(room, act);
    }, this.humanTimeoutMs);
  }

  private nextRequiredActor(g: GameState): Seat | null {
    if (g.phase === 'tribute' && g.tribute !== null) {
      return g.tribute.pendingTribute[0] ?? null;
    }
    if (g.phase === 'returnTribute' && g.tribute !== null) {
      return g.tribute.pendingReturn[0] ?? null;
    }
    if (g.phase === 'playing') {
      return g.turn;
    }
    return null;
  }

  private broadcastRoomState(room: InternalRoom): void {
    const publicSeats = room.seats.map((s) => ({
      seat: s.seat,
      mode: s.mode,
      playerId: s.playerId,
      name: s.name,
      ready: s.ready,
      connected: s.connected,
      isHost: s.isHost,
      trustee: s.trustee,
    })) as [RoomSeatInfo, RoomSeatInfo, RoomSeatInfo, RoomSeatInfo];

    const roundEnded =
      room.game !== null && (room.game.phase === 'roundOver' || room.game.phase === 'matchOver');

    for (const s of room.seats) {
      if (s.mode !== 'human' || s.playerId === null || !s.connected) continue;
      const conn = this.playerConns.get(s.playerId);
      if (!conn) continue;

      const snapshot: RoomSnapshot = {
        roomId: room.id,
        code: room.code,
        name: room.name,
        hostSeat: room.hostSeat,
        mySeat: s.seat,
        playerId: s.playerId,
        token: s.token ?? '',
        phase: room.phase,
        seats: publicSeats,
        aiSpeed: room.aiSpeed,
        aiDifficulty: room.aiDifficulty,
        matchMode: room.matchMode,
        round: room.round,
        dealSeq: room.dealSeq,
        game: room.game ? maskGameStateForSeat(room.game, s.seat) : null,
        lastEvents: maskEventsForSeat(room.lastEvents, s.seat, roundEnded),
        turnDeadline: room.turnDeadline,
      };
      conn.send({ type: 'ROOM_STATE', snapshot });
    }
  }

  private broadcastRoomList(): void {
    const rooms = this.listSummaries();
    for (const binding of this.clients.values()) {
      if (binding.roomId === null) {
        binding.conn.send({ type: 'ROOM_LIST', rooms });
      }
    }
  }
}

export type { ComboType };
