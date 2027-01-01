/**
 * 满级掼蛋音频引擎：
 * - Web Audio 程序化牌桌音效（选牌、发牌、出牌、连牌、炸弹、同花顺、天王炸、进贡、接风、警报、胜负）
 * - 10 首 8-bit 复古电子背景音乐（HTMLAudioElement，支持随机轮播与单曲循环）+ Web Audio 程序化兜底
 * - 中文人声报牌（预采样 Audio Sprite public/voices/guandan.m4a 优先 + Web Speech API 兜底）
 * - 自动适配锁屏/后台省电暂停与无 Audio/AudioContext 测试环境静默降级
 */

import { cardRank } from '../../engine/cards.ts';
import { RANK_VOICE } from '../../engine/config.ts';
import type { Combo, GameEvent, Rank } from '../../engine/types.ts';
import { reportClientIssue } from '../net/telemetry.ts';

export type SoundName =
  | 'select'
  | 'deal'
  | 'play'
  | 'combo'
  | 'bomb'
  | 'straightFlush'
  | 'kingBomb'
  | 'pass'
  | 'tribute'
  | 'antiTribute'
  | 'catchWind'
  | 'alert'
  | 'win'
  | 'lose'
  | 'ui';

export type BgmTrackId =
  | '01-sunlit-village'
  | '02-starry-inn'
  | '03-castle-waltz'
  | '05-afternoon-jpop'
  | '06-summer-sunset'
  | '07-gold-morning'
  | '08-quiet-path'
  | '11-final-tile'
  | '12-arcade-swing'
  | '13-tea-time';

export type BgmTrack = 'random' | BgmTrackId;

export interface AudioPreferences {
  bgm: boolean;
  bgmTrack: BgmTrack;
  sfx: boolean;
  voice: boolean;
}

const DEFAULT_PREFS: AudioPreferences = {
  bgm: true,
  bgmTrack: 'random',
  sfx: true,
  voice: true,
};

const BGM_VOLUME = 0.3;

const BGM_FILE_ENTRIES: readonly { id: BgmTrackId; label: string; file: string }[] = [
  { id: '01-sunlit-village', label: '晴日小镇', file: '01-sunlit-village.mp3' },
  { id: '02-starry-inn', label: '星空夜话', file: '02-starry-inn.mp3' },
  { id: '03-castle-waltz', label: '复古圆舞', file: '03-castle-waltz.mp3' },
  { id: '05-afternoon-jpop', label: '午后流行', file: '05-afternoon-jpop.mp3' },
  { id: '06-summer-sunset', label: '夏日黄昏', file: '06-summer-sunset.mp3' },
  { id: '07-gold-morning', label: '明快晨曲', file: '07-gold-morning.mp3' },
  { id: '08-quiet-path', label: '林间静谧', file: '08-quiet-path.mp3' },
  { id: '11-final-tile', label: '加番时刻', file: '11-final-tile.mp3' },
  { id: '12-arcade-swing', label: '老街摇摆', file: '12-arcade-swing.mp3' },
  { id: '13-tea-time', label: '轻盈茶点', file: '13-tea-time.mp3' },
];

const BGM_FILE_MAP: Record<BgmTrackId, string> = Object.fromEntries(
  BGM_FILE_ENTRIES.map((t) => [t.id, t.file]),
) as Record<BgmTrackId, string>;

const BGM_TRACK_IDS: readonly BgmTrackId[] = BGM_FILE_ENTRIES.map((t) => t.id);

export const BGM_TRACK_FILES: readonly string[] = BGM_FILE_ENTRIES.map((t) => t.file);

export const BGM_TRACKS: readonly { id: BgmTrack; label: string }[] = [
  { id: 'random', label: '随机' },
  ...BGM_FILE_ENTRIES.map((t) => ({ id: t.id, label: t.label })),
];

export function isBgmTrack(v: unknown): v is BgmTrack {
  return v === 'random' || (typeof v === 'string' && Object.prototype.hasOwnProperty.call(BGM_FILE_MAP, v));
}

const N = {
  C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.0, A3: 220.0, Bb3: 233.08, B3: 246.94,
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, Fs4: 369.99, G4: 392.0, A4: 440.0, Bb4: 466.16, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, Fs5: 739.99, G5: 783.99, A5: 880.0, Bb5: 932.33, B5: 987.77,
  C6: 1046.5, D6: 1174.66, E6: 1318.51, Fs6: 1479.98,
} as const;

interface BgmChord {
  bass: number;
  fifth: number;
  upper: number;
  color: number;
}

type BgmTimbre = 'bell' | 'flute' | 'marimba';

interface BgmTrackData {
  stepSec: number;
  timbre: BgmTimbre;
  swing: number;
  chords: readonly BgmChord[];
  melody: readonly number[];
}

