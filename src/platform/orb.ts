import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../data/repository';
import type { AppSettings, MotifKey, ThemeMode } from '../domain/types';
import type { Locale } from '../i18n/types';

/**
 * 悬浮小条（2.7.7 U7）。小条窗口只读：计时状态自己订阅 Rust 的计时器事件，
 * 今天的专注时长和主题由主窗口广播过来，小条不读写数据。
 * 收起 / 展开的窗口动画和小条的位置都在 Rust（src-tauri/src/orb.rs）。
 */
import { t } from '../i18n';
export interface OrbStats {
  focusMinutes: number;
  motif: MotifKey;
  themeMode: ThemeMode;
  unit: AppSettings['orbUnit'];
  /** 小条窗口跟着主窗口的语言显示 */
  locale: Locale;
}

/** 「流沙」标记在主窗口里的位置（CSS 像素，原点在窗口左上角） */
export interface OrbAnchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

const STATS_EVENT = 'sandglass:orb-stats';
const READY_EVENT = 'sandglass:orb-ready';
const MAIN_SHOWN_EVENT = 'sandglass:main-shown';

export const orbBridge = {
  /** 收起工作台，收进 anchor 处留一个小条；浏览器预览里没有桌面窗口，返回 false */
  async collapse(anchor: OrbAnchor | null, animate: boolean): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    await invoke('orb_collapse_cmd', { anchor, animate });
    return true;
  },
  /** 展开工作台（Rust 侧看到小条开着，会从小条处展开） */
  async restore(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('show_main_window_cmd', { route: null });
  },
  async hide(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('orb_hide_cmd');
  },

  /** 主窗口 → 小条 */
  async broadcast(stats: OrbStats): Promise<void> {
    if (!isTauriRuntime()) return;
    const { emitTo } = await import('@tauri-apps/api/event');
    await emitTo('orb', STATS_EVENT, stats);
  },
  async onStats(cb: (stats: OrbStats) => void): Promise<() => void> {
    if (!isTauriRuntime()) return () => {};
    const { listen } = await import('@tauri-apps/api/event');
    return listen<OrbStats>(STATS_EVENT, (e) => cb(e.payload));
  },
  /** 小条窗口加载好后向主窗口要一次数据（主窗口先广播时小条可能还没在听） */
  async ready(): Promise<void> {
    if (!isTauriRuntime()) return;
    const { emitTo } = await import('@tauri-apps/api/event');
    await emitTo('main', READY_EVENT);
  },
  async onReady(cb: () => void): Promise<() => void> {
    if (!isTauriRuntime()) return () => {};
    const { listen } = await import('@tauri-apps/api/event');
    return listen(READY_EVENT, () => cb());
  },
  /** 主窗口重新显示（从小条展开或别的入口），前端据此把内容淡入 */
  async onMainShown(cb: () => void): Promise<() => void> {
    if (!isTauriRuntime()) return () => {};
    const { listen } = await import('@tauri-apps/api/event');
    return listen(MAIN_SHOWN_EVENT, () => cb());
  },

  async startDragging(): Promise<void> {
    if (!isTauriRuntime()) return;
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().startDragging();
  },

  /** 毛玻璃的明暗跟着工作台主题，而不是跟着系统 */
  async setAppearance(theme: 'light' | 'dark'): Promise<void> {
    if (!isTauriRuntime()) return;
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().setTheme(theme);
  },

  /** 右键菜单：展开工作台 / 关掉小条（系统原生菜单，小窗口里放不下网页菜单） */
  async popupMenu(): Promise<void> {
    if (!isTauriRuntime()) return;
    const { Menu } = await import('@tauri-apps/api/menu');
    const menu = await Menu.new({
      items: [
        { id: 'orb-restore', text: t('展开工作台'), action: () => void orbBridge.restore() },
        { id: 'orb-close', text: t('关掉小条'), action: () => void orbBridge.hide() },
      ],
    });
    await menu.popup();
  },
};
