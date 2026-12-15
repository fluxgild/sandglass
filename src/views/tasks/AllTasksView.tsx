import { useEffect, useLayoutEffect, useRef } from 'react';
import { useSessionScroll, useSessionState } from '../../hooks/useSessionState';
import { Check, ChevronDown, ChevronRight, CircleAlert } from 'lucide-react';
import { ReleasedTasksButton } from '../../components/ReleasedTasks';
import { WaitingChip } from '../../components/WaitingChip';
import { StatusMark } from '../../components/StatusMark';
import { TASK_TONE } from '../../components/statusOptions';
import { PageStatus } from '../../components/PageHeaderSlots';
import { Segmented } from '../../components/Segmented';
import { Select } from '../../components/Select';
import { isOverdue, liveTasks } from '../../domain/projectStatus';
import { useLocalPref } from '../../hooks/useLocalPref';
import { formatIsoDate } from '../../utils/date';
import { compareTasks, isTaskOrder, orderOptions, rank, type TaskOrder } from './taskOrder';
import { phaseCode, phaseName } from '../../domain/phase';
import { TASK_BOARD_LABEL, type Project, type Task } from '../../domain/types';
import { useToday } from '../../hooks/useToday';
import { useTaskDefaults } from '../../hooks/useTaskDefaults';
import { useSandglassStore } from '../../store/useSandglassStore';
import { useTaskColumns } from './useTaskColumns';
import { TaskTableHeader } from './TaskColumns';

import { t as _t } from '../../i18n';
import { live } from '../../i18n/live';
const PAGE_SIZE = 20;
const priorities = live(() => ({ high: _t('高'), medium: _t('中'), low: _t('低') }));
const colors = { high: 'var(--danger)', medium: 'var(--warning)', low: 'var(--ink-muted)' };
const states = ['active', 'todo', 'doing', 'review', 'done'] as const;
const STATE_LABEL = { active: _t('未完成'), ...TASK_BOARD_LABEL };
const risks = { high: _t('高优先'), overdue: _t('已逾期'), deferred: _t('顺延 3+') };
type Layout = ReturnType<typeof useTaskColumns>;

function TaskRow({ task, project, today, layout, sort }: { sort: TaskOrder; task: Task; project?: Project; today: string; layout: Layout }) {
  const overdue = isOverdue(task, today);
  const phase = project?.milestones.find((m) => m.id === task.milestoneId);
  const projectLabel = project?.title ?? (task.personalTodoLane ? _t('临时待办') : _t('未关联项目'));
  const path = [projectLabel, phase && phaseName(phase.title)].filter(Boolean).join(' › ');
  const cells = {
    title: <div className="flex min-w-0 items-start gap-2">
      <button type="button" aria-label={`${task.done ? _t('取消完成') : _t('标为完成')}：${task.title}`} onClick={() => void useSandglassStore.getState().toggleTaskDone(task.id)}
        className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--hairline-strong)] text-[var(--success)]">{task.done && <Check size={12} />}</button>
      <div className="flex min-w-0 flex-col items-start gap-1">
        <button type="button" title={task.title} onClick={() => useSandglassStore.getState().openTaskDialog({ taskId: task.id })}
          className={`min-w-0 w-full break-words text-left leading-5 hover:underline ${task.done ? 'line-through text-[var(--ink-muted)]' : 'font-medium text-[var(--ink-primary)]'}`}><span className="line-clamp-2">{task.title}</span></button>
        {(sort === 'oldest' || sort === 'newest') && <span className="text-[11px]">{formatIsoDate(new Date(task.createdAt))} {_t('创建')}</span>}
        {(sort === 'shortest' || sort === 'longest') && <span className="text-[11px]">{_t('预计')} {task.estimatedMinutes} {_t('分钟')}</span>}
        {task.waitingFor && <WaitingChip task={task} today={today} />}
      </div>
    </div>,
    project: <div title={path} className="flex min-w-0 items-start gap-1.5">
      {project && <i className="mt-1.5 size-1.5 shrink-0 rounded-full" style={{ background: project.color }} />}
      <div className="min-w-0">
        <div className="truncate text-[var(--ink-secondary)]">{projectLabel}</div>
        {phase && <div className="truncate text-[11px]">{phaseName(phase.title)}</div>}
      </div>
    </div>,
    priority: <span style={{ color: colors[task.priority] }}>{priorities[task.priority]}</span>,
    due: <span className="num" style={{ color: overdue ? 'var(--danger)' : undefined }}>{overdue && _t('逾期 ')}{task.dueDate?.slice(5) ?? '—'}</span>,
    status: <span className="inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-[var(--radius-sm)] px-1 py-0.5 text-[11px] font-medium"
      style={{ color: TASK_TONE[task.boardStatus].fg, background: TASK_TONE[task.boardStatus].bg }}>
      <StatusMark status={task.boardStatus} size={12} />
      {TASK_BOARD_LABEL[task.boardStatus]}
    </span>,
  };
  return <div className="grid min-h-11 border-b border-[var(--hairline)] px-2 text-xs text-[var(--ink-muted)] transition-colors duration-100 last:border-b-0 hover:bg-[var(--bg-hover)] focus-within:bg-[var(--bg-hover)] motion-reduce:transition-none" style={{ gridTemplateColumns: layout.template }}>
    {layout.order.map((c) => <div key={c} style={{ transform: `var(--task-col-${c}, none)`, transition: `var(--task-col-${c}-transition, none)`,
      background: `var(--task-col-${c}-bg, transparent)`, zIndex: `var(--task-col-${c}-z, auto)` }}
      className={`relative flex min-w-0 flex-col justify-center py-1.5 ${c === 'status' ? 'px-1' : 'px-2'} ${c === 'title' ? 'text-[13px]' : ''}`}>{cells[c]}</div>)}
  </div>;
}

