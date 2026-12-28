// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ActionBar } from '../src/client/components/ActionBar.tsx';
import { App } from '../src/client/App.tsx';
import { resetAudio } from '../src/client/audio/sound.ts';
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
});
