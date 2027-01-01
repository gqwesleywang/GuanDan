// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionBar } from '../src/client/components/ActionBar.tsx';
import { App } from '../src/client/App.tsx';
import { playEvents, preloadVoiceAssets, resetAudio } from '../src/client/audio/sound.ts';
import { clearStoredSettings } from '../src/client/store.ts';

beforeEach(() => {
  clearStoredSettings();
  resetAudio();
});

afterEach(() => {
  cleanup();
});

describe('客户端渲染与核心交互冒烟测试', () => {
  it('SSR 渲染正常包含大厅入口且无异常报错', () => {
    const html = renderToString(createElement(App));
    expect(html).toContain('满级掼蛋');
    expect(html).toContain('单人开局');
    expect(html).toContain('创建房间');
  });

  it('从大厅进入单人开局，支持手牌排布切换、提示选牌、规则与设置弹窗', () => {
    render(createElement(App));
    expect(screen.getByTestId('home-lobby')).toBeTruthy();

    fireEvent.click(screen.getByTestId('solo-start'));
    expect(screen.getByTestId('game-table')).toBeTruthy();
    expect(screen.getByTestId('level-pill')).toBeTruthy();

    // 初始 27 张牌完整渲染
    const cards = screen.getByTestId('hand-area').querySelectorAll('[data-card-id]');
    expect(cards.length).toBe(27);

    // 切换手牌排布（竖叠 <-> 横排）
    fireEvent.click(screen.getByTestId('toggle-layout'));
    expect(screen.getByTestId('hand-area').classList.contains('is-fan')).toBe(true);
    fireEvent.click(screen.getByTestId('toggle-layout'));
    expect(screen.getByTestId('hand-area').classList.contains('is-columns')).toBe(true);

    // 打开与关闭设置、规则图卡
    fireEvent.click(screen.getByTestId('btn-rules'));
    expect(screen.getByTestId('rules-modal')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('rules-modal')).toBeNull();

    fireEvent.click(screen.getByTestId('btn-settings'));
    expect(screen.getByTestId('settings-modal')).toBeTruthy();
    fireEvent.click(screen.getByTestId('setting-mute-toggle'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('settings-modal')).toBeNull();

    // 返回大厅
    fireEvent.click(screen.getByTestId('btn-lobby'));
    expect(screen.getByTestId('home-lobby')).toBeTruthy();
  });

  it('默认启用像素化烘焙资源（一体化织物桌面、无 SVG 滤镜主标、合图牌面），并支持 ?vector=1 切回母版', () => {
    const { container } = render(createElement(App));
    expect(container.querySelector('img.felt-well-img')).toBeTruthy();
    expect(container.querySelector('img.lobby-crest-svg.is-baked')).toBeTruthy();
    expect(container.querySelector('svg filter')).toBeNull();

    fireEvent.click(screen.getByTestId('solo-start'));
    expect(container.querySelector('img.brand-logo-svg.is-baked')).toBeTruthy();
    expect(container.querySelectorAll('.pcard-art-sprite').length).toBeGreaterThanOrEqual(27);
    expect(container.querySelector('svg clipPath')).toBeNull();
    expect(container.querySelector('svg filter')).toBeNull();
    cleanup();

    // 切回 ?vector=1 实时矢量母版模式
    window.history.replaceState({}, '', '/?vector=1');
    try {
      const vec = render(createElement(App));
      expect(vec.container.querySelector('svg.felt-medallion-svg')).toBeTruthy();
      expect(vec.container.querySelector('svg.lobby-crest-svg')).toBeTruthy();
      fireEvent.click(screen.getByTestId('solo-start'));
      expect(vec.container.querySelector('svg.brand-logo-svg')).toBeTruthy();
      expect(vec.container.querySelectorAll('svg.pcard-art').length).toBeGreaterThanOrEqual(27);
    } finally {
      window.history.replaceState({}, '', '/');
    }
  });

  it('操作栏支持「要不起」智能高亮与悬浮牌型预览（不撑宽出牌按钮）', () => {
    const noop = () => {};
    const { rerender } = render(
      createElement(ActionBar, {
        phase: 'playing',
        isMyTurn: true,
        canPass: true,
        mustPass: true,
        selectedCount: 0,
        legalCombos: [],
        chosenComboIdx: 0,
        onSelectComboIdx: noop,
        canSubmitTribute: false,
        straightFlushCount: 0,
        bombCount: 0,
        layoutMode: 'columns',
        onPlay: noop,
        onPass: noop,
        onHint: noop,
        onSubmitTribute: noop,
        onSelectStraightFlush: noop,
        onSelectBomb: noop,
        onToggleLayout: noop,
        onClearSelection: noop,
      }),
    );
    const passBtn = screen.getByTestId('btn-pass');
    expect(passBtn.textContent).toBe('要不起');
    expect(passBtn.classList.contains('is-must-pass')).toBe(true);
    expect((screen.getByTestId('btn-hint') as HTMLButtonElement).disabled).toBe(true);

    rerender(
      createElement(ActionBar, {
        phase: 'playing',
        isMyTurn: true,
        canPass: true,
        mustPass: false,
        selectedCount: 2,
        legalCombos: [
          {
            type: 'pair',
            cards: [0, 54],
            mainPower: 2,
            bombTier: 0,
            length: 2,
            wildBindings: [],
            displayOrder: [0, 54],
          },
        ],
        chosenComboIdx: 0,
        onSelectComboIdx: noop,
        canSubmitTribute: false,
        straightFlushCount: 0,
        bombCount: 1,
        layoutMode: 'columns',
        onPlay: noop,
        onPass: noop,
        onHint: noop,
        onSubmitTribute: noop,
        onSelectStraightFlush: noop,
        onSelectBomb: noop,
        onToggleLayout: noop,
        onClearSelection: noop,
      }),
    );
    expect(screen.getByTestId('btn-pass').textContent).toBe('不出');
    expect(screen.getByTestId('btn-play').textContent).toBe('出牌');
    expect(document.querySelector('.combo-preview-pill')?.textContent).toContain('对子');
  });

  it('大厅与对局/结算页面均保持顶部功能栏可用，且独立于牌桌层不被结算遮罩挡住', () => {
    render(createElement(App));
    expect(screen.getByTestId('home-lobby')).toBeTruthy();

    // 大厅页即展示声音/全屏/榜/规则/设置，不展示多余的「大厅」返回键
    const topBar = screen.getByTestId('global-top-actions');
    expect(topBar).toBeTruthy();
    expect(screen.getByTestId('btn-mute')).toBeTruthy();
    expect(screen.getByTestId('btn-fullscreen')).toBeTruthy();
    expect(screen.getByTestId('btn-leaderboard')).toBeTruthy();
    expect(screen.getByTestId('btn-rules')).toBeTruthy();
    expect(screen.getByTestId('btn-settings')).toBeTruthy();
    expect(screen.queryByTestId('btn-lobby')).toBeNull();

    // 大厅内可直接打开设置与规则弹窗，且大厅内不显示「重新开赛」
    fireEvent.click(screen.getByTestId('btn-settings'));
    expect(screen.getByTestId('settings-modal')).toBeTruthy();
    expect(screen.queryByTestId('setting-reset-match')).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('settings-modal')).toBeNull();

    fireEvent.click(screen.getByTestId('btn-rules'));
    expect(screen.getByTestId('rules-modal')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('rules-modal')).toBeNull();

    // 静音按钮在大厅直接切换状态
    const muteBtn = screen.getByTestId('btn-mute');
    expect(muteBtn.classList.contains('is-muted')).toBe(false);
    fireEvent.click(muteBtn);
    expect(muteBtn.classList.contains('is-muted')).toBe(true);

    // 进入对局后，顶部栏位于 game-table 外部兄弟层级（可浮在结算弹窗之上）并显示「大厅」按钮
    fireEvent.click(screen.getByTestId('solo-start'));
    const table = screen.getByTestId('game-table');
    expect(table.contains(topBar)).toBe(false);
    expect(screen.getByTestId('btn-lobby')).toBeTruthy();

    fireEvent.click(screen.getByTestId('btn-settings'));
    expect(screen.getByTestId('setting-reset-match')).toBeTruthy();
  });

  it('开局语音包预加载失败或较慢时首手出牌能及时兜底播报，避免开局静默', async () => {
    vi.useFakeTimers();
    const spoken: string[] = [];
    const origFetch = globalThis.fetch;
    const origSpeech = window.speechSynthesis;
    const origUtterance = globalThis.SpeechSynthesisUtterance;
    const origAC = (window as unknown as { AudioContext?: unknown }).AudioContext;

    class MockUtterance {
      text: string;
      lang = '';
      rate = 1;
      volume = 1;
      voice: unknown = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    // 模拟弱网：语音包 fetch 一直挂起未返回
    globalThis.fetch = vi.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        getVoices: () => [],
        cancel: vi.fn(),
        speak: vi.fn((u: { text: string }) => {
          spoken.push(u.text);
        }),
      },
    });
    (globalThis as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance =
      MockUtterance;
    (window as unknown as { AudioContext: unknown }).AudioContext = class MockAudioContext {
      state = 'running';
      currentTime = 0;
      sampleRate = 44100;
      destination = {};
      resume = vi.fn(() => Promise.resolve());
      decodeAudioData = vi.fn(() => new Promise(() => {}));
      createGain = () => ({
        gain: { value: 1, setTargetAtTime: vi.fn(), setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
      });
      createBuffer = () => ({ getChannelData: () => new Float32Array(44100) });
      createBufferSource = () => ({
        buffer: null,
        playbackRate: { value: 1 },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      });
      createBiquadFilter = () => ({
        type: 'bandpass',
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        Q: { value: 1 },
        connect: vi.fn(),
      });
      createOscillator = () => ({
        type: 'sine',
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      });
    };

    try {
      void preloadVoiceAssets();
      playEvents(
        [
          {
            t: 'play',
            seat: 1,
            remaining: 25,
            combo: {
              type: 'pair',
              cards: [0, 54],
              mainPower: 2,
              bombTier: 0,
              length: 2,
              wildBindings: [],
              displayOrder: [0, 54],
            },
          },
        ],
        0,
      );

      // 超过短等待阈值（320ms）后，立即触发兜底报牌，不静默
      await vi.advanceTimersByTimeAsync(360);
      expect(spoken).toEqual(['对二']);
    } finally {
      vi.useRealTimers();
      globalThis.fetch = origFetch;
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: origSpeech,
      });
      (globalThis as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance =
        origUtterance;
      (window as unknown as { AudioContext?: unknown }).AudioContext = origAC;
    }
  });
});