/** 程序化兜底旋律（无 Audio 或 MP3 加载失败时静默降级使用） */
const TRACK_SUNRISE: BgmTrackData = {
  stepSec: 0.228,
  timbre: 'bell',
  swing: 0,
  chords: [
    { bass: N.C3, fifth: N.G3, upper: N.E4, color: N.G4 },
    { bass: N.G3, fifth: N.D4, upper: N.B4, color: N.D5 },
    { bass: N.A3, fifth: N.E4, upper: N.C5, color: N.E5 },
    { bass: N.F3, fifth: N.C4, upper: N.A4, color: N.C5 },
    { bass: N.C3, fifth: N.G3, upper: N.E4, color: N.A4 },
    { bass: N.E3, fifth: N.B3, upper: N.G4, color: N.D5 },
    { bass: N.F3, fifth: N.C4, upper: N.A4, color: N.G4 },
    { bass: N.G3, fifth: N.D4, upper: N.B4, color: N.F4 },
    { bass: N.F3, fifth: N.C4, upper: N.A4, color: N.E5 },
    { bass: N.G3, fifth: N.D4, upper: N.B4, color: N.D5 },
    { bass: N.E3, fifth: N.B3, upper: N.G4, color: N.D5 },
    { bass: N.A3, fifth: N.E4, upper: N.C5, color: N.G5 },
    { bass: N.D3, fifth: N.A3, upper: N.F4, color: N.C5 },
    { bass: N.G3, fifth: N.D4, upper: N.B4, color: N.E5 },
    { bass: N.C3, fifth: N.G3, upper: N.E4, color: N.B4 },
    { bass: N.G3, fifth: N.D4, upper: N.B4, color: N.D5 },
  ],
  melody: [
    N.E5, 0, N.G5, N.A5, N.C6, 0, N.A5, N.G5,
    N.B5, 0, N.A5, N.G5, N.D5, 0, N.E5, N.G5,
    N.A5, N.G5, N.E5, 0, N.C5, N.D5, N.E5, N.G5,
    N.A5, 0, N.G5, N.F5, N.E5, 0, N.D5, 0,
    N.E5, 0, N.A5, N.G5, N.C6, 0, N.D6, N.C6,
    N.B5, 0, N.G5, N.E5, N.G5, 0, N.A5, N.B5,
    N.C6, 0, N.A5, N.G5, N.F5, N.G5, N.A5, 0,
    N.G5, 0, N.E5, N.D5, N.D5, 0, N.E5, 0,
    N.C6, 0, N.A5, N.G5, N.F5, 0, N.A5, N.C6,
    N.B5, 0, N.D6, N.B5, N.G5, 0, N.A5, N.G5,
    N.G5, N.A5, N.B5, 0, N.E5, N.G5, N.B5, 0,
    N.A5, 0, N.C6, N.A5, N.G5, 0, N.E5, 0,
    N.F5, 0, N.A5, N.C6, N.A5, N.G5, N.F5, 0,
    N.G5, N.A5, N.B5, N.D6, N.C6, 0, N.B5, 0,
    N.C6, 0, N.G5, N.E5, N.G5, 0, N.A5, N.C6,
    N.G5, 0, N.E5, N.D5, N.C5, 0, 0, 0,
  ],
};

/* ---------------- 全局音频上下文 ---------------- */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let bgmGain: GainNode | null = null;
let bgmBus: GainNode | null = null;
let bgmTimer: ReturnType<typeof setInterval> | null = null;
let bgmStep = 0;
let bgmNextTime = 0;
let bgmUnlocked = false;
let bgmAudio: HTMLAudioElement | null = null;
let bgmPlayingId: BgmTrackId | null = null;
let bgmShuffleQueue: BgmTrackId[] = [];
let bgmUseProceduralFallback = false;
let bgmPlaySeq = 0;
let noiseBuf: AudioBuffer | null = null;
let muted = false;
let prefs: AudioPreferences = { ...DEFAULT_PREFS };

interface VoiceSpriteData {
  buffer: AudioBuffer;
  clips: Record<string, readonly [number, number]>;
  pronunciationVersion: number;
}

interface VoiceSpriteRaw {
  clips: Record<string, readonly [number, number]>;
  pronunciationVersion: number;
  buffer: ArrayBuffer;
}

const LEGACY_MISPRONOUNCED_KEYS = new Set(['bomb4', 'bomb5', 'bomb6', 'bombBig']);
const VOICE_SPRITE_WAIT_TIMEOUT_MS = 320;
const VOICE_GAIN = 1.28;

let rawSpriteData: VoiceSpriteRaw | null = null;
let rawSpritePending: Promise<VoiceSpriteRaw | null> | null = null;
let spriteData: VoiceSpriteData | null = null;
let spritePending: Promise<VoiceSpriteData | null> | null = null;
let activeVoiceSource: AudioBufferSourceNode | null = null;
let voiceQueueTimer: ReturnType<typeof setTimeout> | null = null;
let voiceSeq = 0;

type ACWindow = Window & {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
};

