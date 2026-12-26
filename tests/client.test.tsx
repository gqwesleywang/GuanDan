// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
});
