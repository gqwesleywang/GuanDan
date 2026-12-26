/**
 * 单机客户端状态仓库与设置持久化（useReducer 包装 engine.reduce）。
 * AI 决策全部委托给 engine/rules/ai.ts，store 不私自重写规则。
 */

import { useEffect, useReducer } from 'react';
import { configForMode } from '../engine/config.ts';
import { createMatch, reduce, startNextRound } from '../engine/game.ts';
import { aiAction } from '../engine/rules/ai.ts';
import type { Action, AiDifficulty, GameEvent, GameState, MatchMode, Seat } from '../engine/types.ts';
import { AI_SPEED_DELAY_MS } from '../shared/lanProtocol.ts';
import type { AiSpeed } from '../shared/lanProtocol.ts';
import type { BgmTrack } from './audio/sound.ts';
import type { GraphicsQualitySetting } from './graphicsQuality.ts';

export type HandLayoutMode = 'columns' | 'fan';

export interface GameSettings {
  bgm: boolean;
  bgmTrack: BgmTrack;
  sfx: boolean;
  voice: boolean;
  aiSpeed: AiSpeed;
  aiDifficulty: AiDifficulty;
  matchMode: MatchMode;
  handLayout: HandLayoutMode;
  graphicsQuality: GraphicsQualitySetting;
}

export interface ClientState {
  game: GameState;
  lastEvents: GameEvent[];
  muted: boolean;
  settings: GameSettings;
  dealSeq: number;
  lastError: string | null;
}

export type ClientAction =
  | { t: 'GAME'; action: Action }
  | { t: 'NEW_MATCH'; seed?: number; mode?: MatchMode }
  | { t: 'NEXT_ROUND'; seed?: number }
  | { t: 'TOGGLE_MUTE' }
  | { t: 'UPDATE_SETTINGS'; patch: Partial<GameSettings> }
  | { t: 'CLEAR_ERROR' };

const LS_SETTINGS_KEY = 'happy-guandan:settings:v1';

export const DEFAULT_SETTINGS: GameSettings = {
  bgm: true,
  bgmTrack: 'sunrise',
  sfx: true,
  voice: true,
  aiSpeed: 'normal',
  aiDifficulty: 'normal',
  matchMode: 'classicA',
  handLayout: 'columns',
  graphicsQuality: 'auto',
};

function loadSettings(): { settings: GameSettings; muted: boolean } {
  try {
    if (typeof localStorage === 'undefined') return { settings: DEFAULT_SETTINGS, muted: false };
    const raw = localStorage.getItem(LS_SETTINGS_KEY);
    if (!raw) return { settings: DEFAULT_SETTINGS, muted: false };
    const p = JSON.parse(raw) as Partial<GameSettings & { muted?: boolean }>;
    return {
      muted: p.muted === true,
      settings: {
        bgm: typeof p.bgm === 'boolean' ? p.bgm : DEFAULT_SETTINGS.bgm,
        bgmTrack:
          p.bgmTrack === 'sunrise' || p.bgmTrack === 'tea' || p.bgmTrack === 'carnival'
            ? p.bgmTrack
            : DEFAULT_SETTINGS.bgmTrack,
        sfx: typeof p.sfx === 'boolean' ? p.sfx : DEFAULT_SETTINGS.sfx,
        voice: typeof p.voice === 'boolean' ? p.voice : DEFAULT_SETTINGS.voice,
        aiSpeed:
          p.aiSpeed === 'slow' || p.aiSpeed === 'normal' || p.aiSpeed === 'fast'
            ? p.aiSpeed
            : DEFAULT_SETTINGS.aiSpeed,
        aiDifficulty:
          p.aiDifficulty === 'easy' ||
          p.aiDifficulty === 'normal' ||
          p.aiDifficulty === 'hard' ||
          p.aiDifficulty === 'master'
            ? p.aiDifficulty
            : DEFAULT_SETTINGS.aiDifficulty,
        matchMode:
          p.matchMode === 'classicA' || p.matchMode === 'fastFour'
            ? p.matchMode
            : DEFAULT_SETTINGS.matchMode,
        handLayout:
          p.handLayout === 'columns' || p.handLayout === 'fan'
            ? p.handLayout
            : DEFAULT_SETTINGS.handLayout,
        graphicsQuality:
          p.graphicsQuality === 'auto' ||
          p.graphicsQuality === 'high' ||
          p.graphicsQuality === 'balanced' ||
          p.graphicsQuality === 'low'
            ? p.graphicsQuality
            : DEFAULT_SETTINGS.graphicsQuality,
      },
    };
  } catch {
    return { settings: DEFAULT_SETTINGS, muted: false };
  }
}