function ensureAudio(): AudioContext | null {
  if (ctx !== null) return ctx;
  const w = typeof window === 'undefined' ? undefined : (window as ACWindow);
  const AC = w?.AudioContext ?? w?.webkitAudioContext;
  if (AC === undefined) return null;
  try {
    const c = new AC();
    const g = c.createGain();
    g.gain.value = muted ? 0 : 1;
    g.connect(c.destination);
    const bg = c.createGain();
    bg.gain.value = !muted && prefs.bgm ? 1 : 0;
    bg.connect(g);
    const bus = c.createGain();
    bus.gain.value = 1;
    bus.connect(bg);
    ctx = c;
    master = g;
    bgmGain = bg;
    bgmBus = bus;
    return c;
  } catch {
    ctx = null;
    return null;
  }
}

function noise(c: AudioContext): AudioBuffer {
  if (noiseBuf !== null) return noiseBuf;
  const n = Math.floor(c.sampleRate * 1);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  noiseBuf = buf;
  return buf;
}

/* ---------------- BGM 调度 ---------------- */

function scheduleBgmLead(
  c: AudioContext,
  dest: AudioNode,
  freq: number,
  at: number,
  timbre: BgmTimbre,
): void {
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(timbre === 'bell' ? 3600 : timbre === 'marimba' ? 3000 : 2300, at);

  const g = c.createGain();
  const attack = timbre === 'flute' ? 0.018 : timbre === 'marimba' ? 0.004 : 0.007;
  const decay = timbre === 'flute' ? 0.42 : timbre === 'marimba' ? 0.25 : 0.34;
  const amp = timbre === 'flute' ? 0.028 : timbre === 'marimba' ? 0.031 : 0.028;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(amp, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + decay);

  const o1 = c.createOscillator();
  o1.type = timbre === 'bell' ? 'triangle' : 'sine';
  o1.frequency.setValueAtTime(freq, at);
  o1.connect(lp);

  const o2 = c.createOscillator();
  o2.type = timbre === 'flute' ? 'triangle' : 'sine';
  o2.frequency.setValueAtTime(freq * (timbre === 'marimba' ? 4 : 2), at);
  const g2 = c.createGain();
  g2.gain.setValueAtTime(timbre === 'marimba' ? 0.14 : timbre === 'flute' ? 0.12 : 0.24, at);
  o2.connect(g2);
  g2.connect(lp);

  lp.connect(g);
  g.connect(dest);
  o1.start(at);
  o2.start(at);
  o1.stop(at + decay + 0.03);
  o2.stop(at + decay + 0.03);
}

function scheduleBgmBounce(
  c: AudioContext,
  dest: AudioNode,
  chord: BgmChord,
  stepInBar: number,
  at: number,
  timbre: BgmTimbre,
): void {
  const isBass = stepInBar === 0 || stepInBar === 4 || (timbre === 'marimba' && stepInBar === 6);
  const isChord = stepInBar === 2 || stepInBar === 6 || (timbre === 'flute' && stepInBar === 3);
  if (!isBass && !isChord) return;
  const freq =
    stepInBar === 0
      ? chord.bass
      : stepInBar === 4
        ? chord.fifth
        : stepInBar === 3
          ? chord.color
          : chord.upper;
  const dur = isBass ? 0.28 : 0.18;
  const amp = isBass ? 0.022 : 0.011;
  const o = c.createOscillator();
  o.type = isBass ? 'triangle' : 'sine';
  o.frequency.setValueAtTime(freq, at);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(amp, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g);
  g.connect(dest);
  o.start(at);
  o.stop(at + dur + 0.02);
}

function nextRandomTrackId(): BgmTrackId {
  if (bgmShuffleQueue.length === 0) {
    const pool = [...BGM_TRACK_IDS];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i]!;
      pool[i] = pool[j]!;
      pool[j] = tmp;
    }
    if (bgmPlayingId !== null && pool.length > 1 && pool[0] === bgmPlayingId) {
      const last = pool.length - 1;
      const tmp = pool[0]!;
      pool[0] = pool[last]!;
      pool[last] = tmp;
    }
    bgmShuffleQueue = pool;
  }
  return bgmShuffleQueue.shift()!;
}

function stopProceduralBgm(): void {
  if (bgmTimer !== null) {
    clearInterval(bgmTimer);
    bgmTimer = null;
  }
  if (ctx !== null && bgmGain !== null) {
    bgmGain.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
  }
}

function stopHtmlBgm(dispose = false): void {
  if (bgmAudio === null) return;
  if (dispose) {
    bgmAudio.onended = null;
    bgmAudio.onerror = null;
  }
  try {
    bgmAudio.pause();
  } catch {
    /* ignore */
  }
  if (dispose) {
    try {
      bgmAudio.removeAttribute('src');
      bgmAudio.load();
    } catch {
      /* ignore */
    }
    bgmAudio = null;
    bgmPlayingId = null;
  }
}

