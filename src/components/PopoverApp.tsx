import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Pause, Play, Volume2, VolumeX, ArrowUpRight, CalendarClock, FolderOpen, ListTodo } from 'lucide-react';
import { listen } from '@tauri-apps/api/event';
import { AssignToProject } from './AssignToProject';
import { QuickWinMinutes } from './QuickWinMinutes';
import { personalTodos } from '../domain/projectStatus';
import { useSandglassStore } from '../store/useSandglassStore';
import { desktopBridge } from '../platform/desktop';
import { formatHoursShort, formatTimerMMSS, todayIso } from '../utils/date';
import { HeroScene } from './hero/HeroScene';
import { useAppearance } from '../hooks/useAppearance';
import { useHeroData } from '../hooks/useHeroData';
import { useTimerClock } from '../hooks/useTimerClock';
import { WaitingChip } from './WaitingChip';
import { useTodayStats } from '../hooks/useTodayStats';
import { focusTarget } from '../store/focusActions';
import { liveTasks, needsFollowUp } from '../domain/projectStatus';
import { EmptyState } from './EmptyState';
import { dueDaysLeft, dueRelative, inRemindWindow } from '../domain/dueItems';
import { DUE_ICON } from '../views/due/dueIcons';

/** 菜单栏「到期」页签最多列几项 */
import { t as _t } from '../i18n';
const DUE_LIMIT = 6;

/**
 * Lightweight macOS Menu Bar Popover Panel in micro-pixel dot-matrix craft.
 */
