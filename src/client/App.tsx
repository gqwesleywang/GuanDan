/**
 * 满级掼蛋主应用：联机大厅 + 黑金全屏牌桌 + 周榜/总榜 + 开发调优工坊 + 全端自适应手牌交互。
 */

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { partnerOf, teamOf } from '../engine/cards.ts';
import { APP_VERSION, PLACE_LABEL, formatComboBadge } from '../engine/config.ts';
import { suggestLeadCombos } from '../engine/rules/ai.ts';
import {
  findAllBombs,
  findBeatingCombos,
  findStraightFlushes,
  resolveLegalCombos,
} from '../engine/rules/combos.ts';
import { eligibleReturnCards, eligibleTributeCards } from '../engine/rules/tribute.ts';
import type { Action, CardId, GameEvent, MatchMode, Seat } from '../engine/types.ts';
import type { AiSpeed } from '../shared/lanProtocol.ts';
import {
  playEvents,
  playSound,
  setAudioPreferences,
  setMuted,
  unlockAudio,
} from './audio/sound.ts';
import { ActionBar } from './components/ActionBar.tsx';
import { DealCeremony } from './components/DealCeremony.tsx';
import { HandArea } from './components/HandArea.tsx';
import { Hud } from './components/Hud.tsx';
import { LobbyScreen } from './components/LobbyScreen.tsx';
import { RulesModal } from './components/RulesModal.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { SettlementModal } from './components/SettlementModal.tsx';
import { TableCenterMotif, TableCornerHaitang } from './components/TableArt.tsx';
import { TableVfx } from './components/TableVfx.tsx';

const DevWorkbench = lazy(() =>
  import('./components/DevWorkbench.tsx').then((m) => ({ default: m.DevWorkbench })),
);
const LeaderboardModal = lazy(() =>
  import('./components/LeaderboardModal.tsx').then((m) => ({ default: m.LeaderboardModal })),
);
import type { TableVfxTrigger } from './components/TableVfx.tsx';
import { isFullscreenActive, toggleFullscreen } from './fullscreen.ts';
import {
  GRAPHICS_PROFILES,
  detectAutoGraphicsQuality,
  resolveGraphicsQuality,
} from './graphicsQuality.ts';
import { LanClient, fetchLanInfo } from './net/lanClient.ts';
import type { LanClientState, LanInfo } from './net/lanClient.ts';
import { recordLocalAndSyncRound } from './statsClient.ts';
import { useClientStore } from './store.ts';
import type { GameSettings } from './store.ts';

const LS_NAME_KEY = 'happy-guandan:player-name:v1';
const LS_DEVICE_TAG_KEY = 'happy-guandan:device-tag:v1';

function getOrCreateDeviceTag(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const existing = localStorage.getItem(LS_DEVICE_TAG_KEY);
      if (existing && /^\d{3}$/.test(existing)) return existing;
      const fresh = String(100 + Math.floor(Math.random() * 900));
      localStorage.setItem(LS_DEVICE_TAG_KEY, fresh);
      return fresh;
    }
  } catch {
    /* ignore */
  }
  return String(100 + Math.floor(Math.random() * 900));
}

function detectWebglHardwareChip(): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl) return null;
    const ext = (gl as WebGLRenderingContext).getExtension('WEBGL_debug_renderer_info');
    if (!ext) return null;
    const raw = String((gl as WebGLRenderingContext).getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    const appleM = raw.match(/Apple\s+(M\d+(?:\s*(?:Pro|Max|Ultra))?)/i);
    if (appleM?.[1]) return appleM[1].replace(/\s+/g, '');
    const rtx = raw.match(/\b((?:RTX|GTX)\s*\d{3,4}(?:\s*(?:Ti|Super))?)/i);
    if (rtx?.[1]) return rtx[1].replace(/\s+/g, '');
    const radeon = raw.match(/Radeon\s+(RX\s*\d{3,4}[A-Za-z]*)/i);
    if (radeon?.[1]) return radeon[1].replace(/\s+/g, '');
    return null;
  } catch {
    return null;
  }
}