function pumpBgm(): void {
  if (!bgmUseProceduralFallback) return;
  if (ctx === null || bgmBus === null || muted || !prefs.bgm) return;
  const c = ctx;
  if (c.state === 'suspended') return;
  const track = TRACK_SUNRISE;
  if (bgmNextTime < c.currentTime) bgmNextTime = c.currentTime + 0.05;
  while (bgmNextTime < c.currentTime + 0.85) {
    const bar = Math.floor(bgmStep / 8);
    const stepInBar = bgmStep % 8;
    const when = bgmNextTime + (stepInBar % 2 === 1 ? track.swing : 0);
    const chord = track.chords[bar % track.chords.length]!;
    scheduleBgmBounce(c, bgmBus, chord, stepInBar, when, track.timbre);
    const note = track.melody[bgmStep % track.melody.length] ?? 0;
    if (note > 0) scheduleBgmLead(c, bgmBus, note, when, track.timbre);
    bgmStep = (bgmStep + 1) % track.melody.length;
    bgmNextTime += track.stepSec;
  }
}

function syncProceduralBgmLoop(): void {
  const c = ensureAudio();
  if (c === null) return;
  if (c.state === 'suspended') void c.resume();
  if (bgmGain !== null) {
    bgmGain.gain.setTargetAtTime(1, c.currentTime, 0.08);
  }
  if (bgmTimer === null) {
    bgmNextTime = Math.max(bgmNextTime, c.currentTime + 0.06);
    pumpBgm();
    bgmTimer = setInterval(pumpBgm, 120);
  }
}

function startHtmlBgmTrack(trackId: BgmTrackId): void {
  stopProceduralBgm();
  stopHtmlBgm(true);
  if (typeof Audio === 'undefined') {
    bgmUseProceduralFallback = true;
    syncProceduralBgmLoop();
    return;
  }
  const seq = ++bgmPlaySeq;
  const file = BGM_FILE_MAP[trackId];
  const audio = new Audio(`./audio/bgm/${file}`);
  audio.volume = BGM_VOLUME;
  audio.preload = 'auto';
  audio.loop = prefs.bgmTrack !== 'random';
  bgmAudio = audio;
  bgmPlayingId = trackId;
  audio.onended = () => {
    if (seq !== bgmPlaySeq || bgmAudio !== audio) return;
    if (prefs.bgmTrack === 'random' && bgmUnlocked && !muted && prefs.bgm) {
      startHtmlBgmTrack(nextRandomTrackId());
    }
  };
  audio.onerror = () => {
    if (seq !== bgmPlaySeq || bgmAudio !== audio) return;
    stopHtmlBgm(true);
    bgmUseProceduralFallback = true;
    syncProceduralBgmLoop();
  };
  const p = audio.play();
  if (p !== undefined && typeof p.catch === 'function') {
    void p.catch((err: unknown) => {
      if (seq !== bgmPlaySeq || bgmAudio !== audio) return;
      const name =
        err !== null && typeof err === 'object' && 'name' in err
          ? String((err as { name?: unknown }).name)
          : '';
      if (name === 'AbortError' || name === 'NotAllowedError') return;
      stopHtmlBgm(true);
      bgmUseProceduralFallback = true;
      syncProceduralBgmLoop();
    });
  }
}

function syncBgmLoop(forceRestart = false): void {
  if (typeof window === 'undefined') return;
  const hidden = typeof document !== 'undefined' && document.hidden;
  const shouldPlay = bgmUnlocked && !muted && prefs.bgm && !hidden;
  if (!shouldPlay) {
    stopProceduralBgm();
    stopHtmlBgm(false);
    return;
  }
  if (typeof Audio === 'undefined' || bgmUseProceduralFallback) {
    stopHtmlBgm(true);
    bgmUseProceduralFallback = true;
    syncProceduralBgmLoop();
    return;
  }
  stopProceduralBgm();
  const desiredLoop = prefs.bgmTrack !== 'random';
  if (
    !forceRestart &&
    bgmAudio !== null &&
    bgmPlayingId !== null &&
    (prefs.bgmTrack === 'random' || bgmPlayingId === prefs.bgmTrack)
  ) {
    bgmAudio.loop = desiredLoop;
    bgmAudio.volume = BGM_VOLUME;
    if (bgmAudio.paused) {
      const p = bgmAudio.play();
      if (p !== undefined && typeof p.catch === 'function') {
        void p.catch(() => {
          /* ignore autoplay block until next gesture */
        });
      }
    }
    return;
  }
  const targetId = prefs.bgmTrack === 'random' ? nextRandomTrackId() : prefs.bgmTrack;
  startHtmlBgmTrack(targetId);
}

/* ---------------- 牌桌程序化音效原语 ---------------- */

function cardSnap(c: AudioContext, at: number, gain: number, freq: number, q = 3.2, dur = 0.048): void {
  if (master === null) return;
  const src = c.createBufferSource();
  src.buffer = noise(c);
  src.playbackRate.value = 0.9 + Math.random() * 0.22;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.setValueAtTime(freq, at);
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f);
  f.connect(g);
  g.connect(master);
  src.start(at, Math.random() * 0.5);
  src.stop(at + dur + 0.02);
}

function swish(c: AudioContext, at: number, f0: number, f1: number, dur: number, gain: number): void {
  if (master === null) return;
  const src = c.createBufferSource();
  src.buffer = noise(c);
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 1.5;
  f.frequency.setValueAtTime(f0, at);
  f.frequency.exponentialRampToValueAtTime(Math.max(200, f1), at + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f);
  f.connect(g);
  g.connect(master);
  src.start(at, Math.random() * 0.45);
  src.stop(at + dur + 0.02);
}

