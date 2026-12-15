import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { getLocale, setLocale, t, tIn } from '../i18n';
import { loadDicts } from '../i18n/dicts';
import { createSeedSnapshot } from '../data/seed';
import { useSandglassStore } from '../store/useSandglassStore';

vi.mock('../components/hero/HeroScene', () => ({ HeroScene: () => null }));

const initial = useSandglassStore.getState();
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useSandglassStore.setState(initial, true);
  setLocale('zh-Hans');
});

describe('界面多语言', () => {
  it('简体直接返回原文；繁体与英文查字典；缺键回退原文', () => {
    loadDicts();
    expect(tIn('zh-Hans', '设置')).toBe('设置');
    expect(tIn('zh-Hant', '设置')).toBe('設定');
    expect(tIn('en', '设置')).toBe('Settings');
    expect(tIn('en', '一条不存在的文案')).toBe('一条不存在的文案');
  });

  it('插值保留占位符内容并跟随语言', () => {
    loadDicts();
    expect(tIn('zh-Hant', '已打开 {0}', ['笔记'])).toBe('已開啟 笔记');
    expect(tIn('en', '已打开 {0}', ['Note'])).toBe('Opened Note');
  });

  it('切换语言让组件里的文案立刻更新（整棵树重挂）', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} unobserve() {} takeRecords() { return []; } constructor() {} });
    const snapshot = createSeedSnapshot();
    useSandglassStore.setState({
      ...snapshot, phase: 'ready', hydrate: async () => {},
      initTimer: async () => () => {}, persist: async () => {},
      settings: { ...snapshot.settings, onboarded: true },
    });
    const { container } = render(<App />);
    expect(container.textContent).toContain('首页');
    useSandglassStore.setState((s) => ({ settings: { ...s.settings, locale: 'en' } }));
    await waitFor(() => expect(container.textContent).toContain('Home'));
    expect(getLocale()).toBe('en');
    useSandglassStore.setState((s) => ({ settings: { ...s.settings, locale: 'zh-Hant' } }));
    await waitFor(() => expect(container.textContent).toContain('首頁'));
  });
});
