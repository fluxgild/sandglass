import { isImeKey } from './utils/ime';
import { isWindows, keys } from './platform/system';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  ArrowLeft,
  Search,
  Sun,
  Moon,
  Maximize2,
  CircleHelp,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { MOTIFS } from './domain/motifs';
import { THEME_MOTION } from './theme/motion';
import { computeWeeklyTelemetry } from './domain/telemetry';
import { useTodayStats } from './hooks/useTodayStats';
import type { NavView } from './domain/types';
import { currentWindowLabel, desktopBridge } from './platform/desktop';
import { onWindowSync, useSandglassStore } from './store/useSandglassStore';
import { soundEngine } from './utils/soundEngine';
import { attachAgentBridge } from './platform/agentService';
import { todayTodoCount } from './domain/projectStatus';
import { formatFriendlyDate, formatHoursShort, todayIso } from './utils/date';
import { MotifIcon } from './components/MotifIcon';
import { NavIcon } from './components/NavIcon';
import { useOrbBroadcast } from './hooks/useOrbBroadcast';
import { collapseToOrb } from './platform/orbActions';
import { NAV_LABEL, visibleNav } from './domain/nav';
import { PixelMeter } from './components/PixelMeter';
import { PageHeaderSlotsContext } from './components/pageHeaderSlotsContext';
import { CompletionConfetti } from './components/CompletionConfetti';
import { HyperfocusOverlay } from './components/HyperfocusOverlay';
import { CommandPalette } from './components/CommandPalette';
import { ConfirmDialog } from './components/ConfirmDialog';
import { StatusBarPreviewPill } from './components/StatusBarPreviewPill';
import { TaskDialog } from './components/TaskDialog';
import { OverdueTriageDialog } from './components/OverdueTriageDialog';
import { PhaseSlipDialog } from './components/PhaseSlipDialog';
import { ProjectTimeline } from './components/ProjectTimeline';
import { DeliveryCheckDialog } from './components/DeliveryCheckDialog';
import { PopoverApp } from './components/PopoverApp';
import { useAutoBackup } from './hooks/useAutoBackup';
import { useReminderSync } from './hooks/useReminderSync';
import { useUpdateCheck } from './hooks/useUpdateCheck';
import { UpdateBanner } from './components/UpdateBanner';
import { GuideDialog } from './components/GuideDialog';
import { useGuideStore } from './hooks/useGuide';
import { useToday } from './hooks/useToday';
import { useLocalPref } from './hooks/useLocalPref';
import { ResizeHandle } from './components/ResizeHandle';
import { GradeButton } from './components/Grade';
import { clampWidth, isWidthIn, resolveSidebarDrag, type SidebarSize } from './utils/resizable';

// 页面按需加载：状态栏弹窗窗口只需要 PopoverApp，不再下载整套工作台（看板拖拽、Markdown 等）
import { t, initLocale } from './i18n';
import { loadDicts } from './i18n/dicts';
const VIEW_LOADERS = {
  today: () => import('./views/TodayView').then((m) => ({ default: m.TodayView })),
  telemetry: () => import('./views/TelemetryView').then((m) => ({ default: m.TelemetryView })),
  projects: () => import('./views/ProjectsView').then((m) => ({ default: m.ProjectsView })),
  tasks: () => import('./views/tasks/AllTasksView').then((m) => ({ default: m.AllTasksView })),
  calendar: () => import('./views/CalendarView').then((m) => ({ default: m.CalendarView })),
  notes: () => import('./views/NotesView').then((m) => ({ default: m.NotesView })),
  due: () => import('./views/DueView').then((m) => ({ default: m.DueView })),
  settings: () => import('./views/SettingsView').then((m) => ({ default: m.SettingsView })),
} satisfies Record<NavView, () => Promise<{ default: React.ComponentType }>>;
const TodayView = lazy(VIEW_LOADERS.today);
const TelemetryView = lazy(VIEW_LOADERS.telemetry);
const ProjectsView = lazy(VIEW_LOADERS.projects);
const AllTasksView = lazy(VIEW_LOADERS.tasks);
const CalendarView = lazy(VIEW_LOADERS.calendar);
const NotesView = lazy(VIEW_LOADERS.notes);
const DueView = lazy(VIEW_LOADERS.due);
const SettingsView = lazy(VIEW_LOADERS.settings);
// 主窗口启动时，首页代码与本地数据并行加载，而不是等数据读完再去下载页面
if (currentWindowLabel() === 'main') void VIEW_LOADERS.today();

/**
 * 主窗口默认隐藏（tauri.conf visible:false），等数据与首屏页面都就绪、
 * 至少画出一帧后再显示，避免「加载文字 → 空白 → 页面弹入」的启动卡顿。
 */