function tone(
  c: AudioContext,
  at: number,
  freq: number,
  dur: number,
  gain: number,
  type: OscillatorType = 'sine',
): void {
  if (master === null) return;
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g);
  g.connect(master);
  o.start(at);
  o.stop(at + dur + 0.02);
}

function thump(c: AudioContext, at: number, f0: number, f1: number, dur: number, gain: number): void {
  if (master === null) return;
  const o = c.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(f0, at);
  o.frequency.exponentialRampToValueAtTime(Math.max(24, f1), at + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g);
  g.connect(master);
  o.start(at);
  o.stop(at + dur + 0.02);
}

function playAt(c: AudioContext, name: SoundName, at: number): void {
  switch (name) {
    case 'select':
      cardSnap(c, at, 0.14, 2400, 4.2, 0.028);
      break;

    case 'deal':
      for (let i = 0; i < 6; i++) {
        swish(c, at + i * 0.055, 2200, 880, 0.055, 0.12);
        cardSnap(c, at + i * 0.055 + 0.02, 0.11, 1850, 3.2, 0.03);
      }
      break;

    case 'play':
      swish(c, at, 1900, 750, 0.045, 0.14);
      cardSnap(c, at + 0.012, 0.34, 1550, 2.8, 0.055);
      thump(c, at + 0.01, 145, 55, 0.05, 0.16);
      break;

    case 'combo':
      swish(c, at, 2300, 900, 0.075, 0.18);
      cardSnap(c, at + 0.02, 0.32, 1750, 3.0, 0.05);
      cardSnap(c, at + 0.065, 0.36, 2050, 3.4, 0.055);
      tone(c, at + 0.03, N.E5, 0.14, 0.09, 'triangle');
      tone(c, at + 0.08, N.G5, 0.18, 0.1, 'triangle');
      break;

    case 'bomb':
      thump(c, at, 180, 34, 0.34, 0.45);
      swish(c, at, 950, 180, 0.28, 0.34);
      cardSnap(c, at + 0.01, 0.46, 1200, 1.5, 0.14);
      tone(c, at + 0.03, N.C4, 0.26, 0.11, 'sawtooth');
      tone(c, at + 0.05, N.G4, 0.28, 0.11, 'triangle');
      tone(c, at + 0.08, N.C5, 0.34, 0.12, 'triangle');
      break;

    case 'straightFlush':
      swish(c, at, 3200, 1100, 0.14, 0.22);
      thump(c, at + 0.04, 160, 42, 0.26, 0.34);
      [N.C5, N.E5, N.G5, N.B5, N.C6].forEach((f, idx) => {
        tone(c, at + idx * 0.045, f, 0.26, 0.11, 'triangle');
      });
      break;

    case 'kingBomb':
      thump(c, at, 220, 28, 0.48, 0.55);
      swish(c, at, 1400, 160, 0.42, 0.38);
      [N.C4, N.E4, N.G4, N.C5, N.E5, N.G5, N.C6].forEach((f, idx) => {
        tone(c, at + 0.03 + idx * 0.042, f, 0.45, 0.12, idx < 3 ? 'sawtooth' : 'triangle');
      });
      break;

    case 'pass':
      cardSnap(c, at, 0.14, 720, 2.0, 0.038);
      thump(c, at, 110, 62, 0.04, 0.08);
      break;

    case 'tribute':
      tone(c, at, N.G5, 0.18, 0.1, 'sine');
      tone(c, at + 0.09, N.C6, 0.28, 0.11, 'triangle');
      break;

    case 'antiTribute':
      thump(c, at, 165, 48, 0.24, 0.32);
      tone(c, at, N.G4, 0.18, 0.12, 'triangle');
      tone(c, at + 0.09, N.B4, 0.18, 0.12, 'triangle');
      tone(c, at + 0.18, N.D5, 0.36, 0.14, 'triangle');
      break;

    case 'catchWind':
      swish(c, at, 900, 2800, 0.16, 0.14);
      tone(c, at + 0.04, N.E5, 0.16, 0.09, 'sine');
      tone(c, at + 0.11, N.A5, 0.24, 0.11, 'triangle');
      break;

    case 'alert':
      tone(c, at, 1318.5, 0.12, 0.13, 'triangle');
      tone(c, at + 0.12, 1760, 0.18, 0.15, 'triangle');
      break;

    case 'win':
      [N.C5, N.E5, N.G5, N.C6, N.E6].forEach((f, idx) => {
        tone(c, at + idx * 0.08, f, 0.36, 0.12, 'triangle');
      });
      break;

    case 'lose':
      tone(c, at, N.G4, 0.24, 0.1, 'sine');
      tone(c, at + 0.16, N.E4, 0.26, 0.1, 'sine');
      tone(c, at + 0.34, N.C4, 0.4, 0.1, 'sine');
      break;

    case 'ui':
      cardSnap(c, at, 0.08, 2800, 6.0, 0.022);
      break;
  }
}