export function clearStoredSettings(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(LS_SETTINGS_KEY);
  } catch {
    /* ignore */
  }
}

function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000_000) + 1;
}

export function createInitialClientState(seed?: number): ClientState {
  const { settings, muted } = loadSettings();
  const init = createMatch(seed ?? randomSeed(), configForMode(settings.matchMode));
  return {
    game: init.state,
    lastEvents: init.events,
    muted,
    settings,
    dealSeq: 1,
    lastError: null,
  };
}

export function clientReducer(state: ClientState, act: ClientAction): ClientState {
  switch (act.t) {
    case 'GAME': {
      try {
        const res = reduce(state.game, act.action);
        return {
          ...state,
          game: res.state,
          lastEvents: res.events,
          lastError: null,
        };
      } catch (err) {
        return {
          ...state,
          lastError: err instanceof Error ? err.message : '无效出牌',
        };
      }
    }
    case 'NEW_MATCH': {
      const mode = act.mode ?? state.settings.matchMode;
      const init = createMatch(act.seed ?? randomSeed(), configForMode(mode));
      return {
        ...state,
        game: init.state,
        lastEvents: init.events,
        dealSeq: state.dealSeq + 1,
        lastError: null,
      };
    }
    case 'NEXT_ROUND': {
      if (state.game.phase !== 'roundOver') return state;
      const res = startNextRound(state.game, act.seed ?? randomSeed());
      return {
        ...state,
        game: res.state,
        lastEvents: res.events,
        dealSeq: state.dealSeq + 1,
        lastError: null,
      };
    }
    case 'TOGGLE_MUTE':
      return { ...state, muted: !state.muted };
    case 'UPDATE_SETTINGS':
      return {
        ...state,
        settings: { ...state.settings, ...act.patch },
      };
    case 'CLEAR_ERROR':
      return state.lastError === null ? state : { ...state, lastError: null };
  }
}

function nextPendingSoloActor(g: GameState): Seat | null {
  if (g.phase === 'tribute' && g.tribute !== null) return g.tribute.pendingTribute[0] ?? null;
  if (g.phase === 'returnTribute' && g.tribute !== null) return g.tribute.pendingReturn[0] ?? null;
  if (g.phase === 'playing') return g.turn;
  return null;
}

export function useClientStore(enabledSoloAi: boolean, initialSeed?: number) {
  const [state, dispatch] = useReducer(clientReducer, initialSeed, createInitialClientState);

  useEffect(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(
          LS_SETTINGS_KEY,
          JSON.stringify({ ...state.settings, muted: state.muted }),
        );
      }
    } catch {
      /* ignore */
    }
  }, [state.settings, state.muted]);

  // 单机 AI 自动调度（座位 1、2、3 均由 AI 托管，座位 0 为玩家本人）
  useEffect(() => {
    if (!enabledSoloAi) return;
    const actor = nextPendingSoloActor(state.game);
    if (actor === null || actor === 0) return;

    const baseDelay = AI_SPEED_DELAY_MS[state.settings.aiSpeed];
    const delay =
      state.game.phase === 'tribute' || state.game.phase === 'returnTribute'
        ? Math.min(baseDelay, 650)
        : baseDelay;

    const timer = setTimeout(() => {
      const action = aiAction(state.game, actor, state.settings.aiDifficulty);
      dispatch({ t: 'GAME', action });
    }, delay);

    return () => clearTimeout(timer);
  }, [enabledSoloAi, state.game, state.settings.aiSpeed, state.settings.aiDifficulty]);

  return [state, dispatch] as const;
}
