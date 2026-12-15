import { MarkdownText } from '../../components/MarkdownText';
import { motion } from 'framer-motion';
import { useDialogEscape } from '../../hooks/useDialogKeyboard';
import { phaseTaskCounts } from '../../domain/telemetry';
import { phaseName } from '../../domain/phase';
import { ChevronRight, Flag } from 'lucide-react';
import { CalendarMarkLink } from './CalendarMarkLink';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { ArrowRight, Check, CircleAlert, ListTodo, Plus, X } from 'lucide-react';
import { calendarDate, calendarMarks, scheduledAfterDue, taskSlot } from '../../domain/calendar';
import { liveTasks } from '../../domain/projectStatus';
import { EmptyState } from '../../components/EmptyState';
import { useSandglassStore } from '../../store/useSandglassStore';
import { formatFriendlyDate, todayIso } from '../../utils/date';
import { hhmm } from './useScheduleDrag';

/** 日历右侧：那天排了什么、完成了什么；底部跳到那天的复盘。这里不显示评级和心情 */
import { t as _t } from '../../i18n';
export function DayPanel({ date, expanded, setExpanded, onClose, phaseSelection }: { date: string; phaseSelection?: number; expanded: string | null; setExpanded: (key: string | null) => void; onClose: () => void }) {
  const tasks = useSandglassStore((s) => s.tasks);
  const projects = useSandglassStore((s) => s.projects);
  const openTaskDialog = useSandglassStore((s) => s.openTaskDialog);
  const toggleTaskDone = useSandglassStore((s) => s.toggleTaskDone);
  const setReviewTab = useSandglassStore((s) => s.setReviewTab);
  const openReview = useSandglassStore((s) => s.openReview);
  const jumpTo = useSandglassStore((s) => s.jumpTo);

  const taskOpen = useSandglassStore((s) => s.taskDialog.open);
  useDialogEscape(!taskOpen, onClose);
  const closeButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!useSandglassStore.getState().taskDialog.open) closeButton.current?.focus({ preventScroll: true });
  }, [date]);
  const scroller = useRef<HTMLDivElement>(null);
  const phaseHeader = useRef<HTMLButtonElement>(null);
  const details = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!phaseHeader.current || !details.current || !scroller.current) return;
    const viewport = scroller.current.getBoundingClientRect();
    const top = phaseHeader.current.getBoundingClientRect().top;
    if (top < viewport.top || details.current.getBoundingClientRect().bottom > viewport.bottom) {
      scroller.current.scrollTop += top - viewport.top;
    }
  }, [expanded, phaseSelection]);

  const today = todayIso();
  const list = useMemo(
    () => liveTasks(tasks, projects)
      .filter((t) => calendarDate(t) === date)
      .map((t) => ({ task: t, slot: taskSlot(t) }))
      .sort((a, b) => (a.slot?.start ?? Infinity) - (b.slot?.start ?? Infinity)),
    [date, projects, tasks],
  );
  const marks = useMemo(() => calendarMarks(projects, today).get(date) ?? [], [date, projects, today]);
  const done = list.filter((x) => x.task.done).length;

  return (
    <motion.aside
      initial={{ x: 10 }}
      animate={{ x: 0 }}
      transition={{ duration: 0.15 }}
      aria-label={_t('{0}的安排', [formatFriendlyDate(date)])}
      className="sticky top-1 z-20 col-start-1 row-start-1 flex max-h-[calc(100vh-7.5rem)] w-[min(340px,90%)] flex-col justify-self-end overflow-hidden rounded-[var(--radius-lg)] shadow-[var(--shadow-float)] @min-[960px]:col-start-2 @min-[960px]:w-[clamp(280px,22vw,340px)] @min-[960px]:shadow-[var(--shadow-card)]"
      style={{ background: 'var(--bg-surface)', border: '1px solid var(--hairline-strong)' }}
    >
      <div className="flex items-start gap-2 px-4 pb-2.5 pt-3.5" style={{ borderBottom: '1px solid var(--hairline)' }}>
        <div className="min-w-0 flex-1">
          <div className="sg-display text-[15px] font-semibold">{formatFriendlyDate(date)}</div>
          <div className="mt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
            {date === today ? _t('今天 · ') : ''}{_t('排了')} {list.length} {_t('项 · 完成')} {done}
          </div>
        </div>
        <button
          type="button"
          ref={closeButton}
          onClick={onClose}
          aria-label={_t('关闭这天的安排')}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--ink-muted)' }}
        >
          <X size={15} />
        </button>
      </div>

      <div ref={scroller} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 py-1.5">
        {!marks.length && list.length === 0 && <EmptyState icon={ListTodo} className="py-3">{_t('这天没有排任务')}</EmptyState>}
        {[...projects, null].map((project) => {
          const items = list.filter(({ task }) => project ? task.projectId === project.id : !projects.some((p) => p.id === task.projectId));
          const events = marks.filter((m) => m.projectId === project?.id);
          if (!items.length && !events.length) return null;
          return (
            <section key={project?.id ?? 'unassigned'} className="border-b border-[var(--hairline)] py-2.5 last-of-type:border-b-0">
              {project ? <button type="button" title={project.title} onClick={() => useSandglassStore.getState().openProject(project.id)}
                className="flex max-w-full items-center gap-1.5 text-xs font-semibold hover:underline">
                <i className="size-2 shrink-0 rounded-full" style={{ background: project.color }} />
                <span className="truncate">{project.title}</span>
              </button> : <h3 className="text-xs font-semibold">{_t('未关联项目')}</h3>}
              {[null, ...(project?.milestones ?? [])].map((phase) => {
                const belongs = (id: string | null) => phase ? phase.id === id : !project?.milestones.some((m) => m.id === id);
                const nodes = events.filter((mark) => belongs(mark.phaseId));
                const children = items.filter(({ task }) => belongs(task.milestoneId));
                if (!nodes.length && !children.length) return null;
                const key = JSON.stringify([project?.id, phase?.id]);
                const open = key === expanded;
                const event = nodes.find((mark) => mark.kind === 'phase');
                const progress = phase && open && phaseTaskCounts(tasks.filter((t) => t.projectId === project?.id), phase.id);
                return <div key={key} className="mt-1">
                  {phase && <button ref={open ? phaseHeader : undefined} type="button" aria-expanded={open} onClick={() => setExpanded(open ? null : key)}
                    className="flex w-full items-center gap-1 rounded-[var(--radius-sm)] py-1 text-left text-xs hover:bg-[var(--bg-hover)]">
                    <ChevronRight size={12} className={open ? 'shrink-0 rotate-90' : 'shrink-0'} />
                    <Flag size={11} className="shrink-0" style={{ color: project?.color }} />
                    <span className="min-w-0 break-words">{event?.label ?? phaseName(phase.title)}</span>
                  </button>}
                  {phase && progress && <div ref={details} className="ml-4 space-y-1 py-1 text-[11px] text-[var(--ink-muted)]">
                    <p>{phase.startDate} – {phase.date} {_t('· 任务')} {progress.done}/{progress.total}</p>
                    {phase.goal && <MarkdownText prefix={_t('目标 · ')} text={phase.goal} />}
                    {phase.summary && <MarkdownText prefix={_t('结论 · ')} text={phase.summary} />}
                    <button type="button" className="sg-link" onClick={() => useSandglassStore.getState().openProject(project!.id, phase.id, 'milestones')}>{_t('去阶段页 →')}</button>
                  </div>}
                  <div className={phase ? 'ml-1.5 border-l border-[var(--hairline)] pl-2' : ''}>
                    {project && nodes.filter((m) => m.kind !== 'phase').map((mark) => <CalendarMarkLink key={mark.kind + mark.id} mark={mark} project={project} />)}
                    {children.map(({ task: t, slot }) => (
                      <div key={t.id} className="flex items-center gap-2 py-1.5 text-xs">
                        <button
                          type="button"
                          onClick={() => void toggleTaskDone(t.id)}
                          aria-label={t.done ? _t('取消完成：{0}', [t.title]) : _t('完成：{0}', [t.title])}
                          className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border"
                          style={{
                            borderColor: t.done ? 'var(--success)' : 'var(--hairline-strong)',
                            background: t.done ? 'var(--success)' : 'transparent',
                            color: 'var(--on-accent)',
                          }}
                        >
                          {t.done && <Check size={9} strokeWidth={3} />}
                        </button>
                        <span className="font-mono-num w-9 shrink-0 text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
                          {slot ? hhmm(slot.start) : _t('未定时')}
                        </span>
                        <button
                          type="button"
                          onClick={() => openTaskDialog({ taskId: t.id })}
                          className={`min-w-0 flex-1 break-words text-left hover:text-[var(--accent-ink)] ${t.done ? 'line-through' : 'font-medium'}`}
                          style={{ color: t.done ? 'var(--ink-muted)' : undefined }}
                          title={t.title}
                        >
                          {t.title}
                        </button>
                        {scheduledAfterDue(t, date) && <CircleAlert size={11} className="shrink-0" style={{ color: 'var(--danger)' }} aria-label={_t('晚于截止 {0}', [t.dueDate?.slice(5)])} />}
                      </div>
                    ))}
                  </div>
                </div>;
              })}
            </section>
          );
        })}
        <button
          type="button"
          onClick={() => openTaskDialog({ defaultScheduledDate: date })}
          className="mt-1 flex items-center gap-1 self-start rounded-[var(--radius-sm)] px-1 py-1 text-xs hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--ink-muted)' }}
        >
          <Plus size={12} />
          {_t('在这天新建任务')}
        </button>
      </div>

      <button
        type="button"
        onClick={() => {
          setReviewTab('day');
          openReview('day', date);
          jumpTo('telemetry');
        }}
        className="flex items-center gap-1 px-4 py-2.5 text-left text-xs font-medium hover:bg-[var(--bg-hover)]"
        style={{ borderTop: '1px solid var(--hairline)', color: 'var(--accent-ink)' }}
      >
        {_t('看这天的复盘')}
        <ArrowRight size={12} />
      </button>
    </motion.aside>
  );
}