export function PopoverApp({ onClosePreview }: { onClosePreview?: () => void }) {
  const {
    tasks,
    projects,
    dueItems,
    settings,
    sandBurstTick,
    toggleTaskDone,
    toggleFocusRunning,
    setFocusTarget,
    applyPersonalTodoAction,
    logQuickWin,
    toggleSound,
    setView,
  } = useSandglassStore();

  const [capture, setCapture] = useState('');
  const [captureKind, setCaptureKind] = useState<'todo' | 'win'>('todo');
  const [winMinutes, setWinMinutes] = useState('');
  const [tab, setTab] = useState<'next' | 'todo' | 'due'>('next');
  const captureInput = useRef<HTMLInputElement>(null);
  const dirty = !!(capture.trim() || (captureKind === 'win' && winMinutes.trim()));
  useLayoutEffect(() => { desktopBridge.reportPopoverDraft(dirty); }, [dirty]);
  const todos = useMemo(() => personalTodos(tasks, todayIso()), [tasks]);
  // 到期事项只看不改：点一行打开主窗口的到期事项页（F8）
  const dueList = useMemo(() => dueItems.filter((i) => !i.endedAt).sort((a, b) => a.dueDate.localeCompare(b.dueDate)), [dueItems]);
  const dueNow = dueList.filter((i) => inRemindWindow(i, todayIso())).length;

  // 右键菜单栏图标「记一条临时待办」：打开面板后直接聚焦输入框
  useEffect(() => {
    if (!desktopBridge.isDesktop()) return;
    let off: (() => void) | undefined;
    let closed = false;
    void listen('sandglass:popover-capture', () => {
      setCaptureKind('todo');
      setTab('todo');
      window.setTimeout(() => captureInput.current?.focus(), 30);
    }).then((fn) => {
      if (closed) fn();
      else off = fn;
    }).catch(() => {});
    return () => {
      closed = true;
      off?.();
    };
  }, []);

  const appearance = useAppearance();
  const todayStats = useTodayStats();
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const today = todayIso();
  const activeTop = useMemo(
    () =>
      liveTasks(tasks, projects)
        .filter((t) => !t.done)
        .sort((a, b) => {
          if (!!a.waitingFor !== !!b.waitingFor) return a.waitingFor ? 1 : -1;
          const aOver = a.dueDate !== null && a.dueDate < today ? 1 : 0;
          const bOver = b.dueDate !== null && b.dueDate < today ? 1 : 0;
          if (aOver !== bOver) return bOver - aOver;
          if (a.isFocus !== b.isFocus) return Number(b.isFocus) - Number(a.isFocus);
          return (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999');
        })
        .slice(0, 4),
    [projects, tasks, today],
  );

  const { timer, displaySeconds: displaySec, active: timerActive } = useTimerClock();
  const hero = useHeroData(timer);
  const focusTask = focusTarget(tasks, projects, timer);
  const projectId = (timer.taskAtStart ?? focusTask)?.projectId;
  const focusProject = projectId ? projectMap.get(projectId) ?? null : null;
  const focusLocalPath = focusProject?.localPaths.find(p => !p.deliverableOnly) ?? null;

  const submitCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = capture.trim();
    if (!trimmed) return;
    if (captureKind === 'win') {
      await logQuickWin(trimmed, null, Number(winMinutes) || null);
      setWinMinutes('');
    } else {
      await applyPersonalTodoAction({ kind: 'add', title: trimmed });
      setTab('todo');
    }
    setCapture('');
  };

  const openMain = (route: 'today' | 'telemetry' | 'due') => {
    if (desktopBridge.isDesktop()) {
      void desktopBridge.showMainWindow(route);
    } else {
      setView(route);
    }
    onClosePreview?.();
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: -6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -4, scale: 0.98 }}
      transition={{ duration: 0.15 }}
      className="flex h-full w-full flex-col rounded-[var(--radius-xl)] p-4"
      style={{
        background: 'var(--bg-popover)',
        color: 'var(--ink-primary)',
        border: '1px solid var(--hairline-strong)',
        boxShadow: 'var(--shadow-float)',
        backdropFilter: 'blur(22px)',
      }}
    >
      {/* Compact Dot-Matrix Focus Header */}
      <div
        className="bg-dot-surface mb-3.5 flex items-center justify-between gap-3 rounded-[var(--radius-lg)] px-3 py-2.5"
        style={{ border: '1px solid var(--hairline-strong)' }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <HeroScene
            motif={settings.motif}
            appearance={appearance}
            progress={hero.progressAt}
            running={timer.running}
            paused={timerActive && !timer.running}
            burstTick={sandBurstTick}
            satellites={hero.satellites}
            reducedMotion={settings.motion === 'system' ? undefined : settings.motion === 'reduce'}
            persistKey="popover"
            className="h-12 w-12 shrink-0"
          />
          <div className="min-w-0">
            <div className="truncate text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              {focusProject ? focusProject.title : timer.running ? _t('专注中') : _t('准备开始')}
            </div>
            <div className="truncate text-[13px] font-semibold" style={{ color: 'var(--ink-primary)' }}>
              {focusTask ? focusTask.title : _t('自由专注')}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="font-mono-num mr-1 text-[20px] tracking-tight" style={{ color: 'var(--ink-primary)' }}>
            {formatTimerMMSS(displaySec)}
          </span>
          <button
            onClick={() => void toggleFocusRunning()}
            className="px-btn-primary flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-[var(--on-accent)]"
            style={{ background: 'var(--accent)' }}
            aria-label={timer.running ? _t('暂停专注') : _t('开始专注')}
          >
            {timer.running ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <button
            onClick={() => void toggleSound()}
            className="px-btn flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)]"
            style={{
              background: settings.soundMode !== 'off' ? 'var(--accent-soft)' : 'var(--bg-surface)',
              color: settings.soundMode !== 'off' ? 'var(--accent-ink)' : 'var(--ink-secondary)',
            }}
            aria-label={_t('切换白噪音')}
          >
            {settings.soundMode === 'off' ? <VolumeX size={13} /> : <Volume2 size={13} />}
          </button>
        </div>
      </div>

      {/* 接下来 / 临时待办 */}
      <div className="mb-1.5 flex items-center justify-between px-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
        <div role="tablist" aria-label={_t('面板列表')} className="flex rounded-[var(--radius-md)] p-0.5" style={{ background: 'var(--badge-bg)' }}>
          {([['next', _t('接下来')], ['todo', _t('临时待办')], ['due', _t('到期')]] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className="flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-0.5 text-[11px] font-semibold transition-colors"
              style={{
                background: tab === key ? 'var(--bg-surface)' : 'transparent',
                color: tab === key ? 'var(--ink-primary)' : 'var(--ink-muted)',
                boxShadow: tab === key ? 'var(--shadow-card)' : undefined,
              }}
            >
              {label}
              {key === 'todo' && todos.pending.length > 0 && (
                <span className="font-mono-num" style={{ color: tab === key ? 'var(--accent-ink)' : undefined }}>
                  {todos.pending.length}
                </span>
              )}
              {key === 'due' && dueNow > 0 && (
                <span className="font-mono-num" style={{ color: tab === key ? 'var(--accent-ink)' : undefined }}>
                  {dueNow}
                </span>
              )}
            </button>
          ))}
        </div>
        <span className="font-mono-num">
          {todayStats.doneCount}/{todayStats.totalCount} · {formatHoursShort(todayStats.focusMinutes)}
        </span>
      </div>

      <div className="mb-3 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
        {tab === 'due' ? (
          dueList.length === 0 ? (
            <EmptyState icon={CalendarClock} center className="flex-1 justify-center py-6">
              <p>{_t('没有在管的到期事项')}</p>
              <p className="text-[11px]">{_t('会员、订阅、还款这类，在主窗口的「到期事项」里加')}</p>
            </EmptyState>
          ) : (
            dueList.slice(0, DUE_LIMIT).map((item) => {
              const Icon = DUE_ICON[item.category];
              const left = dueDaysLeft(item, todayIso());
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openMain('due')}
                  className="flex w-full items-center gap-2.5 rounded-[var(--radius-md)] px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <Icon size={13} className="shrink-0" style={{ color: 'var(--ink-muted)' }} />
                  <span className="min-w-0 flex-1 truncate text-[13px]">{item.title}</span>
                  <span className="shrink-0 text-[11.5px]" style={left < 0 ? { color: 'var(--danger)', fontWeight: 600 } : { color: 'var(--ink-muted)' }}>
                    {dueRelative(left)}{item.autoRenew ? _t(' · 自动续费') : ''}
                  </span>
                </button>
              );
            })
          )
        ) : tab === 'todo' ? (
          todos.pending.length === 0 && todos.doneToday.length === 0 ? (
            <EmptyState icon={ListTodo} center className="flex-1 justify-center py-6">
              <p>{_t('没有临时待办')}</p>
              <p className="text-[11px]">{_t('在下面「记待办」写一句就行；想好了再归入项目')}</p>
            </EmptyState>
          ) : (
            <>
              {todos.pending.map((t) => (
                <div key={t.id} className="group flex w-full items-center gap-2.5 rounded-[var(--radius-md)] px-2.5 py-1.5 transition-colors hover:bg-[var(--bg-hover)]">
                  <button
                    type="button"
                    onClick={() => void toggleTaskDone(t.id)}
                    aria-label={_t('完成「{0}」', [t.title])}
                    title={_t('标记完成')}
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border"
                    style={{ borderColor: 'var(--hairline-strong)' }}
                  >
                    <Check size={10} strokeWidth={3} className="opacity-0 group-hover:opacity-40" />
                  </button>
                  <span className="min-w-0 flex-1 truncate text-[13px]" title={t.title}>{t.title}</span>
                  <AssignToProject taskId={t.id} title={t.title} compact />
                </div>
              ))}
              {todos.doneToday.map((t) => (
                <div key={t.id} className="flex w-full items-center gap-2.5 px-2.5 py-1">
                  <button
                    type="button"
                    onClick={() => void toggleTaskDone(t.id)}
                    aria-label={_t('取消完成「{0}」', [t.title])}
                    title={_t('取消完成')}
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[var(--radius-sm)]"
                    style={{ background: 'var(--success-soft)', color: 'var(--success)' }}
                  >
                    <Check size={10} strokeWidth={3} />
                  </button>
                  <span className="min-w-0 flex-1 truncate text-[12px] line-through" style={{ color: 'var(--ink-muted)' }}>{t.title}</span>
                </div>
              ))}
            </>
          )
        ) : activeTop.length === 0 ? (
          <div className="py-6 text-center text-xs" style={{ color: 'var(--ink-muted)' }}>
            {_t('今日核心任务已全部完成')}
          </div>
        ) : (
          activeTop.map((t) => {
            const proj = t.projectId ? projectMap.get(t.projectId) : null;
            return (
              <div
                key={t.id}
                className="group flex w-full items-center gap-2.5 rounded-[var(--radius-md)] px-2.5 py-2 transition-colors hover:bg-[var(--bg-hover)]"
                style={{ background: focusTask?.id === t.id ? 'var(--accent-soft)' : undefined }}
              >
                <button
                  type="button"
                  onClick={() => void toggleTaskDone(t.id)}
                  aria-label={_t('完成「{0}」', [t.title])}
                  title={_t('标记完成')}
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border hover:bg-[var(--bg-surface)]"
                  style={{
                    borderColor: t.waitingFor ? (needsFollowUp(t.followUpDate, today) ? 'var(--warning)' : 'var(--hairline-strong)') :
                      (t.dueDate !== null && t.dueDate < today) || t.deferCount >= 3
                        ? 'var(--danger)'
                        : 'var(--hairline-strong)',
                  }}
                >
                  <Check size={10} strokeWidth={3} className="opacity-0 group-hover:opacity-40" />
                </button>
                <button
                  type="button"
                  onClick={() => void setFocusTarget(t.id)}
                  title={_t('设为专注目标')}
                  className="flex-1 truncate text-left text-[13px] font-medium"
                  style={{ color: focusTask?.id === t.id ? 'var(--accent-ink)' : 'var(--ink-primary)' }}
                >
                  {t.title}
                </button>
                {t.waitingFor && <span className="max-w-[48%]"><WaitingChip task={t} today={today} /></span>}
                {proj && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-[var(--radius-dot)]"
                    style={{ background: proj.color }}
                    title={proj.title}
                  />
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Quick Capture */}
      <form
        onSubmit={(e) => void submitCapture(e)}
        className="mb-3 rounded-[var(--radius-md)] p-1.5"
        style={{ background: 'var(--bg-surface)', border: '1px solid var(--hairline)' }}
      >
        <div className="mb-1.5 flex gap-1 px-1">
          <button
            type="button"
            onClick={() => setCaptureKind('todo')}
            className={`rounded-[var(--radius-sm)] px-2 py-0.5 text-[11px] font-semibold ${
              captureKind === 'todo' ? 'bg-[var(--bg-window)] text-[var(--ink-primary)]' : 'text-[var(--ink-muted)]'
            }`}
          >
            {_t('记待办')}
          </button>
          <button
            type="button"
            onClick={() => setCaptureKind('win')}
            className={`rounded-[var(--radius-sm)] px-2 py-0.5 text-[11px] font-semibold ${
              captureKind === 'win' ? 'bg-[var(--bg-window)] text-[var(--ink-primary)]' : 'text-[var(--ink-muted)]'
            }`}
          >
            {_t('补记已完成')}
          </button>
        </div>
        <div className="flex items-center gap-1.5 pl-1.5">
          <input
            ref={captureInput}
            value={capture}
            onChange={(e) => setCapture(e.target.value)}
            placeholder={captureKind === 'win' ? _t('记录刚完成的计划外事项…') : _t('记一条临时待办，回车保存…')}
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
            style={{ color: 'var(--ink-primary)' }}
          />
          {captureKind === 'win' && <QuickWinMinutes value={winMinutes} onChange={setWinMinutes} />}
          <button
            type="submit"
            disabled={!capture.trim()}
            className="h-7 rounded-[var(--radius-sm)] px-2.5 text-xs font-medium hover:bg-[var(--bg-hover)] disabled:opacity-40"
            style={{ color: 'var(--accent-ink)' }}
          >
            {captureKind === 'win' ? _t('记录 ↵') : _t('添加 ↵')}
          </button>
        </div>
      </form>

      {/* Footer */}
      <div
        className="flex items-center justify-between pt-2.5 text-xs"
        style={{ borderTop: '1px solid var(--hairline)', color: 'var(--ink-muted)' }}
      >
        <span className="font-mono-num truncate">
          {focusLocalPath ? (
            <button
              type="button"
              onClick={() => void desktopBridge.openLocalPath(focusLocalPath.path)}
              className="inline-flex items-center gap-1 font-sans font-medium hover:text-[var(--accent-ink)]"
            >
              <FolderOpen size={12} />
              {_t('打开：')}{focusLocalPath.label}
            </button>
          ) : todayStats.nextEvent ? (
            `NEXT ${todayStats.nextEvent.task.scheduledStart} (${formatHoursShort(Math.max(0, todayStats.nextEvent.minutesUntil))})`
          ) : (
            _t('今日后续无排期')
          )}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <button
            onClick={() => openMain('telemetry')}
            className="rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--ink-secondary)' }}
          >
            {_t('复盘')}
          </button>
          <button
            onClick={() => openMain('today')}
            className="flex items-center gap-0.5 rounded-[var(--radius-sm)] px-2 py-1 text-xs font-semibold"
            style={{ color: 'var(--ink-secondary)' }}
          >
            {_t('主窗口')}
            <ArrowUpRight size={12} />
          </button>
        </div>
      </div>
    </motion.div>
  );
}