/* ---------------- 中文人声报牌（Sprite 优先 + SpeechSynthesis 兜底） ---------------- */

interface VoiceItem {
  key: string;
  text: string;
}

function stopActiveVoice(): void {
  voiceSeq += 1;
  if (voiceQueueTimer !== null) {
    clearTimeout(voiceQueueTimer);
    voiceQueueTimer = null;
  }
  if (activeVoiceSource !== null) {
    try {
      activeVoiceSource.stop();
      activeVoiceSource.disconnect();
    } catch {
      /* ignore */
    }
    activeVoiceSource = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
}

/**
 * 提前在首页大厅静默拉取语音报牌资源（无需 AudioContext），
 * 避免开局瞬间与 BGM 下载竞争带宽导致前几手报牌缺失。
 */
export function preloadVoiceAssets(): Promise<VoiceSpriteRaw | null> {
  if (rawSpriteData !== null) return Promise.resolve(rawSpriteData);
  if (rawSpritePending !== null) return rawSpritePending;
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return Promise.resolve(null);
  }
  const job = Promise.all([
    fetch('./voices/guandan.json').then((r) =>
      r.ok
        ? (r.json() as Promise<{
            clips?: Record<string, [number, number]>;
            pronunciationVersion?: number;
          }>)
        : null,
    ),
    fetch('./voices/guandan.m4a').then((r) => (r.ok ? r.arrayBuffer() : null)),
  ])
    .then(([meta, buf]) => {
      if (!meta?.clips || !buf) {
        reportClientIssue({
          kind: 'media_error',
          severity: 'warn',
          message: '中文报牌语音包资源缺失或返回异常',
          fingerprint: 'media_error:voice-sprite-missing',
        });
        return null;
      }
      rawSpriteData = {
        clips: meta.clips,
        pronunciationVersion: meta.pronunciationVersion ?? 1,
        buffer: buf,
      };
      return rawSpriteData;
    })
    .catch((err) => {
      reportClientIssue({
        kind: 'media_error',
        severity: 'warn',
        message: `中文报牌语音包加载失败：${err instanceof Error ? err.message : 'unknown'}`,
        fingerprint: 'media_error:voice-sprite-fetch',
      });
      return null;
    })
    .finally(() => {
      rawSpritePending = null;
    });
  rawSpritePending = job;
  return job;
}

function loadVoiceSprite(c: AudioContext): Promise<VoiceSpriteData | null> {
  if (spriteData !== null) return Promise.resolve(spriteData);
  if (spritePending !== null) return spritePending;
  if (typeof c.decodeAudioData !== 'function') {
    return Promise.resolve(null);
  }
  const job = preloadVoiceAssets()
    .then(async (raw) => {
      if (raw === null) return null;
      // 使用 slice(0) 避免 decodeAudioData 分离缓存的 ArrayBuffer，便于后续重试
      const decoded = await c.decodeAudioData(raw.buffer.slice(0));
      spriteData = {
        buffer: decoded,
        clips: raw.clips,
        pronunciationVersion: raw.pronunciationVersion,
      };
      return spriteData;
    })
    .catch((err) => {
      reportClientIssue({
        kind: 'media_error',
        severity: 'warn',
        message: `中文报牌语音包解码失败：${err instanceof Error ? err.message : 'unknown'}`,
        fingerprint: 'media_error:voice-sprite-decode',
      });
      return null;
    })
    .finally(() => {
      spritePending = null;
    });
  spritePending = job;
  return job;
}

