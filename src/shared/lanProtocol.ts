/**
 * 局域网联机协议与按视角脱敏工具（纯 TypeScript，前后端共用，零 DOM / Node 依赖）。
 */

import type { Action, AiDifficulty, CardId, GameEvent, GameState, MatchMode, Seat } from '../engine/types.ts';

export type AiSpeed = 'slow' | 'normal' | 'fast';
export type SeatMode = 'human' | 'ai' | 'empty';

export const AI_SPEED_DELAY_MS: Readonly<Record<AiSpeed, number>> = {
  slow: 1200,
  normal: 720,
  fast: 340,
};

export interface RoomSeatInfo {
  seat: Seat;
  mode: SeatMode;
  playerId: string | null;
  name: string;
  ready: boolean;
  connected: boolean;
  isHost: boolean;
  trustee: boolean;
}

export interface RoomSummary {
  id: string;
  code: string;
  name: string;
  phase: 'lobby' | 'playing' | 'ended';
  round: number;
  humanCount: number;
  aiCount: number;
  hostName: string;
  matchMode: MatchMode;
}

export interface RoomSnapshot {
  roomId: string;
  code: string;
  name: string;
  hostSeat: Seat;
  mySeat: Seat;
  playerId: string;
  token: string;
  phase: 'lobby' | 'playing' | 'ended';
  seats: [RoomSeatInfo, RoomSeatInfo, RoomSeatInfo, RoomSeatInfo];
  aiSpeed: AiSpeed;
  aiDifficulty: AiDifficulty;
  matchMode: MatchMode;
  round: number;
  dealSeq: number;
  game: GameState | null;
  lastEvents: GameEvent[];
  turnDeadline: number | null;
}

export interface IdentifyDevicePayload {
  clientId: string;
  deviceTag?: string;
  playerName: string;
  os?: string;
  deviceModel?: string;
  webglRenderer?: string;
  browser?: string;
  screen?: string;
  viewport?: string;
  touchPoints?: number;
  language?: string;
  timezone?: string;
  userAgent?: string;
}

export type ClientMsg =
  | { type: 'IDENTIFY'; device: IdentifyDevicePayload }
  | { type: 'LIST_ROOMS' }
  | {
      type: 'CREATE_ROOM';
      name?: string;
      playerName: string;
      aiSpeed?: AiSpeed;
      aiDifficulty?: AiDifficulty;
      matchMode?: MatchMode;
    }
  | { type: 'JOIN_ROOM'; code: string; playerName: string; preferredSeat?: Seat }
  | { type: 'RECONNECT'; roomId: string; token: string }
  | { type: 'LEAVE_ROOM' }
  | { type: 'SET_READY'; ready: boolean }
  | { type: 'SWITCH_SEAT'; seat: Seat }
  | { type: 'SET_SEAT_AI'; seat: Seat; enabled: boolean }
  | { type: 'UPDATE_ROOM_SPEED'; aiSpeed: AiSpeed }
  | { type: 'UPDATE_ROOM_DIFFICULTY'; aiDifficulty: AiDifficulty }
  | { type: 'UPDATE_ROOM_MODE'; matchMode: MatchMode }
  | { type: 'START_GAME'; seed?: number }
  | { type: 'GAME_ACTION'; action: Action }
  | { type: 'NEXT_ROUND'; seed?: number }
  | { type: 'RESET_MATCH'; seed?: number };

export type ServerMsg =
  | { type: 'ROOM_LIST'; rooms: RoomSummary[] }
  | { type: 'ROOM_STATE'; snapshot: RoomSnapshot }
  | { type: 'LEFT_ROOM'; reason?: string }
  | { type: 'ERROR'; message: string };

/**
 * 按观察视角脱敏牌局状态：
 * - 对局进行中隐藏他家具体手牌（用负占位符保留真实张数）与随机种子，防止抓包作弊；
 * - 结算阶段公开全员手牌。
 */
export function maskGameStateForSeat(game: GameState, viewerSeat: Seat): GameState {
  if (game.phase === 'roundOver' || game.phase === 'matchOver') {
    return { ...game, seed: 0 };
  }

  const hands = game.hands.map((hand, idx) => {
    if (idx === viewerSeat) return hand;
    const hidden = new Array<CardId>(hand.length);
    for (let i = 0; i < hand.length; i++) hidden[i] = -(idx * 100 + i + 1);
    return hidden;
  }) as GameState['hands'];

  const tribute =
    game.tribute === null
      ? null
      : {
          ...game.tribute,
          pairs: game.tribute.pairs.map((p) => ({
            ...p,
            // 规则第十条：双贡未全部提交前，隐藏他人已交贡牌，实现同时亮牌防偷窥
            tributeCard:
              game.phase === 'tribute' && p.tributeCard !== null && p.from !== viewerSeat
                ? -998
                : p.tributeCard,
            returnCard:
              p.returnCard !== null && (p.from === viewerSeat || p.to === viewerSeat)
                ? p.returnCard
                : p.returnCard !== null
                  ? -999
                  : null,
          })),
        };

  return {
    ...game,
    seed: 0,
    hands,
    tribute,
  };
}

/** 隐藏非本人收发的还贡牌面 */
export function maskEventsForSeat(
  events: readonly GameEvent[],
  viewerSeat: Seat,
  roundEnded: boolean,
): GameEvent[] {
  if (roundEnded) return [...events];
  return events.map((ev) => {
    if (ev.t === 'returnTribute' && ev.from !== viewerSeat && ev.to !== viewerSeat) {
      return { ...ev, card: -999 };
    }
    return ev;
  });
}
