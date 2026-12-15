import { useEffect, useState } from 'react';
import type { TimerSnapshot } from '../domain/types';
import { orbBridge, type OrbStats } from '../platform/orb';
import { IDLE_TIMER, timerService } from '../platform/timerService';
import { orbFace } from './orbFace';
import { OrbView } from './OrbView';
import { initLocale } from '../i18n';
import { loadDicts } from '../i18n/dicts';

const resolveTheme = (mode: OrbStats['themeMode']) =>
  mode === 'system' ? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : mode;

/** 小条窗口：只读。计时器订阅 Rust 事件，今天的时长和主题等主窗口广播 */
export function OrbApp() {
  const [timer, setTimer] = useState<TimerSnapshot>(IDLE_TIMER);
  const [stats, setStats] = useState<OrbStats>({ focusMinutes: 0, motif: 'sandglass', themeMode: 'light', unit: 'auto', locale: 'zh-Hant' });
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    document.body.classList.add('orb-mode');
    let offs: Array<() => void> = [];
    let cancelled = false;
    const svc = timerService();
    let revision = -1;
    const apply = (t: TimerSnapshot) => {
      if (t.revision < revision) return;
      revision = t.revision;
      setTimer(t);
      setNow(Date.now());
    };
    void (async () => {
      const list = await Promise.all([svc.onChange(apply), orbBridge.onStats(setStats)]);
      if (cancelled) list.forEach((off) => off());
      else offs = list;
      apply(await svc.get());
      await orbBridge.ready();
    })();
    return () => {
      cancelled = true;
      offs.forEach((off) => off());
    };
  }, []);

  // 语言跟着主窗口广播走：在渲染期同步，避免 setStats 后的这一帧仍显示旧语言
  loadDicts();
  initLocale(stats.locale);

  // 主题跟着主窗口；「跟随系统」时自己看系统明暗
  useEffect(() => {
    const el = document.documentElement;
    const apply = () => {
      const theme = resolveTheme(stats.themeMode);
      el.dataset.theme = theme;
      el.dataset.motif = stats.motif;
      void orbBridge.setAppearance(theme);
    };
    apply();
    if (stats.themeMode !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [stats.motif, stats.themeMode]);

  // 计时进行中每秒刷新一次；暂停和空闲时不跑
  useEffect(() => {
    if (!timer.running) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [timer.running]);

  return (
    <OrbView
      face={orbFace(timer, stats.focusMinutes, stats.unit, now)}
      motif={stats.motif}
      onRestore={() => void orbBridge.restore()}
      onDragStart={() => void orbBridge.startDragging()}
      onMenu={() => void orbBridge.popupMenu()}
    />
  );
}
