import { useSandglassStore } from '../store/useSandglassStore';
import { orbBridge } from './orb';

import { t } from '../i18n';
const FADE_MS = 110;

/** 主窗口内容在收起前淡出（index.css 的 html.sg-to-orb），窗口回来后淡入 */
export function showMainContent() {
  document.documentElement.classList.remove('sg-to-orb');
}

/**
 * 收起成悬浮小条：先把防抖中的修改落盘，主窗口内容淡出，再让窗口缩进小条。
 * 小条放在侧栏左上角的「流沙」标记处，拖过就回到拖到的地方（Rust 侧记）；侧栏收成窄条时没有标记，收到窗口左上角。浏览器预览里没有桌面窗口。
 */
export async function collapseToOrb(): Promise<void> {
  const { flushPersist, showToast, settings } = useSandglassStore.getState();
  await flushPersist();
  const reduce =
    settings.motion === 'reduce' ||
    (settings.motion === 'system' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const el = document.querySelector<HTMLElement>('[data-orb-anchor]');
  const r = el?.getBoundingClientRect();
  const anchor = r && r.width > 0 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
  document.documentElement.classList.add('sg-to-orb');
  if (!reduce) await new Promise((resolve) => window.setTimeout(resolve, FADE_MS));
  try {
    if (await orbBridge.collapse(anchor, !reduce)) return;
    showToast(t('小条只在桌面端可用'));
  } catch {
    showToast(t('没收起来，请再试一次'));
  }
  showMainContent();
}