function detectDefaultDeviceName(): string {
  if (typeof navigator === 'undefined') return '玩家';
  const ua = navigator.userAgent || '';
  const tag = getOrCreateDeviceTag();
  if (/iPhone/i.test(ua)) return `iPhone·${tag}`.slice(0, 14);
  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1)) {
    return `iPad·${tag}`.slice(0, 14);
  }
  if (/Macintosh|Mac OS X/i.test(ua)) {
    const chip = detectWebglHardwareChip();
    return (chip ? `${chip}·${tag}` : `Mac·${tag}`).slice(0, 14);
  }
  if (/Windows/i.test(ua)) {
    const chip = detectWebglHardwareChip();
    return (chip ? `Win·${chip}·${tag}` : `Win·${tag}`).slice(0, 14);
  }
  if (/Android/i.test(ua)) {
    const m = ua.match(/Android[^;]*;\s*([^;)]+?)\s*(?:Build\/|\))/i);
    const model = m?.[1]?.trim();
    if (model && model.length > 0 && !/^(?:K|Linux|U)$/i.test(model)) {
      return `${model.slice(0, 9)}·${tag}`.slice(0, 14);
    }
    return `Android·${tag}`.slice(0, 14);
  }
  if (/Linux/i.test(ua)) return `Linux·${tag}`.slice(0, 14);
  return `玩家·${tag}`;
}

function hasSavedCustomName(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    const v = localStorage.getItem(LS_NAME_KEY);
    return Boolean(v && v.trim().length > 0);
  } catch {
    return false;
  }
}

function loadPlayerName(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const v = localStorage.getItem(LS_NAME_KEY);
      if (v && v.trim().length > 0) return v.trim().slice(0, 14);
    }
  } catch {
    /* ignore */
  }
  return detectDefaultDeviceName();
}

function savePlayerName(name: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LS_NAME_KEY, name);
  } catch {
    /* ignore */
  }
}

function hasDevQueryParam(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('dev') === '1' || sp.get('ai-tuner') === '1') return true;
    const path = window.location.pathname.replace(/\/+$/, '');
    return path === '/dev' || path === '/workbench' || window.location.hash === '#dev';
  } catch {
    return false;
  }
}

function vfxFromEvents(events: readonly GameEvent[]): Omit<TableVfxTrigger, 'id'> | null {
  for (const e of events) {
    if (e.t === 'play') {
      if (e.combo.type === 'kingBomb') return { kind: 'kingBomb', label: '四大天王' };
      if (e.combo.type === 'straightFlush') return { kind: 'straightFlush', label: '同花顺' };
      if (e.combo.type === 'bomb') return { kind: 'bomb', label: formatComboBadge(e.combo) };
    }
    if (e.t === 'antiTribute') return { kind: 'antiTribute', label: '双王抗贡' };
    if (e.t === 'trickClear' && e.catchWind) return { kind: 'catchWind', label: '接风' };
    if ((e.t === 'roundOver' || e.t === 'matchOver') && e.summary.isDoubleDown) {
      return { kind: 'doubleWin', label: '双上' };
    }
  }
  return null;
}