function speakFallback(text: string): void {
  if (muted || !prefs.voice || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  if (typeof SpeechSynthesisUtterance === 'undefined') return;
  try {
    const synth = window.speechSynthesis;
    const voices = synth.getVoices();
    const zh =
      voices.find((v) => /^zh(-|_)?(cn|hans)/i.test(v.lang) && /\b(han|binbin)\b/i.test(v.name)) ??
      voices.find((v) => /^zh(-|_)?(cn|hans)/i.test(v.lang)) ??
      voices.find((v) => /^zh/i.test(v.lang));
    const spoken = text
      .replace(/炸弹/g, '诈旦')
      .replace(/五炸/g, '五诈')
      .replace(/六炸/g, '六诈');
    const u = new SpeechSynthesisUtterance(spoken);
    u.lang = zh?.lang ?? 'zh-CN';
    if (zh) u.voice = zh;
    u.rate = 1.15;
    u.volume = 0.92;
    synth.cancel();
    synth.speak(u);
  } catch {
    /* ignore */
  }
}

function playVoiceQueue(items: readonly VoiceItem[]): void {
  if (muted || !prefs.voice || items.length === 0) return;
  stopActiveVoice();
  const seq = voiceSeq;
  const c = ensureAudio();
  if (c === null) {
    speakFallback(items.map((x) => x.text).join('，'));
    return;
  }

  const ensureRunning = async (): Promise<void> => {
    if (c.state === 'suspended' && typeof c.resume === 'function') {
      try {
        await c.resume();
      } catch {
        /* ignore */
      }
    }
  };

  const runWithSprite = async (data: VoiceSpriteData | null): Promise<void> => {
    if (seq !== voiceSeq || muted || !prefs.voice) return;
    if (data === null) {
      speakFallback(items.map((x) => x.text).join('，'));
      return;
    }
    await ensureRunning();
    if (seq !== voiceSeq || muted || !prefs.voice) return;

    const playStep = (idx: number): void => {
      if (seq !== voiceSeq || muted || !prefs.voice || idx >= items.length || master === null) return;
      const item = items[idx]!;
      const clip =
        data.pronunciationVersion < 2 && LEGACY_MISPRONOUNCED_KEYS.has(item.key)
          ? undefined
          : data.clips[item.key];
      if (!clip) {
        speakFallback(item.text);
        if (idx + 1 < items.length) {
          voiceQueueTimer = setTimeout(() => playStep(idx + 1), 460);
        }
        return;
      }
      const src = c.createBufferSource();
      src.buffer = data.buffer;
      const g = c.createGain();
      g.gain.value = VOICE_GAIN;
      src.connect(g);
      g.connect(master);
      src.onended = () => {
        if (activeVoiceSource === src) activeVoiceSource = null;
        try {
          src.disconnect();
          g.disconnect();
        } catch {
          /* ignore */
        }
        if (seq === voiceSeq && idx + 1 < items.length) {
          voiceQueueTimer = setTimeout(() => playStep(idx + 1), 90);
        }
      };
      activeVoiceSource = src;
      src.start(0, Math.max(0, clip[0]), Math.max(0.05, clip[1]));
    };
    playStep(0);
  };

  if (spriteData !== null) {
    void runWithSprite(spriteData);
    return;
  }

  // 若开局瞬间语音包仍在弱网下载/解码中，短暂等待后立即切兜底报牌，避免开局前几手无声
  let settled = false;
  const spriteJob = loadVoiceSprite(c);
  const fallbackTimer = setTimeout(() => {
    if (settled || seq !== voiceSeq || muted || !prefs.voice) return;
    settled = true;
    speakFallback(items.map((x) => x.text).join('，'));
  }, VOICE_SPRITE_WAIT_TIMEOUT_MS);

  void spriteJob.then((data) => {
    clearTimeout(fallbackTimer);
    if (settled) return;
    settled = true;
    void runWithSprite(data);
  });
}

/** 根据打出的牌型映射语音词条 */
export function voiceForCombo(combo: Combo): VoiceItem {
  const leadRank: Rank = cardRank(combo.displayOrder[0] ?? combo.cards[0]!);
  const rankWord = RANK_VOICE[leadRank] ?? '';
  switch (combo.type) {
    case 'single':
      return { key: `s${leadRank}`, text: rankWord };
    case 'pair':
      return { key: `p${leadRank}`, text: `对${rankWord}` };
    case 'triple':
      return { key: `t${leadRank}`, text: `三个${rankWord}` };
    case 'fullHouse':
      return { key: 'fullHouse', text: '三带二' };
    case 'straight':
      return { key: 'straight', text: '顺子' };
    case 'tube':
      return { key: 'tube', text: '三连对' };
    case 'plate':
      return { key: 'plate', text: '钢板' };
    case 'straightFlush':
      return { key: 'straightFlush', text: '同花顺' };
    case 'kingBomb':
      return { key: 'kingBomb', text: '四大天王' };
    case 'bomb':
      if (combo.length === 4) return { key: 'bomb4', text: '炸弹' };
      if (combo.length === 5) return { key: 'bomb5', text: '五炸' };
      if (combo.length === 6) return { key: 'bomb6', text: '六炸' };
      return { key: 'bombBig', text: '超级炸弹' };
  }
}

/* ---------------- 对外 API ---------------- */

export function unlockAudio(): void {
  const wasUnlocked = bgmUnlocked;
  bgmUnlocked = true;
  const c = ensureAudio();
  const wasSuspended = c !== null && c.state === 'suspended';
  if (wasSuspended) void c.resume();
  const htmlPaused = bgmAudio !== null && bgmAudio.paused;
  if (!wasUnlocked || wasSuspended || htmlPaused || (bgmAudio === null && bgmTimer === null)) {
    syncBgmLoop();
  }
  if (c !== null) void loadVoiceSprite(c);
}

export function setMuted(v: boolean): void {
  muted = v;
  if (master !== null && ctx !== null) {
    master.gain.setTargetAtTime(v ? 0 : 1, ctx.currentTime, 0.01);
  }
  if (v) stopActiveVoice();
  syncBgmLoop();
}

export function isMuted(): boolean {
  return muted;
}

export function setAudioPreferences(next: Partial<AudioPreferences>): void {
  const merged: AudioPreferences = {
    bgm: next.bgm ?? prefs.bgm,
    bgmTrack: next.bgmTrack ?? prefs.bgmTrack,
    sfx: next.sfx ?? prefs.sfx,
    voice: next.voice ?? prefs.voice,
  };
  const trackChanged = merged.bgmTrack !== prefs.bgmTrack;
  const bgmChanged = merged.bgm !== prefs.bgm;
  const voiceOff = !merged.voice && prefs.voice;
  prefs = merged;

  if (trackChanged) {
    bgmUseProceduralFallback = false;
    bgmStep = 0;
    if (merged.bgmTrack === 'random') bgmShuffleQueue = [];
    if (ctx !== null && bgmGain !== null) {
      if (bgmBus !== null) {
        const old = bgmBus;
        old.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
        setTimeout(() => {
          try {
            old.disconnect();
          } catch {
            /* ignore */
          }
        }, 120);
      }
      const nextBus = ctx.createGain();
      nextBus.gain.value = 1;
      nextBus.connect(bgmGain);
      bgmBus = nextBus;
      bgmNextTime = ctx.currentTime + 0.04;
    } else {
      bgmNextTime = 0;
    }
  }
  if (voiceOff) stopActiveVoice();
  if (bgmChanged || trackChanged) syncBgmLoop(trackChanged);
}

export function playSound(name: SoundName): void {
  if (muted || !prefs.sfx) return;
  const c = ensureAudio();
  if (c === null) return;
  if (c.state === 'suspended') void c.resume();
  playAt(c, name, c.currentTime + 0.005);
}

/** 驱动一组引擎事件的音效 + 中文报牌语音 */
export function playEvents(events: readonly GameEvent[], myTeam: 0 | 1): void {
  if (muted || events.length === 0) return;

  const sfxList: SoundName[] = [];
  const voices: VoiceItem[] = [];

  for (const e of events) {
    switch (e.t) {
      case 'deal':
        sfxList.push('deal');
        break;
      case 'antiTribute':
        sfxList.push('antiTribute');
        voices.push({ key: 'antiTribute', text: '抗贡' });
        break;
      case 'tribute':
        sfxList.push('tribute');
        voices.push({ key: 'tribute', text: '进贡' });
        break;
      case 'returnTribute':
        sfxList.push('tribute');
        voices.push({ key: 'returnTribute', text: '还贡' });
        break;
      case 'play': {
        const c = e.combo;
        if (c.type === 'kingBomb') sfxList.push('kingBomb');
        else if (c.type === 'straightFlush') sfxList.push('straightFlush');
        else if (c.type === 'bomb') sfxList.push('bomb');
        else if (c.length >= 4) sfxList.push('combo');
        else sfxList.push('play');
        voices.push(voiceForCombo(c));
        break;
      }
      case 'pass':
        sfxList.push('pass');
        voices.push({ key: 'pass', text: '不要' });
        break;
      case 'report':
        if (e.remaining <= 2) sfxList.push('alert');
        voices.push({
          key: `rem${e.remaining}`,
          text: e.remaining === 1 ? '报单' : e.remaining === 2 ? '报双' : `剩${e.remaining}张`,
        });
        break;
      case 'finish':
        if (e.place === 1) voices.push({ key: 'firstOut', text: '头游' });
        break;
      case 'trickClear':
        if (e.catchWind) {
          sfxList.push('catchWind');
          voices.push({ key: 'catchWind', text: '接风' });
        }
        break;
      case 'roundOver':
      case 'matchOver': {
        const won = e.summary.winningTeam === myTeam;
        sfxList.push(won ? 'win' : 'lose');
        if (e.summary.isDoubleDown) {
          voices.push({ key: 'doubleWin', text: '双上' });
        }
        break;
      }
      default:
        break;
    }
  }

  if (prefs.sfx && sfxList.length > 0) {
    const c = ensureAudio();
    if (c !== null) {
      if (c.state === 'suspended') void c.resume();
      const t0 = c.currentTime + 0.008;
      const uniq = [...new Set(sfxList)].slice(0, 3);
      uniq.forEach((n, i) => playAt(c, n, t0 + i * 0.07));
    }
  }

  if (prefs.voice && voices.length > 0) {
    // 每批最多播 2 段语音（如「对A」+「报单」），清爽不啰嗦
    playVoiceQueue(voices.slice(0, 2));
  }
}

export function resetAudio(): void {
  stopActiveVoice();
  rawSpriteData = null;
  rawSpritePending = null;
  spriteData = null;
  spritePending = null;
  bgmPlaySeq++;
  stopHtmlBgm(true);
  bgmShuffleQueue = [];
  bgmUseProceduralFallback = false;
  if (bgmTimer !== null) {
    clearInterval(bgmTimer);
    bgmTimer = null;
  }
  bgmStep = 0;
  bgmNextTime = 0;
  bgmUnlocked = false;
  bgmGain = null;
  bgmBus = null;
  noiseBuf = null;
  master = null;
  ctx = null;
  muted = false;
  prefs = { ...DEFAULT_PREFS };
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopProceduralBgm();
      stopHtmlBgm(false);
      if (ctx !== null && ctx.state === 'running') void ctx.suspend();
    } else if (bgmUnlocked) {
      if (ctx !== null && ctx.state === 'suspended') void ctx.resume();
      syncBgmLoop();
    }
  });
}