// 标记挂在 window 上：开发热更新重新执行本模块时不会再次弹出已藏到托盘的窗口
const revealState = (typeof window !== 'undefined' ? window : {}) as { __sgMainRevealed?: boolean };
const isMainRevealed = () => !!revealState.__sgMainRevealed;
function revealMainWindow() {
  if (isMainRevealed() || currentWindowLabel() !== 'main') return;
  revealState.__sgMainRevealed = true;
  void desktopBridge.showMainWindow();
}
if (typeof window !== 'undefined') window.setTimeout(revealMainWindow, 4000); // 兜底：任何异常都不让窗口一直隐藏

const Onboarding = lazy(() => import('./components/Onboarding').then((m) => ({ default: m.Onboarding })));

/** 左侧主导航：可拖宽（双击复原），往左拖到底或 ⌃⌘S 收起成只有图标的窄条（宽度要让出红绿灯） */
const NAV_SIDEBAR: SidebarSize = { rail: 72, min: 184, max: 320 };
const NAV_SIDEBAR_DEFAULT = 224;
const isNavWidth = isWidthIn(NAV_SIDEBAR);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const NAV_EASE = '220ms cubic-bezier(0.22, 1, 0.36, 1)';

function resolveTheme(mode: 'system' | 'light' | 'dark'): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

/** 「← 回到」之后：新页面挂上再滚回原来的位置；图表等后挂上的内容会撑高页面，所以多试几帧 */
function ScrollRestore() {
  useLayoutEffect(() => {
    const { pendingScroll, consumeScroll } = useSandglassStore.getState();
    if (pendingScroll === null) return;
    consumeScroll();
    const main = document.querySelector('main');
    let frames = 0;
    let raf = 0;
    const apply = () => {
      if (!main) return;
      main.scrollTop = pendingScroll;
      if (Math.abs(main.scrollTop - pendingScroll) > 2 && frames++ < 30) raf = requestAnimationFrame(apply);
    };
    apply();
    return () => cancelAnimationFrame(raf);
  }, []);
  return null;
}