export function App() {
  const [inSolo, setInSolo] = useState(false);
  const [playerName, setPlayerName] = useState<string>(() => loadPlayerName());
  const hasCustomNameRef = useRef<boolean>(hasSavedCustomName());
  const [lanInfo, setLanInfo] = useState<LanInfo | null>(null);
  const lanRef = useRef<LanClient | null>(null);
  const [lanState, setLanState] = useState<LanClientState>({
    status: 'disconnected',
    rooms: [],
    snapshot: null,
    error: null,
  });

  const snap = lanState.snapshot;
  const isLanMatch =
    snap !== null && (snap.phase === 'playing' || snap.phase === 'ended') && snap.game !== null;
  const isLobbyVisible = !inSolo && !isLanMatch;

  const [dealingPauseAi, setDealingPauseAi] = useState(false);
  const [completedDealKey, setCompletedDealKey] = useState<string>('');
  const [cs, dispatch] = useClientStore(inSolo && !isLanMatch && !dealingPauseAi);
  const [selectedIds, setSelectedIds] = useState<Set<CardId>>(() => new Set());
  const [chosenComboIdx, setChosenComboIdx] = useState(0);
  const [hintCycle, setHintCycle] = useState<{ step: number; idx: number }>({ step: -1, idx: 0 });
  const [sfCycle, setSfCycle] = useState<{ step: number; idx: number }>({ step: -1, idx: 0 });
  const [bombCycle, setBombCycle] = useState<{ step: number; idx: number }>({ step: -1, idx: 0 });
  const [showSettings, setShowSettings] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showDev, setShowDev] = useState<boolean>(hasDevQueryParam);
  const [fullscreen, setFullscreen] = useState(false);
  const [vfx, setVfx] = useState<TableVfxTrigger | null>(null);
  const [countdownTick, setCountdownTick] = useState<{ deadline: number; sec: number } | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const vfxSeqRef = useRef(1);
  const lastEventKeyRef = useRef<string | null>(null);
  const roundTelemetryRef = useRef<{ dealKey: string; bombs: number; antiTribute: boolean; recorded: boolean }>({
    dealKey: '',
    bombs: 0,
    antiTribute: false,
    recorded: false,
  });

  const autoQuality = useMemo(() => detectAutoGraphicsQuality(), []);
  const quality = resolveGraphicsQuality(cs.settings.graphicsQuality, autoQuality);
  const profile = GRAPHICS_PROFILES[quality];

  /* ---------------- 局域网连接（仅当存在联机后端时启用，纯静态托管安静降级单机） ---------------- */
  useEffect(() => {
    const client = new LanClient();
    lanRef.current = client;
    const unsub = client.subscribe((s) => setLanState(s));
    let cancelled = false;
    void fetchLanInfo().then((info) => {
      if (cancelled) return;
      if (info) {
        setLanInfo(info);
        if (!hasCustomNameRef.current && info.localDeviceName) {
          setPlayerName(info.localDeviceName.slice(0, 14));
        }
        client.connect();
      }
    });
    const uaData = (navigator as unknown as {
      userAgentData?: { getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string }> };
    }).userAgentData;
    if (uaData?.getHighEntropyValues) {
      void uaData
        .getHighEntropyValues(['model'])
        .then((vals) => {
          const model = vals.model?.trim();
          if (model && model.length > 0 && !hasCustomNameRef.current) {
            setPlayerName(`${model.slice(0, 9)}·${getOrCreateDeviceTag()}`.slice(0, 14));
          }
        })
        .catch(() => {
          /* ignore */
        });
    }
    return () => {
      cancelled = true;
      unsub();
      client.dispose();
      lanRef.current = null;
    };
  }, []);

  /* ---------------- 音频解锁与设置同步 ---------------- */
  useEffect(() => {
    setMuted(cs.muted);
    setAudioPreferences({
      bgm: cs.settings.bgm,
      bgmTrack: cs.settings.bgmTrack,
      sfx: cs.settings.sfx,
      voice: cs.settings.voice,
    });
  }, [cs.muted, cs.settings.bgm, cs.settings.bgmTrack, cs.settings.sfx, cs.settings.voice]);

  useEffect(() => {
    const onUnlock = (): void => unlockAudio();
    window.addEventListener('pointerdown', onUnlock, { passive: true });
    window.addEventListener('keydown', onUnlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onUnlock);
      window.removeEventListener('keydown', onUnlock);
    };
  }, []);

  useEffect(() => {
    const syncFs = (): void => setFullscreen(isFullscreenActive());
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, []);

  /* ---------------- 当前生效对局视图 ---------------- */
  const mySeat: Seat = isLanMatch ? snap.mySeat : 0;
  const g = isLanMatch ? snap.game! : cs.game;
  const dealSeq = isLanMatch ? snap.dealSeq : cs.dealSeq;
  const events = isLanMatch ? snap.lastEvents : cs.lastEvents;
  const activeDifficulty = isLanMatch ? snap.aiDifficulty : cs.settings.aiDifficulty;
  const seatNames = useMemo(
    () => (isLanMatch ? snap.seats.map((s) => s.name) : undefined),
    [isLanMatch, snap],
  );
  const seatOffline = useMemo(
    () => (isLanMatch ? snap.seats.map((s) => s.mode === 'human' && !s.connected) : undefined),
    [isLanMatch, snap],
  );
  const seatTrustee = useMemo(
    () => (isLanMatch ? snap.seats.map((s) => s.trustee) : undefined),
    [isLanMatch, snap],
  );

  const activeDealKey =
    !isLobbyVisible && g.step === 0
      ? `${isLanMatch ? snap.roomId : 'solo'}:${dealSeq}:${g.round}`
      : '';
  const isDealing = activeDealKey !== '' && completedDealKey !== activeDealKey;

  useEffect(() => {
    if (!isDealing || activeDealKey === '') {
      const clearT = window.setTimeout(() => setDealingPauseAi(false), 0);
      return () => window.clearTimeout(clearT);
    }
    const pauseT = window.setTimeout(() => setDealingPauseAi(true), 0);
    const dur = profile.reduceMotion ? 850 : 2950;
    const doneT = window.setTimeout(() => {
      setCompletedDealKey(activeDealKey);
      setDealingPauseAi(false);
    }, dur);
    return () => {
      window.clearTimeout(pauseT);
      window.clearTimeout(doneT);
    };
  }, [isDealing, activeDealKey, profile.reduceMotion]);

  const turnDeadline = isLanMatch ? snap.turnDeadline : null;
  useEffect(() => {
    if (turnDeadline === null) return;
    const updateSec = (): void => {
      const sec = Math.max(0, Math.ceil((turnDeadline - Date.now()) / 1000));
      setCountdownTick((prev) =>
        prev && prev.deadline === turnDeadline && prev.sec === sec ? prev : { deadline: turnDeadline, sec },
      );
    };
    const initT = window.setTimeout(updateSec, 0);
    const timer = window.setInterval(updateSec, 500);
    return () => {
      window.clearTimeout(initT);
      window.clearInterval(timer);
    };
  }, [turnDeadline]);
  const countdownSec =
    turnDeadline === null
      ? null
      : countdownTick && countdownTick.deadline === turnDeadline
        ? countdownTick.sec
        : null;

  // 触发音效、中文报牌、桌面特效，并累计本局单机炸弹/抗贡统计
  useEffect(() => {
    if (isLobbyVisible || events.length === 0) return;
    const dealKey = `${isLanMatch ? snap.roomId : 'solo'}:${dealSeq}:${g.round}`;
    if (roundTelemetryRef.current.dealKey !== dealKey) {
      roundTelemetryRef.current = { dealKey, bombs: 0, antiTribute: false, recorded: false };
    }
    const eventKey = `${dealKey}:${g.step}`;
    if (eventKey === lastEventKeyRef.current) return;
    lastEventKeyRef.current = eventKey;

    for (const ev of events) {
      if (ev.t === 'play' && ev.seat === mySeat && ev.combo.bombTier > 0) {
        roundTelemetryRef.current.bombs += 1;
      }
      if (ev.t === 'antiTribute' && ev.seats.includes(mySeat)) {
        roundTelemetryRef.current.antiTribute = true;
      }
    }

    playEvents(events, teamOf(mySeat));
    const fx = vfxFromEvents(events);
    if (fx !== null) {
      const id = vfxSeqRef.current++;
      const showT = window.setTimeout(() => setVfx({ id, ...fx }), 0);
      const hideT = window.setTimeout(() => {
        setVfx((cur) => (cur?.id === id ? null : cur));
      }, 1150);
      return () => {
        window.clearTimeout(showT);
        window.clearTimeout(hideT);
      };
    }
  }, [events, isLobbyVisible, isLanMatch, snap, dealSeq, g.round, g.step, mySeat]);

  // 单局结束自动结算竞技积分与竞赛统计（联机模式由服务端权威落库，此处仅同步单机模式）
  useEffect(() => {
    if (isLobbyVisible || isLanMatch) return;
    if ((g.phase !== 'roundOver' && g.phase !== 'matchOver') || !g.roundSummary) return;
    const dealKey = `solo:${dealSeq}:${g.round}`;
    if (roundTelemetryRef.current.dealKey === dealKey && roundTelemetryRef.current.recorded) return;
    if (roundTelemetryRef.current.dealKey !== dealKey) {
      roundTelemetryRef.current = { dealKey, bombs: 0, antiTribute: false, recorded: false };
    }
    roundTelemetryRef.current.recorded = true;
    const sum = g.roundSummary;
    const myTeam = teamOf(mySeat);
    const won = sum.winningTeam === myTeam;
    const placeIdx = sum.finishOrder.indexOf(mySeat);
    const place = (placeIdx >= 0 ? placeIdx + 1 : 4) as 1 | 2 | 3 | 4;
    void recordLocalAndSyncRound({
      playerName,
      mode: g.config.mode,
      difficulty: cs.settings.aiDifficulty,
      source: 'solo',
      won,
      place,
      isDoubleUp: won && sum.isDoubleDown,
      isDoubleDown: !won && sum.isDoubleDown,
      passedA: won && sum.passedA,
      antiTribute: roundTelemetryRef.current.antiTribute,
      bombsPlayed: roundTelemetryRef.current.bombs,
      levelGain: won ? sum.levelGain : 0,
    });
  }, [isLobbyVisible, isLanMatch, g.phase, g.roundSummary, g.config.mode, g.round, dealSeq, mySeat, playerName, cs.settings.aiDifficulty]);

  // 牌桌错误/状态提示（黑金 Toast，自动淡出）
  const tableToastMsg = isLanMatch ? lanState.error : cs.lastError;
  useEffect(() => {
    if (isLobbyVisible || !tableToastMsg) return;
    const timer = window.setTimeout(() => {
      if (isLanMatch) lanRef.current?.clearError();
      else dispatch({ t: 'CLEAR_ERROR' });
    }, isLanMatch ? 3200 : 2400);
    return () => window.clearTimeout(timer);
  }, [isLobbyVisible, isLanMatch, tableToastMsg, dispatch]);

  const myHand = g.hands[mySeat];
  const isMyTurn = useMemo(() => {
    if (g.phase === 'tribute' && g.tribute) return g.tribute.pendingTribute.includes(mySeat);
    if (g.phase === 'returnTribute' && g.tribute) return g.tribute.pendingReturn.includes(mySeat);
    if (g.phase === 'playing') return g.turn === mySeat;
    return false;
  }, [g, mySeat]);

  const eligibleIds = useMemo<Set<CardId> | null>(() => {
    if (!isMyTurn) return null;
    if (g.phase === 'tribute') return new Set(eligibleTributeCards(myHand, g.levelRank));
    if (g.phase === 'returnTribute') return new Set(eligibleReturnCards(myHand, g.levelRank));
    return null;
  }, [g.phase, g.levelRank, isMyTurn, myHand]);

  const effectiveSelectedIds = useMemo<Set<CardId>>(() => {
    const handSet = new Set(myHand);
    const filtered = new Set<CardId>();
    for (const id of selectedIds) {
      if (handSet.has(id) && (eligibleIds === null || eligibleIds.has(id))) {
        filtered.add(id);
      }
    }
    if (eligibleIds !== null && eligibleIds.size === 1 && filtered.size === 0) {
      return new Set(eligibleIds);
    }
    return filtered;
  }, [myHand, selectedIds, eligibleIds]);

  const selectedArray = useMemo(() => [...effectiveSelectedIds], [effectiveSelectedIds]);
  const targetCombo = g.lastPlay ? g.lastPlay.combo : null;
  const legalCombos = useMemo(
    () =>
      g.phase === 'playing' && isMyTurn
        ? resolveLegalCombos(selectedArray, g.levelRank, targetCombo)
        : [],
    [g.phase, g.levelRank, isMyTurn, selectedArray, targetCombo],
  );
  const safeComboIdx = chosenComboIdx < legalCombos.length ? chosenComboIdx : 0;

  const straightFlushes = useMemo(
    () => (isLobbyVisible ? [] : findStraightFlushes(myHand, g.levelRank)),
    [isLobbyVisible, myHand, g.levelRank],
  );
  const allBombs = useMemo(
    () => (isLobbyVisible ? [] : findAllBombs(myHand, g.levelRank)),
    [isLobbyVisible, myHand, g.levelRank],
  );

  const sendAction = useCallback(
    (action: Action): void => {
      if (isLanMatch) {
        lanRef.current?.send({ type: 'GAME_ACTION', action });
      } else {
        dispatch({ t: 'GAME', action });
      }
    },
    [isLanMatch, dispatch],
  );

  /* ---------------- 交互操作 ---------------- */

  const handleToggleCard = useCallback(
    (id: CardId) => {
      playSound('select');
      setSelectedIds((prev) => {
        if (eligibleIds !== null) {
          return prev.has(id) ? new Set() : new Set([id]);
        }
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [eligibleIds],
  );

  const handleSetCardSelected = useCallback((id: CardId, sel: boolean) => {
    setSelectedIds((prev) => {
      if (prev.has(id) === sel) return prev;
      playSound('select');
      const next = new Set(prev);
      if (sel) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const handleToggleColumn = useCallback((ids: readonly CardId[]) => {
    playSound('select');
    setSelectedIds((prev) => {
      const allOn = ids.every((id) => prev.has(id));
      const next = new Set(prev);
      for (const id of ids) {
        if (allOn) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }, []);

  const handlePlay = useCallback(() => {
    if (g.phase !== 'playing' || !isMyTurn) return;
    const combo = legalCombos[safeComboIdx] ?? legalCombos[0];
    if (!combo) return;
    sendAction({
      t: 'play',
      seat: mySeat,
      cards: combo.cards,
      comboType: combo.type,
      mainPower: combo.mainPower,
    });
    setSelectedIds(new Set());
    setChosenComboIdx(0);
  }, [g.phase, isMyTurn, legalCombos, safeComboIdx, sendAction, mySeat]);

  const handlePass = useCallback(() => {
    if (g.phase !== 'playing' || !isMyTurn || g.lastPlay === null) return;
    sendAction({ t: 'pass', seat: mySeat });
    setSelectedIds(new Set());
  }, [g.phase, g.lastPlay, isMyTurn, sendAction, mySeat]);

  const handleHint = useCallback(() => {
    if (g.phase !== 'playing' || !isMyTurn) return;
    const candidates =
      targetCombo !== null
        ? findBeatingCombos(myHand, targetCombo, g.levelRank)
        : suggestLeadCombos(myHand, g.levelRank, g.hands[partnerOf(mySeat)].length);

    if (candidates.length === 0) {
      if (targetCombo !== null) handlePass();
      return;
    }
    const idx = hintCycle.step === g.step ? hintCycle.idx : 0;
    const pick = candidates[idx % candidates.length]!;
    setSelectedIds(new Set(pick.cards));
    setHintCycle({ step: g.step, idx: idx + 1 });
    playSound('select');
  }, [g.phase, g.levelRank, g.hands, g.step, isMyTurn, targetCombo, myHand, mySeat, hintCycle, handlePass]);

  const handleSubmitTribute = useCallback(() => {
    if (!isMyTurn || selectedArray.length !== 1) return;
    const card = selectedArray[0]!;
    if (g.phase === 'tribute') {
      sendAction({ t: 'tribute', seat: mySeat, card });
    } else if (g.phase === 'returnTribute') {
      sendAction({ t: 'returnTribute', seat: mySeat, card });
    }
    setSelectedIds(new Set());
  }, [isMyTurn, selectedArray, g.phase, sendAction, mySeat]);

  const handlePickSf = useCallback(() => {
    if (straightFlushes.length === 0) return;
    const idx = sfCycle.step === g.step ? sfCycle.idx : 0;
    const pick = straightFlushes[idx % straightFlushes.length]!;
    setSelectedIds(new Set(pick.cards));
    setSfCycle({ step: g.step, idx: idx + 1 });
    playSound('select');
  }, [straightFlushes, sfCycle, g.step]);

  const handlePickBomb = useCallback(() => {
    if (allBombs.length === 0) return;
    const idx = bombCycle.step === g.step ? bombCycle.idx : 0;
    const pick = allBombs[idx % allBombs.length]!;
    setSelectedIds(new Set(pick.cards));
    setBombCycle({ step: g.step, idx: idx + 1 });
    playSound('select');
  }, [allBombs, bombCycle, g.step]);

  // 桌面快捷键
  useEffect(() => {
    if (isLobbyVisible || showSettings || showRules || showLeaderboard || showDev) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        setSelectedIds(new Set());
      } else if (e.key === 'Enter' || e.key === ' ') {
        if (g.phase === 'playing' && isMyTurn && legalCombos.length > 0) {
          e.preventDefault();
          handlePlay();
        }
      } else if (e.key.toLowerCase() === 'h') {
        handleHint();
      } else if (e.key.toLowerCase() === 'p' && g.lastPlay !== null) {
        handlePass();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    isLobbyVisible,
    showSettings,
    showRules,
    showLeaderboard,
    showDev,
    g.phase,
    g.lastPlay,
    isMyTurn,
    legalCombos.length,
    handlePlay,
    handleHint,
    handlePass,
  ]);

  /* ---------------- 设置 / 房间回调 ---------------- */

  const updateSettings = useCallback(
    (patch: Partial<GameSettings>) => {
      const safePatch: Partial<GameSettings> = { ...patch };
      if (!isLobbyVisible) delete safePatch.aiDifficulty;
      dispatch({ t: 'UPDATE_SETTINGS', patch: safePatch });
      if (isLanMatch && snap.mySeat === snap.hostSeat) {
        if (safePatch.aiSpeed) {
          lanRef.current?.send({ type: 'UPDATE_ROOM_SPEED', aiSpeed: safePatch.aiSpeed });
        }
      }
    },
    [dispatch, isLanMatch, isLobbyVisible, snap],
  );

  const handleChangeName = useCallback((name: string) => {
    const clipped = name.slice(0, 14);
    hasCustomNameRef.current = clipped.trim().length > 0;
    setPlayerName(clipped);
    savePlayerName(clipped);
  }, []);

  const handleSoloStart = useCallback(() => {
    unlockAudio();
    playSound('ui');
    dispatch({ t: 'NEW_MATCH', mode: cs.settings.matchMode });
    setInSolo(true);
  }, [dispatch, cs.settings.matchMode]);

  const handleExitToLobby = useCallback(() => {
    playSound('ui');
    if (isLanMatch) {
      lanRef.current?.send({ type: 'LEAVE_ROOM' });
    }
    setInSolo(false);
    setShowSettings(false);
    setShowRules(false);
    setShowLeaderboard(false);
    setSelectedIds(new Set());
  }, [isLanMatch]);

  const handleToggleMute = useCallback(() => dispatch({ t: 'TOGGLE_MUTE' }), [dispatch]);
  const handleToggleFullscreen = useCallback(() => {
    void toggleFullscreen(stageRef.current);
  }, []);
  const handleOpenLeaderboard = useCallback(() => {
    playSound('ui');
    setShowLeaderboard(true);
  }, []);
  const handleOpenRules = useCallback(() => {
    playSound('ui');
    setShowRules(true);
  }, []);
  const handleOpenSettings = useCallback(() => {
    playSound('ui');
    setShowSettings(true);
  }, []);
  const handleToggleLayout = useCallback(() => {
    playSound('ui');
    updateSettings({
      handLayout: cs.settings.handLayout === 'columns' ? 'fan' : 'columns',
    });
  }, [updateSettings, cs.settings.handLayout]);
  const handleClearSelection = useCallback(() => setSelectedIds(new Set()), []);

  const canControlMatch = !isLanMatch || snap.mySeat === snap.hostSeat;
  const isFinished = g.phase === 'roundOver' || g.phase === 'matchOver';
  const myFinishIdx = g.finishOrder.indexOf(mySeat);
  const myPlace = myFinishIdx >= 0 ? ((myFinishIdx + 1) as 1 | 2 | 3 | 4) : null;

  return (
    <div
      ref={stageRef}
      className={`stage${profile.disableCssBlur ? ' is-low-perf' : ''}${profile.reduceMotion ? ' is-reduce-motion' : ''}`}
      data-felt={activeDifficulty}
      onClick={() => {
        if (!isLobbyVisible && selectedIds.size > 0 && eligibleIds === null) {
          setSelectedIds(new Set());
        }
      }}
      onContextMenu={(e) => {
        if (isLobbyVisible || isFinished || showSettings || showRules || showLeaderboard || showDev) return;
        e.preventDefault();
        if (g.phase === 'playing' && isMyTurn && legalCombos.length > 0) {
          handlePlay();
        } else if (selectedIds.size > 0 && eligibleIds === null) {
          setSelectedIds(new Set());
        }
      }}
    >
      <div className="felt-surface" aria-hidden="true">
        <div className="felt-ambient-room" />
        <div className="felt-table-3d">
          <div className="felt-rail-outer" />
          <div className="felt-well">
            <div className="felt-brocade" />
            <div className="felt-frame">
              <TableCornerHaitang difficulty={activeDifficulty} corner="tl" />
              <TableCornerHaitang difficulty={activeDifficulty} corner="tr" />
              <TableCornerHaitang difficulty={activeDifficulty} corner="bl" />
              <TableCornerHaitang difficulty={activeDifficulty} corner="br" />
            </div>
            <div className="felt-watermark">
              <TableCenterMotif difficulty={activeDifficulty} />
            </div>
            <div className="felt-well-shadow" />
          </div>
          <div className="felt-rail-lip" />
        </div>
        <div className="felt-overhead-glow" />
      </div>

      {isLobbyVisible ? (
        <LobbyScreen
          playerName={playerName}
          onChangePlayerName={handleChangeName}
          matchMode={cs.settings.matchMode}
          onChangeMatchMode={(m: MatchMode) => dispatch({ t: 'UPDATE_SETTINGS', patch: { matchMode: m } })}
          aiDifficulty={cs.settings.aiDifficulty}
          onChangeAiDifficulty={(d) => dispatch({ t: 'UPDATE_SETTINGS', patch: { aiDifficulty: d } })}
          connStatus={lanState.status}
          rooms={lanState.rooms}
          lanInfo={lanInfo}
          snapshot={lanState.snapshot}
          lanError={lanState.error}
          onClearLanError={() => lanRef.current?.clearError()}
          onSoloStart={handleSoloStart}
          onCreateRoom={() => {
            unlockAudio();
            lanRef.current?.send({
              type: 'CREATE_ROOM',
              playerName,
              matchMode: cs.settings.matchMode,
              aiDifficulty: cs.settings.aiDifficulty,
              aiSpeed: cs.settings.aiSpeed,
            });
          }}
          onJoinRoom={(code) => {
            unlockAudio();
            lanRef.current?.send({ type: 'JOIN_ROOM', code, playerName });
          }}
          onLeaveRoom={() => lanRef.current?.send({ type: 'LEAVE_ROOM' })}
          onToggleReady={(ready) => lanRef.current?.send({ type: 'SET_READY', ready })}
          onSwitchSeat={(seat) => lanRef.current?.send({ type: 'SWITCH_SEAT', seat })}
          onToggleSeatAi={(seat, enabled) => lanRef.current?.send({ type: 'SET_SEAT_AI', seat, enabled })}
          onChangeRoomSpeed={(aiSpeed: AiSpeed) => lanRef.current?.send({ type: 'UPDATE_ROOM_SPEED', aiSpeed })}
          onChangeRoomDifficulty={(aiDifficulty) =>
            lanRef.current?.send({ type: 'UPDATE_ROOM_DIFFICULTY', aiDifficulty })
          }
          onChangeRoomMode={(matchMode) => lanRef.current?.send({ type: 'UPDATE_ROOM_MODE', matchMode })}
          onStartMatch={() => {
            unlockAudio();
            lanRef.current?.send({ type: 'START_GAME' });
          }}
          onRefreshRooms={() => lanRef.current?.send({ type: 'LIST_ROOMS' })}
          onOpenLeaderboard={handleOpenLeaderboard}
        />
      ) : (
        <main className="table-shell" data-testid="game-table">
          <Hud
            state={g}
            mySeat={mySeat}
            seatNames={seatNames}
            seatOffline={seatOffline}
            seatTrustee={seatTrustee}
            countdownSec={countdownSec}
            muted={cs.muted}
            fullscreen={fullscreen}
            roomCode={isLanMatch ? snap.code : null}
            onToggleMute={handleToggleMute}
            onToggleFullscreen={handleToggleFullscreen}
            onOpenLeaderboard={handleOpenLeaderboard}
            onOpenRules={handleOpenRules}
            onOpenSettings={handleOpenSettings}
            onExitToLobby={handleExitToLobby}
          />

          <DealCeremony active={isDealing} round={g.round} dealKey={activeDealKey} />

          <TableVfx trigger={vfx} profile={profile} />

          {tableToastMsg ? (
            <div
              className="table-toast"
              role="status"
              aria-live="polite"
              data-testid="table-toast"
              onClick={(e) => {
                e.stopPropagation();
                if (isLanMatch) lanRef.current?.clearError();
                else dispatch({ t: 'CLEAR_ERROR' });
              }}
            >
              <span className="toast-braid" aria-hidden="true" />
              <span className="toast-pip" aria-hidden="true" />
              <span className="toast-text">{tableToastMsg}</span>
            </div>
          ) : null}

          <section
            className={`player-dock${isMyTurn && !isFinished ? ' is-my-turn' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            {!isFinished ? (
              <ActionBar
                phase={g.phase}
                isMyTurn={isMyTurn}
                canPass={g.lastPlay !== null}
                selectedCount={effectiveSelectedIds.size}
                legalCombos={legalCombos}
                chosenComboIdx={safeComboIdx}
                onSelectComboIdx={setChosenComboIdx}
                canSubmitTribute={eligibleIds !== null && selectedArray.length === 1 && eligibleIds.has(selectedArray[0]!)}
                straightFlushCount={straightFlushes.length}
                bombCount={allBombs.length}
                layoutMode={cs.settings.handLayout}
                onPlay={handlePlay}
                onPass={handlePass}
                onHint={handleHint}
                onSubmitTribute={handleSubmitTribute}
                onSelectStraightFlush={handlePickSf}
                onSelectBomb={handlePickBomb}
                onToggleLayout={handleToggleLayout}
                onClearSelection={handleClearSelection}
              />
            ) : null}

            {myPlace !== null && myHand.length === 0 ? (
              <div className="my-cleared-banner">
                <span className={`place-medal is-p${myPlace}`}>{PLACE_LABEL[myPlace]}</span>
              </div>
            ) : (
              <HandArea
                cards={myHand}
                levelRank={g.levelRank}
                selectedIds={effectiveSelectedIds}
                eligibleIds={eligibleIds}
                layoutMode={cs.settings.handLayout}
                dealing={isDealing}
                onToggleCard={handleToggleCard}
                onSetCardSelected={handleSetCardSelected}
                onToggleColumn={handleToggleColumn}
              />
            )}
          </section>

          {isFinished ? (
            <SettlementModal
              state={g}
              mySeat={mySeat}
              seatNames={seatNames}
              canControl={canControlMatch}
              onNextRound={() => {
                playSound('ui');
                setSelectedIds(new Set());
                setChosenComboIdx(0);
                if (isLanMatch) lanRef.current?.send({ type: 'NEXT_ROUND' });
                else dispatch({ t: 'NEXT_ROUND' });
              }}
              onNewMatch={() => {
                playSound('ui');
                setSelectedIds(new Set());
                setChosenComboIdx(0);
                if (isLanMatch) lanRef.current?.send({ type: 'RESET_MATCH' });
                else dispatch({ t: 'NEW_MATCH' });
              }}
              onBackLobby={handleExitToLobby}
            />
          ) : null}

          {showSettings ? (
            <SettingsModal
              settings={cs.settings}
              activeDifficulty={activeDifficulty}
              muted={cs.muted}
              canControlMatch={canControlMatch}
              onUpdate={updateSettings}
              onToggleMute={() => dispatch({ t: 'TOGGLE_MUTE' })}
              onResetMatch={() => {
                playSound('ui');
                if (isLanMatch) lanRef.current?.send({ type: 'RESET_MATCH' });
                else dispatch({ t: 'NEW_MATCH' });
              }}
              onClose={() => setShowSettings(false)}
            />
          ) : null}

          {showRules ? <RulesModal onClose={() => setShowRules(false)} /> : null}
        </main>
      )}

      {showLeaderboard ? (
        <Suspense fallback={null}>
          <LeaderboardModal
            currentPlayerName={playerName}
            onClose={() => setShowLeaderboard(false)}
          />
        </Suspense>
      ) : null}

      {showDev ? (
        <Suspense fallback={null}>
          <DevWorkbench onClose={() => setShowDev(false)} />
        </Suspense>
      ) : null}

      <span className="stage-version">{APP_VERSION}</span>
    </div>
  );
}
