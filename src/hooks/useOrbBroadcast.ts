import { useEffect, useRef } from 'react';
import { orbBridge, type OrbStats } from '../platform/orb';
import { showMainContent } from '../platform/orbActions';

/** 主窗口把今天的专注时长、主题和时长单位广播给悬浮小条；小条刚加载好时再补发一次。窗口从小条展开后把内容淡入 */
export function useOrbBroadcast(enabled: boolean, stats: OrbStats) {
  const latest = useRef(stats);
  latest.current = stats;
  const { focusMinutes, motif, themeMode, unit, locale } = stats;

  useEffect(() => {
    if (enabled) void orbBridge.broadcast({ focusMinutes, motif, themeMode, unit, locale });
  }, [enabled, focusMinutes, motif, themeMode, unit, locale]);

  useEffect(() => {
    if (!enabled) return;
    const offs: Array<() => void> = [];
    let cancelled = false;
    const keep = (fn: () => void) => (cancelled ? fn() : offs.push(fn));
    void orbBridge.onReady(() => void orbBridge.broadcast(latest.current)).then(keep);
    void orbBridge.onMainShown(showMainContent).then(keep);
    // 兜底：窗口拿到焦点后内容一定要看得见。展开动画途中也会拿到焦点，所以等动画（约 250ms）放完再显示
    let timer = 0;
    const onFocus = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(showMainContent, 320);
    };
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      offs.forEach((off) => off());
      window.clearTimeout(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [enabled]);
}