function AppShell() {
  const taskDetailsRef = useRef<(id: string) => void>(null);
  const openTaskDetails = useCallback((id: string) => taskDetailsRef.current?.(id), []);
  const {
    phase,
    error,
    projects,
    tasks,
    focusSessions,
    dueItems,
    settings,
    view,
    timer,
    toast,
    celebrateTick,
    hydrate,
    initTimer,
    flushPersist,
    saveError,
    setView,
    setHyperfocusOpen,
    setCmdkOpen,
    updateSettings,
    notes,
    backStack,
    goBack,
  } = useSandglassStore();
  const backEntry = backStack[backStack.length - 1] ?? null;

  const [popoverPreviewOpen, setPopoverPreviewOpen] = useState(false);
  // 页头插槽：各页把位置和状态、本页主操作渲染进顶栏
  const [titleSlot, setTitleSlot] = useState<HTMLElement | null>(null);
  const [statusSlot, setStatusSlot] = useState<HTMLElement | null>(null);
  const [actionSlot, setActionSlot] = useState<HTMLElement | null>(null);
  const headerSlots = useMemo(
    () => ({ title: titleSlot, status: statusSlot, action: actionSlot }),
    [actionSlot, statusSlot, titleSlot],
  );
  const [navWidth, setNavWidth] = useLocalPref('sandglass.nav.width', NAV_SIDEBAR_DEFAULT, isNavWidth);
  const [navCollapsed, setNavCollapsed] = useLocalPref('sandglass.nav.collapsed', false, isBool);
  // 拖动途中的预览；松手才写偏好
  const [navPreview, setNavPreview] = useState<ReturnType<typeof resolveSidebarDrag> | null>(null);
  // 只有点按钮 / 快捷键收起展开时才做宽度过渡；拖动跟手，进出首页意境态保持瞬间
  const [navAnimating, setNavAnimating] = useState(false);
  const toggleNav = useCallback(
    (next: boolean) => {
      setNavAnimating(true);
      setNavCollapsed(next);
      window.setTimeout(() => setNavAnimating(false), 260);
    },
    [setNavCollapsed],
  );

  const isPopoverWindow = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('window') === 'popover';
  }, []);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // ⌃⌘S 收起 / 展开侧栏（macOS 访达、邮件的习惯键位）
  useEffect(() => {
    if (isPopoverWindow) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isImeKey(e) || !e.ctrlKey || e.altKey || e.shiftKey) return;
      if (isWindows) {
        if (e.metaKey || e.code !== 'KeyB' || (e.target instanceof HTMLElement &&
          (e.target.isContentEditable || e.target.matches('input, textarea')))) return;
      } else if (!e.metaKey || e.code !== 'KeyS') return;
      e.preventDefault();
      toggleNav(!navCollapsed);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isPopoverWindow, navCollapsed, toggleNav]);

  // 计时器唯一事实源在 Rust（浏览器预览为内存模拟），这里只订阅变更
  useEffect(() => {
    let dispose = () => {};
    let cancelled = false;
    void initTimer().then((fn) => {
      if (cancelled) fn();
      else dispose = fn;
    });
    return () => {
      cancelled = true;
      dispose();
    };
  }, [initTimer]);

  // 窗口隐藏 / 关闭前把防抖中的修改立即落盘
  useEffect(() => {
    const flush = () => void flushPersist();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('blur', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('blur', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flushPersist]);

  // 白噪音只由主窗口播放：计时进行中且未静音时响起，其余情况停止
  useEffect(() => {
    if (isPopoverWindow) return;
    if (timer.running && settings.soundMode !== 'off') soundEngine.setMode(settings.soundMode);
    else soundEngine.stop();
  }, [isPopoverWindow, settings.soundMode, timer.running]);

  useEffect(() => {
    if (!isPopoverWindow) soundEngine.setVolume(settings.soundVolume);
  }, [isPopoverWindow, settings.soundVolume]);

  useEffect(() => {
    if (isPopoverWindow) return;
    const unlock = () => soundEngine.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, [isPopoverWindow]);

  // 主窗口就绪并开始监听后，再恢复本机的 Agent 授权。
  useEffect(() => {
    if (isPopoverWindow || phase !== 'ready') return;
    // 监听是异步挂上的：卸载早于挂上时（开发模式会先挂载再卸载一次）要立刻撤掉，否则一条请求会被处理两遍
    let off: (() => void) | null = null;
    let cancelled = false;
    void attachAgentBridge().then((fn) => {
      if (cancelled) {
        fn();
        return;
      }
      off = fn;
      useSandglassStore.setState({ agentBridgeReady: true });
      const { settings, configureAgentAccess } = useSandglassStore.getState();
      void configureAgentAccess(settings.agentApiEnabled, true);
    }).catch((err) => {
      if (cancelled) return;
      const store = useSandglassStore.getState();
      useSandglassStore.setState({ agentAccessBusy: false, agentBridgeReady: false, agentAccess: {
        enabled: store.agentAccess?.enabled ?? store.settings.agentApiEnabled,
        info: null,
        error: t('主窗口未能监听 Agent 请求，请重新打开流沙'),
      } });
      useSandglassStore.getState().showToast(t('无法监听本地 Agent 请求：{0}', [err]));
    });
    return () => {
      cancelled = true;
      off?.();
    };
  }, [isPopoverWindow, phase]);

  // 启动后把「关闭到托盘」设置同步给 Rust（Rust 启动时默认为 true）
  const closeToTray = settings.closeToTray;
  useEffect(() => {
    if (phase !== 'ready' || isPopoverWindow) return;
    void desktopBridge.setCloseToTray(closeToTray).catch(() => {});
  }, [closeToTray, isPopoverWindow, phase]);

  // Listen for Tauri tray menu navigation & cross-window state sync
  useEffect(() => {
    let unlistenNav = () => {};
    let unlistenSync = () => {};
    void desktopBridge.listenNavigate((route) => {
      if (route === 'hyperfocus') setHyperfocusOpen(true);
      else if (route === 'telemetry') {
        // 菜单栏「查看今日沙层」：回到今天，不停在之前翻到的日子
        useSandglassStore.getState().setReviewTab('day');
        useSandglassStore.getState().openReview('day', todayIso());
        setView('telemetry');
      } else if (route === 'today' || route === 'due') setView(route);
    }).then((fn) => {
      unlistenNav = fn;
    });
    // 主窗口补写菜单栏排队的操作，菜单栏重新读取主窗口保存的数据（F9）
    void desktopBridge.listenStateSync(onWindowSync).then((fn) => {
      unlistenSync = fn;
    });
    return () => {
      unlistenNav();
      unlistenSync();
    };
  }, [setHyperfocusOpen, setView]);

  // Apply theme & motif attributes to <html>
  useLayoutEffect(() => {
    const apply = () => {
      document.documentElement.dataset.theme = resolveTheme(settings.themeMode);
      document.documentElement.dataset.motif = settings.motif;
    };
    apply();
    if (settings.themeMode === 'system' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
  }, [settings.motif, settings.themeMode]);

  useEffect(() => {
    if (isPopoverWindow) document.body.classList.add('popover-mode');
    return () => document.body.classList.remove('popover-mode');
  }, [isPopoverWindow]);

  const motif = MOTIFS[settings.motif];

  // 托盘菜单文字跟随主题（弹窗窗口不负责）
  useEffect(() => {
    if (isPopoverWindow || phase !== 'ready') return;
    void desktopBridge.setTrayLabels({ ...MOTIFS[settings.motif].tray, motif: settings.motif });
  }, [isPopoverWindow, phase, settings.motif]);
  const themeMotion = THEME_MOTION[settings.motif];
  const immersive = view === 'today' && settings.homeMode === 'calm';
  // 跨过午夜：「今天」相关的统计、状态栏文字和页面都要换到新的一天
  const today = useToday();
  // 交付到期与每日复盘的系统通知（排程交给 Rust，主窗口负责）
  useReminderSync(!isPopoverWindow && phase === 'ready', today);
  // 每日自动备份（保留 7 天）
  useAutoBackup(!isPopoverWindow && phase === 'ready', today);
  useUpdateCheck(!isPopoverWindow && phase === 'ready' && settings.onboarded);
  const todayStats = useTodayStats();
  // 悬浮小条显示的今天专注时长和主题由主窗口广播
  useOrbBroadcast(!isPopoverWindow && phase === 'ready', {
    focusMinutes: todayStats.focusMinutes,
    motif: settings.motif,
    themeMode: settings.themeMode,
    unit: settings.orbUnit,
    locale: settings.locale,
  });
  const weekly = useMemo(
    () => computeWeeklyTelemetry(tasks, focusSessions, projects),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- today 变化时需要重新计算
    [focusSessions, projects, tasks, today],
  );
  // 计时中「今日专注」每分钟涨一次，状态栏跟着刷新
  useEffect(() => {
    if (phase === 'ready') useSandglassStore.getState().syncTrayAndBadge();
  }, [phase, today, todayStats.focusMinutes]);
  useEffect(() => {
    if (!isPopoverWindow && phase === 'ready') useSandglassStore.getState().rollDueItems();
  }, [dueItems, isPopoverWindow, phase, today]);

  // 打开过的日子都记日结：只看不改的一天（包括休息日）也要进周报，保存时会补上今天那条
  useEffect(() => {
    if (isPopoverWindow || phase !== 'ready') return;
    const s = useSandglassStore.getState();
    if (!s.dayGrades.some((g) => g.date === today)) void s.persist();
  }, [isPopoverWindow, phase, today]);

  useEffect(() => {
    if (phase === 'loading' || isMainRevealed()) return;
    let cancelled = false;
    const loader = phase === 'ready' ? VIEW_LOADERS[useSandglassStore.getState().view] : null;
    void (loader ? loader() : Promise.resolve()).finally(() => {
      if (cancelled) return;
      requestAnimationFrame(() => requestAnimationFrame(revealMainWindow));
    });
    return () => {
      cancelled = true;
    };
  }, [phase]);

  if (phase === 'loading') {
    return (
      <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--ink-muted)' }}>
        {t('正在加载工作台…')}
      </div>
    );
  }

  if (phase === 'error') {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="text-base font-bold">{t('数据加载异常')}</h1>
        <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>{error}</p>
        <button
          onClick={() => void hydrate()}
          className="rounded-[var(--radius-md)] px-4 py-2 text-xs font-semibold text-[var(--on-accent)]"
          style={{ background: 'var(--accent)' }}
        >
          {t('重新加载')}
        </button>
      </div>
    );
  }

  const reducedMotionSetting =
    settings.motion === 'reduce' ? 'always' : settings.motion === 'full' ? 'never' : 'user';

  // 主窗口与 Popover 共用的操作反馈
  const toastNode = (
    <>
      {/* Toast Feedback */}
        <AnimatePresence>
          {(saveError || toast) && (
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              className="fixed bottom-6 left-1/2 z-[70] -translate-x-1/2 rounded-[var(--radius-md)] px-4 py-2 text-xs font-semibold"
              style={{ background: 'var(--bg-chamber)', color: 'var(--ink-on-dark)', boxShadow: 'var(--shadow-float)' }}
            >
              {saveError ? <div role="alert" className="flex items-center gap-3">
                <span title={saveError}>{t('修改尚未保存到本机，请暂时不要退出')}</span>
                <button type="button" className="shrink-0 underline" onClick={() => void flushPersist()}>{t('重试保存')}</button>
              </div> : toast}
            </motion.div>
          )}
        </AnimatePresence>
    </>
  );

  if (isPopoverWindow) {
    return (
      <MotionConfig reducedMotion={reducedMotionSetting}>
        <div className="h-full w-full p-1">
          <PopoverApp key={today} />
        </div>
        <CompletionConfetti tick={celebrateTick} motif={settings.motif} motion={settings.motion} />
        <ConfirmDialog />
        {toastNode}
      </MotionConfig>
    );
  }

  const navBadge: Partial<Record<NavView, number>> = {
    today: todayTodoCount(tasks, projects, today),
    projects: projects.filter((p) => p.status !== 'done').length,
  };
  // 顺序和显示与否来自设置里的「侧栏」一节；隐藏的页面仍可从 ⌘K 进入
  const navItems = visibleNav(settings.nav).map((key) => ({
    key,
    label: NAV_LABEL[key],
    icon: <NavIcon view={key} motif={settings.motif} />,
    badge: navBadge[key],
  }));

  // 页头左边：标题 + 位置和状态。不写功能介绍；需要页面里状态的（项目、时间轴、复盘）由各页经 PageStatus 填
  const pageMeta: Record<NavView, [string, string]> = {
    today: [t('今天'), formatFriendlyDate(today)],
    projects: [t('项目工作台'), ''],
    tasks: [t('任务'), ''],
    calendar: [t('甘特时间轴'), ''],
    telemetry: [t('复盘'), ''],
    notes: [t('笔记'), t('{0} 篇', [notes.length])],
    due: [t('到期事项'), ''],
    settings: [t('设置'), ''],
  };

  const navRail = navPreview ? navPreview.collapsed : navCollapsed;
  const navW = navRail ? NAV_SIDEBAR.rail : navPreview && !navPreview.collapsed ? navPreview.width : navWidth;
  const navTransition = navAnimating && settings.motion !== 'reduce' ? NAV_EASE : undefined;
  const goalPct = Math.min(100, Math.round((todayStats.focusMinutes / Math.max(60, settings.dailyGoalHours * 60)) * 100));
  const focusSegments = todayStats.strata.map((seg) => ({ percent: (goalPct * seg.percent) / 100, color: seg.color }));
  const focusLabel = `${formatHoursShort(todayStats.focusMinutes)} / ${settings.dailyGoalHours}h`;

  return (
    <MotionConfig reducedMotion={reducedMotionSetting}>
      <div className="bg-dot-grid relative h-screen min-h-0 w-full overflow-hidden">
        {/* ==================== LEFT SIDEBAR ====================
         * 首页意境态时侧栏滑出、主列瞬间占满：共享元素按最终布局计算形变，侧栏只做视觉位移 */}
        <motion.aside
          initial={false}
          animate={immersive ? { x: -(navW + 8), opacity: 0 } : { x: 0, opacity: 1 }}
          transition={themeMotion.layout}
          aria-hidden={immersive}
          inert={immersive}
          className="absolute inset-y-0 left-0 z-10 flex h-screen min-h-0 flex-col overflow-hidden px-3 pb-3.5 pt-3 select-none"
          style={{
            width: navW,
            transition: navTransition && `width ${navTransition}`,
            background: 'var(--bg-sidebar)',
            borderRight: '1px solid var(--hairline-strong)',
          }}
        >
          {navRail ? (
            <>
              {!isWindows && <div data-tauri-drag-region className="mb-3 h-8 shrink-0" />}
              <button
                onClick={() => setCmdkOpen(true)}
                title={t('搜索或命令（{0}）', [keys.search])}
                aria-label={t('搜索或命令')}
                className="px-btn mb-4 flex h-8.5 w-12 shrink-0 items-center justify-center rounded-[var(--radius-md)]"
                style={{ background: 'var(--bg-surface)', color: 'var(--ink-muted)' }}
              >
                <Search size={15} />
              </button>
              <nav className="flex flex-col gap-0.5" aria-label={t('主导航')}>
                {navItems.map((item) => {
                  const active = view === item.key;
                  return (
                    <button
                      key={item.key}
                      data-nav={item.key}
                      onClick={() => setView(item.key)}
                      title={item.label}
                      aria-label={item.label}
                      aria-current={active ? 'page' : undefined}
                      className="relative flex h-9 w-12 items-center justify-center rounded-[var(--radius-md)] transition-colors"
                      style={{ color: active ? 'var(--accent)' : 'var(--ink-secondary)' }}
                    >
                      {active && (
                        <motion.span
                          layoutId="sidebar-active-pill"
                          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                          className="absolute inset-0 rounded-[var(--radius-md)]"
                          style={{
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--hairline-strong)',
                            boxShadow: 'var(--shadow-card)',
                          }}
                        />
                      )}
                      <span className="relative z-10">{item.icon}</span>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span
                          className="font-mono-num absolute -right-0.5 -top-0.5 z-10 min-w-[16px] rounded-[var(--radius-sm)] px-1 text-center text-[10px] font-semibold leading-[15px]"
                          style={{
                            background: active ? 'var(--accent-soft)' : 'var(--badge-bg)',
                            color: active ? 'var(--accent-ink)' : 'var(--ink-muted)',
                          }}
                        >
                          {item.badge > 99 ? '99+' : item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
              <button
                type="button"
                onClick={() => useGuideStore.getState().open()}
                title={t('使用指南')}
                aria-label={t('使用指南')}
                className="mt-auto mb-2 flex h-8 w-12 shrink-0 items-center justify-center rounded-[var(--radius-md)] transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--ink-muted)' }}
              >
                <CircleHelp size={15} />
              </button>
              <div
                title={t('今日专注 {0}', [focusLabel])}
                className="w-12 rounded-[var(--radius-md)] px-1.5 py-2"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--hairline-strong)', boxShadow: 'var(--shadow-card)' }}
              >
                <div className="font-mono-num mb-1.5 text-center text-[11px] font-semibold">{formatHoursShort(todayStats.focusMinutes)}</div>
                <PixelMeter blocks={5} height={5} segments={focusSegments} />
              </div>
            </>
          ) : (
            <>
              {/* macOS traffic light drag spacer + Studio Brand Lockup */}
              <div
                data-tauri-drag-region
                className={`mb-3 flex h-8 items-center pr-1 ${isWindows ? 'justify-start' : 'justify-end'}`}
              >
                <button
                  type="button"
                  data-orb-anchor
                  onClick={() => void collapseToOrb()}
                  title={t('收起成小条')}
                  aria-label={t('收起成小条')}
                  className="-mr-1.5 flex min-w-0 items-center gap-2 rounded-[var(--radius-md)] px-1.5 py-1 transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <MotifIcon motif={settings.motif} size={16} className="text-[var(--accent)]" />
                  <span className="truncate text-[13.5px] font-bold tracking-tight">
                    {navW >= NAV_SIDEBAR_DEFAULT ? `${motif.name} · ${motif.english}` : motif.name}
                  </span>
                </button>
              </div>

              {/* ⌘K Search Trigger */}
              <button
                onClick={() => setCmdkOpen(true)}
                className="px-btn mb-4 flex h-8.5 w-full items-center gap-2 rounded-[var(--radius-md)] px-2.5 text-xs font-medium"
                style={{
                  background: 'var(--bg-surface)',
                  color: 'var(--ink-muted)',
                }}
              >
                <Search size={14} />
                <span>{t('搜索或命令')}</span>
                <span
                  className="font-mono-num ml-auto rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[11px]"
                  style={{ background: 'var(--bg-window)' }}
                >
                  {keys.search}
                </span>
              </button>

              {/* Morph-Animated Nav List */}
              <nav className="flex flex-col gap-0.5" aria-label={t('主导航')}>
                {navItems.map((item) => {
                  const active = view === item.key;
                  return (
                    <button
                      key={item.key}
                      data-nav={item.key}
                      onClick={() => setView(item.key)}
                      className="relative flex h-9 items-center gap-2.5 rounded-[var(--radius-md)] px-2.5 text-left text-[13.5px] font-medium transition-colors"
                      style={{
                        color: active ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                        fontWeight: active ? 600 : 500,
                      }}
                    >
                      {active && (
                        <motion.span
                          layoutId="sidebar-active-pill"
                          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                          className="absolute inset-0 rounded-[var(--radius-md)]"
                          style={{
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--hairline-strong)',
                            boxShadow: 'var(--shadow-card)',
                          }}
                        />
                      )}
                      <span className="relative z-10" style={{ color: active ? 'var(--accent)' : 'currentColor' }}>
                        {item.icon}
                      </span>
                      <span className="relative z-10 flex-1 truncate">{item.label}</span>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span
                          className="font-mono-num relative z-10 rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[11px] font-semibold"
                          style={{
                            background: active ? 'var(--accent-soft)' : 'var(--badge-bg)',
                            color: active ? 'var(--accent-ink)' : 'var(--ink-muted)',
                          }}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <button
                type="button"
                onClick={() => useGuideStore.getState().open()}
                className="mt-auto mb-2 flex h-8 items-center gap-2 rounded-[var(--radius-md)] px-2.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--ink-muted)' }}
              >
                <CircleHelp size={15} />
                {t('使用指南')}
              </button>

              {/* Sidebar Bottom: Daily Focus Progress (Segmented Pixel Blocks) */}
              <div
                className="rounded-[var(--radius-lg)] p-3"
                style={{
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--hairline-strong)',
                  boxShadow: 'var(--shadow-card)',
                }}
              >
                <div className="mb-2 flex items-center justify-between text-xs" style={{ color: 'var(--ink-muted)' }}>
                  <span>{t('今日专注')}</span>
                  <strong className="font-mono-num font-semibold" style={{ color: 'var(--ink-primary)' }}>
                    {focusLabel}
                  </strong>
                </div>
                <div className="mb-2">
                  <PixelMeter blocks={16} height={7} segments={focusSegments} />
                </div>
                <div className="font-mono-num flex items-center justify-between text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  <span>STREAK {weekly.streakDays}D</span>
                  <GradeButton g={todayStats.grade} label="GRADE" size="sm" className="-my-0.5 -mr-1 py-0.5 pl-1 pr-0.5" />
                </div>
              </div>
            </>
          )}
        </motion.aside>
        {!immersive && (
          <div className="absolute inset-y-0 z-20 w-0" style={{ left: navW, transition: navTransition && `left ${navTransition}` }}>
            <ResizeHandle
              label={t('调整侧栏宽度')}
              value={navW}
              min={NAV_SIDEBAR.min}
              max={NAV_SIDEBAR.max}
              title={navRail ? t('往右拖动展开侧栏（{0}）', [keys.sidebar]) : t('拖动调整宽度，往左拖到底收起（{0}）；双击恢复默认', [keys.sidebar])}
              onDrag={(raw) => setNavPreview(resolveSidebarDrag(raw, NAV_SIDEBAR))}
              onDragEnd={(raw) => {
                setNavPreview(null);
                const next = resolveSidebarDrag(raw, NAV_SIDEBAR);
                if (next.collapsed !== navCollapsed) setNavCollapsed(next.collapsed);
                if (!next.collapsed && next.width !== navWidth) setNavWidth(next.width);
              }}
              onReset={() => (navCollapsed ? toggleNav(false) : setNavWidth(NAV_SIDEBAR_DEFAULT))}
              onStep={(d) => {
                if (navCollapsed) {
                  if (d > 0) toggleNav(false);
                  return;
                }
                setNavWidth(clampWidth(navWidth + d, NAV_SIDEBAR));
              }}
            />
          </div>
        )}

        {/* ==================== MAIN WORKSPACE COLUMN ==================== */}
        <div
          className="flex h-screen min-h-0 min-w-0 flex-col overflow-hidden"
          style={{ marginLeft: immersive ? 0 : navW, transition: navTransition && `margin-left ${navTransition}` }}
        >
          {!immersive && (
          <header
            data-tauri-drag-region
            className="flex h-14 shrink-0 items-center justify-between gap-4 px-6"
          >
            <div className={`flex min-w-0 items-baseline gap-3 ${view === 'projects' ? 'flex-1' : ''}`}>
              <button
                type="button"
                onClick={() => toggleNav(!navCollapsed)}
                title={navCollapsed ? t('展开侧栏（{0}）', [keys.sidebar]) : t('收起侧栏（{0}）', [keys.sidebar])}
                aria-label={navCollapsed ? t('展开侧栏') : t('收起侧栏')}
                className="-ml-2 flex h-7 w-7 shrink-0 items-center justify-center self-center rounded-[var(--radius-md)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                style={{ color: 'var(--ink-muted)' }}
              >
                {navCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
              </button>
              {/* 从别的页跳过来的：点了回到原页，视角、筛选和滚动位置都还原 */}
              {backEntry && (
                <button
                  type="button"
                  onClick={goBack}
                  title={t('回到{0}', [backEntry.label])}
                  className="flex h-7 shrink-0 items-center gap-1 self-center rounded-[var(--radius-md)] px-2 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                  style={{ color: 'var(--ink-secondary)', border: '1px solid var(--hairline-strong)' }}
                >
                  <ArrowLeft size={13} className="shrink-0" />
                  {t('回到')}
                  <span className={view === 'projects' ? 'hidden max-w-28 truncate xl:inline' : 'hidden max-w-[10rem] truncate lg:inline'}>{backEntry.label}</span>
                </button>
              )}
              {/* 页面自己给了标题（PageTitle）就不显示默认的页面名 */}
              <div ref={setTitleSlot} className={`peer flex min-w-0 items-baseline empty:hidden ${view === 'projects' ? '@container flex-1 gap-1.5 xl:gap-3' : 'gap-3'}`} />
              <h1 className="shrink-0 text-lg font-bold tracking-tight peer-[:not(:empty)]:hidden">{pageMeta[view][0]}</h1>
              {pageMeta[view][1] && (
                <span className="font-mono-num hidden truncate text-xs sm:inline" style={{ color: 'var(--ink-muted)' }}>
                  {pageMeta[view][1]}
                </span>
              )}
              <span ref={setStatusSlot} className="hidden min-w-0 overflow-hidden whitespace-nowrap text-xs sm:flex" style={{ color: 'var(--ink-muted)' }} />
            </div>

            <div className={`flex shrink-0 items-center gap-2 ${view === 'projects' ? 'max-w-[48%] xl:max-w-[50%] [&>:first-child]:min-w-0 [&>:not(:first-child)]:shrink-0' : ''}`}>
              {/* Live Elastic Status Bar Pill（独立组件，计时刷新不牵动整棵树） */}
              <StatusBarPreviewPill
                active={popoverPreviewOpen}
                onClick={() => setPopoverPreviewOpen((v) => !v)}
                fallback={motif.name}
              />

              <button
                onClick={() =>
                  void updateSettings({
                    themeMode: resolveTheme(settings.themeMode) === 'dark' ? 'light' : 'dark',
                  })
                }
                className="px-btn flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)]"
                style={{ background: 'var(--bg-surface)' }}
                aria-label={t('切换明暗主题')}
              >
                {resolveTheme(settings.themeMode) === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
              </button>

              {/* 窄窗口只留图标，给左边的位置和状态让地方 */}
              <button
                onClick={() => setHyperfocusOpen(true)}
                title={t('全屏专注')}
                aria-label={t('全屏专注')}
                className="px-btn flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] px-2.5 text-xs font-medium lg:px-3"
                style={{ background: 'var(--bg-surface)' }}
              >
                <Maximize2 size={13} />
                <span className={view === 'projects' ? 'hidden xl:inline' : 'hidden lg:inline'}>{t('全屏专注')}</span>
              </button>

              {/* 本页唯一的主操作（PageAction），没有就连分隔线一起不显示 */}
              <div
                ref={setActionSlot}
                className="ml-1 flex items-center gap-2 border-l pl-3 empty:hidden"
                style={{ borderColor: 'var(--hairline-strong)' }}
              />
            </div>
          </header>
          )}

          {/* Active View Canvas */}
          <PageHeaderSlotsContext.Provider value={headerSlots}>
          <main className={immersive ? 'min-h-0 flex-1 overflow-hidden' : 'min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-1'}>
            {/* 后台 WebKit 会暂停动画，换页不等待旧视图退出。 */}
            <motion.div
              key={`${view}-${today}`}
              initial={settings.motion === 'reduce' ? false : { opacity: 0.85, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className={immersive || view === 'tasks' || view === 'projects' ? 'h-full' : undefined}
            >
              <Suspense fallback={null}>
                {view === 'today' && <TodayView />}
                {view === 'telemetry' && <TelemetryView />}
                {view === 'projects' && <ProjectsView />}
                {view === 'tasks' && <AllTasksView />}
                {view === 'calendar' && <CalendarView />}
                {view === 'notes' && <NotesView />}
                {view === 'due' && <DueView />}
                {view === 'settings' && <SettingsView />}
                <ScrollRestore />
              </Suspense>
            </motion.div>
          </main>
          </PageHeaderSlotsContext.Provider>
        </div>
      </div>

      {/* In-Window Popover Preview */}
      <AnimatePresence>
        {popoverPreviewOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setPopoverPreviewOpen(false)}
              className="fixed inset-0 z-40 backdrop-blur-[1px]"
              style={{ background: 'color-mix(in srgb, var(--bg-chamber) 20%, transparent)' }}
            />
            <div className="fixed right-6 top-14 z-50 h-[490px] w-[376px]">
              <PopoverApp onClosePreview={() => setPopoverPreviewOpen(false)} />
            </div>
          </>
        )}
      </AnimatePresence>

      {/* Centered Task Create / Edit Dialog */}
      <ProjectTimeline />
      <TaskDialog detailsRef={taskDetailsRef} />
      <OverdueTriageDialog />
      <PhaseSlipDialog />
      <DeliveryCheckDialog />

      {/* Full-Screen Focus Overlay */}
      <HyperfocusOverlay />

      {/* 首次启动引导 */}
      <AnimatePresence>
        {!settings.onboarded && (
          <Suspense fallback={null}>
            <Onboarding />
          </Suspense>
        )}
      </AnimatePresence>

      <ConfirmDialog />

      {/* ⌘K Command Palette */}
      <CommandPalette onTaskDetails={openTaskDetails} />

      {/* 点击完成一件事：从点击处喷出主题化小彩带（首页主视觉另有自己的反馈） */}
      <CompletionConfetti tick={celebrateTick} motif={settings.motif} motion={settings.motion} />

      <GuideDialog />
      <UpdateBanner />
      {toastNode}
    </MotionConfig>
  );
}

/**
 * 语言切换：把 settings.locale 同步到翻译引擎，并用 key 强制整棵树重挂，
 * 让所有在首帧求值的文案一起更新（比逐组件订阅更省事，也不会漏掉 memo 的子组件）。
 */
export default function App() {
  const locale = useSandglassStore((s) => s.settings.locale);
  // 渲染期同步，不使用 effect：子树重挂后的第一帧就必须是目标语言
  loadDicts();
  initLocale(locale);
  return <AppShell key={locale} />;
}