export function AllTasksView() {
  const projects = useSandglassStore((s) => s.projects);
  const tasks = useSandglassStore((s) => s.tasks);
  const today = useToday();
  const viewport = useSessionScroll('tasks.scroll');
  const table = useRef<HTMLDivElement>(null);
  const showPersonal = useRef<HTMLButtonElement | null>(null);
  const [page, setPage] = useSessionState('tasks.page', 1);
  const [projectId, setProject] = useSessionState('tasks.project', 'all');
  const [phase, setPhase] = useSessionState('tasks.phase', 'all');
  const [sort, saveSort] = useLocalPref<TaskOrder>('sandglass.taskTable.sort', 'default', isTaskOrder);
  const [status, setStatus] = useSessionState<typeof states[number]>('tasks.status', 'active');
  const [personalOpen, setPersonalOpen] = useSessionState('tasks.personal', false);
  const [risk, setRisk] = useSessionState('tasks.risk', { high: false, overdue: false, deferred: false });
  const active = projects.filter(p => p.status !== 'done');
  const byId = new Map(active.map(p => [p.id, p]));
  const project = byId.get(projectId);
  useTaskDefaults(project?.id ?? null, phase === 'none' ? null : project?.milestones.find(m => m.id === phase)?.id);
  const layout = useTaskColumns(viewport, !!project && phase !== 'all');
  useEffect(() => {
    if (projectId !== 'all' && !project) {
      setProject('all');
      setPhase('all');
      setPage(1);
    } else if (phase !== 'all' && phase !== 'current' && phase !== 'none' && !project?.milestones.some(m => m.id === phase)) {
      setPhase('all');
      setPage(1);
    }
  }, [project, projectId, phase, setProject, setPhase, setPage]);
  const currentPhases = new Map(active.map(p => [p.id, p.milestones.find(m => !m.done)?.id]));
  const order = new Map(active.map((p, i) => [p.id, i]));
  const matches = (t: Task) => {
    if (t.done !== (status === 'done')) return false;
    if (status !== 'active' && t.boardStatus !== status) return false;
    if (projectId !== 'all' && projectId !== t.projectId) return false;
    if (phase !== 'all') {
      if (!t.projectId) return false;
      const expected = phase === 'current' ? currentPhases.get(t.projectId) : phase;
      if (phase === 'none' ? !!t.milestoneId : !expected || t.milestoneId !== expected) return false;
    }
    if (risk.high && t.priority !== 'high') return false;
    if (risk.overdue && !isOverdue(t, today)) return false;
    if (risk.deferred && t.deferCount < 3) return false;
    return true;
  };
  const rows = liveTasks(tasks, projects).filter(matches).sort((a, b) =>
    compareTasks(sort, a, b) || (order.get(a.projectId ?? '') ?? active.length) - (order.get(b.projectId ?? '') ?? active.length) || rank[a.priority] - rank[b.priority]);
  const personal = tasks.filter((t) => t.personalTodoLane && !t.projectId && matches(t)).sort((a, b) => compareTasks(sort, a, b) || a.createdAt - b.createdAt);
  const total = rows.length + (personalOpen ? personal.length : 0);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(page, pages);
  const start = (current - 1) * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, total);
  const projectPage = rows.slice(start, end);
  const personalPage = personalOpen ? personal.slice(Math.max(0, start - rows.length), Math.max(0, end - rows.length)) : [];
  useEffect(() => { if (page > pages) setPage(pages); }, [page, pages, setPage]);
  useLayoutEffect(() => {
    if (personalPage.length && showPersonal.current) {
      showPersonal.current.scrollIntoView?.({ block: 'start' });
      showPersonal.current = null;
    }
  }, [current, personalPage.length]);
  function goToPage(next: number) {
    setPage(next);
    if (viewport.current) viewport.current.scrollTop = 0;
  }
  function changeSort(next: TaskOrder) {
    saveSort(next);
    goToPage(1);
  }
  const renderRow = (t: Task) => <TaskRow key={t.id} sort={sort} task={t} project={byId.get(t.projectId ?? '')} layout={layout} today={today} />;

  return <div className="flex h-full min-w-0 flex-col gap-3">
    <PageStatus>{_t('{0} 项', [rows.length + personal.length])}</PageStatus>
    <div className="flex shrink-0 flex-wrap items-center gap-2">
      <Select ariaLabel={_t('筛选项目')} value={projectId} onChange={(id) => { setProject(id); setPhase('all'); goToPage(1); }} className="max-w-[200px]"
        options={[{ value: 'all', label: _t('全部项目') }, ...active.map((p) => ({ value: p.id, label: p.title, dot: p.color }))]} />
      <Select ariaLabel={_t('筛选阶段')} value={phase} onChange={id => { setPhase(id); goToPage(1); }} className="max-w-[165px]" menuWidth={290}
        options={[{ value: 'all', label: _t('全部阶段') }, { value: 'current', label: _t('当前阶段') },
          ...(project?.milestones ?? []).map((m, i) => ({ value: m.id, label: phaseCode(i) + ' · ' + phaseName(m.title) })),
          { value: 'none', label: _t('未分阶段') }]} />
      <Segmented label={_t('任务状态')} value={status} onChange={(next) => {
        setStatus(next);
        if (next === 'done') setRisk({ ...risk, overdue: false });
        goToPage(1);
      }} options={states.map((key) => ({ key, label: STATE_LABEL[key] }))} />
      <ReleasedTasksButton scope={rows}/>
      <i className="h-4 w-px bg-[var(--hairline-strong)]" />
      {(Object.keys(risks) as (keyof typeof risks)[]).map((key) => {
        const tone = key === 'deferred' ? 'warning' : 'danger';
        const disabled = key === 'overdue' && status === 'done';
        return <button type="button" key={key} aria-pressed={risk[key]} disabled={disabled} onClick={() => { setRisk({ ...risk, [key]: !risk[key] }); goToPage(1); }}
          className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border px-2 py-1 text-xs transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed motion-reduce:transition-none disabled:opacity-40"
          style={{ borderColor: risk[key] ? `var(--${tone})` : 'var(--hairline)', color: risk[key] ? `var(--${tone})` : 'var(--ink-muted)', background: risk[key] ? `var(--${tone}-soft)` : undefined }}>
          {key === 'overdue' && <CircleAlert size={11} />}{risks[key]}
        </button>;
      })}
      <Select ariaLabel={_t('任务排序')} value={sort} options={orderOptions} onChange={changeSort} variant="ghost" className="ml-auto" menuWidth={160} />
    </div>
    <div ref={viewport} role="region" aria-label={_t('跨项目任务表')} className="sg-l1 min-h-0 min-w-0 scroll-pt-10 overflow-auto overscroll-contain">
      <div ref={table} className="isolate w-max min-w-full">
        <TaskTableHeader layout={layout} table={table} order={sort} changeOrder={changeSort} />
        {projectPage.map(renderRow)}
        {!rows.length && <p className="p-4 text-xs text-[var(--ink-muted)]">{personal.length ? _t('没有符合条件的项目任务') : _t('没有符合条件的任务')}</p>}
        {!!personal.length && <button type="button" aria-expanded={!!personalPage.length} onClick={(event) => {
          if (personalPage.length) setPersonalOpen(false);
          else {
            showPersonal.current = event.currentTarget;
            setPersonalOpen(true);
            setPage(Math.floor(rows.length / PAGE_SIZE) + 1);
          }
        }} className="flex items-center gap-2 px-4 py-2 text-xs">
          {personalPage.length ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          {rows.length >= current * PAGE_SIZE ? _t('查看临时待办') : _t('临时待办')} · {personal.length}
        </button>}
        {personalPage.map(renderRow)}
      </div>
    </div>
    {pages > 1 && <nav aria-label={_t('任务表分页')} className="flex shrink-0 items-center justify-end gap-3 text-xs text-[var(--ink-muted)]">
      <span className="num" aria-live="polite">{personal.length > 0 && !personalOpen ? _t('项目任务 · ') : ''}{_t('第 {0}–{1} 项，共 {2} 项', [start + 1, end, total])}</span>
      <button type="button" className="sg-link disabled:opacity-40" disabled={current === 1} onClick={() => goToPage(current - 1)}>{_t('上一页')}</button>
      <button type="button" className="sg-link disabled:opacity-40" disabled={current === pages} onClick={() => goToPage(current + 1)}>{_t('下一页')}</button>
    </nav>}
  </div>;
}
