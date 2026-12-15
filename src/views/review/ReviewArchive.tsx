import { MarkdownText } from '../../components/MarkdownText';
import { useLocalPref } from '../../hooks/useLocalPref';
import { Segmented } from '../../components/Segmented';
import { useMemo, useRef } from 'react';
import { Archive, Copy, Download, Search } from 'lucide-react';
import { PageAction, PageActionButton } from '../../components/PageHeaderSlots';
import { EmptyState } from '../../components/EmptyState';
import { Select } from '../../components/Select';
import { DELIVERABLE_TONE } from '../../components/statusOptions';
import { phaseName } from '../../domain/phase';
import { DELIVERABLE_STATUS_LABEL } from '../../domain/types';
import { useSessionState } from '../../hooks/useSessionState';
import { desktopBridge } from '../../platform/desktop';
import { useSandglassStore } from '../../store/useSandglassStore';
import { buildProjectPhaseReportMarkdown } from '../../utils/artifactExport';
import { isoDateOfTs, todayIso } from '../../utils/date';
import { PhaseReportButton } from '../../components/PhaseReportButton';

import { t } from '../../i18n';
const PAGE_SIZES = [10, 20, 50, 100] as const;
const states = ['全部', t('进行中'), t('已结束')] as const;

export function ReviewArchive() {
  const [mode, setMode] = useSessionState<'phase' | 'tasks'>('review.archive.mode', 'phase');
  const [historyPage, setHistoryPage] = useSessionState('review.archive.page', 1);
  const historyList = useRef<HTMLElement>(null);
  function goToPage(page: number) {
    setHistoryPage(page);
    historyList.current?.focus({ preventScroll: true });
    historyList.current?.scrollIntoView?.({ block: 'start' });
  }
  const [pageSize, setPageSize] = useLocalPref<typeof PAGE_SIZES[number]>('review.archive.pageSize', 20,
    (v): v is typeof PAGE_SIZES[number] => PAGE_SIZES.some((size) => size === v));
  const tasks = useSandglassStore((s) => s.tasks);
  const projects = useSandglassStore((s) => s.projects);
  const [projectId, setProject] = useSessionState('review.archive.project', 'all');
  const [status, setStatus] = useSessionState<typeof states[number]>('review.archive.status', '全部');
  const [query, setQuery] = useSessionState('review.archive.query', '');
  const [monthFilter, setMonthFilter] = useSessionState('review.archive.month', 'all');
  const rows = useMemo(() => {
    const term = query.trim().toLowerCase();
    return projects.filter((p) => projectId === 'all' || p.id === projectId).flatMap((project) =>
      project.milestones.flatMap((phase) => {
        if (!phase.done && !phase.summary.trim()) return [];
        const deliverables = project.deliverables.filter((d) => d.milestoneId === phase.id);
        if (status !== '全部' && phase.done !== (status === '已结束')) return [];
        const searchable = [project.title, phase.title, phase.summary, ...deliverables.map((d) => d.title)];
        if (term && !searchable.some((v) => v.toLowerCase().includes(term))) return [];
        return [{ project, phase, deliverables }];
      }),
    ).sort((a, b) => b.phase.date.localeCompare(a.phase.date));
  }, [projects, projectId, status, query]);

  // 所有有记录的月份（用于月份筛选下拉）
  const historyMonths = useMemo(() => {
    if (mode !== 'tasks') return [];
    const months = new Set<string>();
    for (const task of tasks) {
      if (!task.done || (projectId !== 'all' && projectId !== task.projectId)) continue;
      if (task.completedAt !== null) months.add(isoDateOfTs(task.completedAt).slice(0, 7));
    }
    return [...months].sort().reverse();
  }, [mode, tasks, projectId]);

  const month = historyMonths.includes(monthFilter) ? monthFilter : 'all';
  const history = useMemo(() => {
    if (mode !== 'tasks') return [];
    const term = query.trim().toLowerCase();
    const byId = new Map(projects.map((p) => [p.id, p]));
    return tasks.flatMap((task) => {
      if (!task.done || (projectId !== 'all' && projectId !== task.projectId)) return [];
      const project = byId.get(task.projectId ?? '');
      const phase = project?.milestones.find((m) => m.id === task.milestoneId);
      const path = [project?.title ?? (task.personalTodoLane ? t('临时待办') : t('未关联项目')), phase && phaseName(phase.title)].filter(Boolean).join(' › ');
      if (![task.title, path].some((v) => v.toLowerCase().includes(term))) return [];
      const date = task.completedAt === null ? '' : isoDateOfTs(task.completedAt);
      if (month !== 'all' && date.slice(0, 7) !== month) return [];
      return [{ task, project, path, date, time: task.completedAt ?? -Infinity }];
    }).sort((a, b) => b.time - a.time);
  }, [mode, projects, tasks, projectId, query, month]);

  const pageCount = Math.max(1, Math.ceil(history.length / pageSize));
  const page = Math.min(historyPage, pageCount);
  const visible = history.slice((page - 1) * pageSize, page * pageSize);

  async function exportArchive() {
    const { tasks, focusSessions, notes, showToast } = useSandglassStore.getState();
    const reports = rows.map(({ project, phase }) => buildProjectPhaseReportMarkdown(project, tasks, focusSessions, phase.id, notes));
    if (await desktopBridge.saveTextFile(`sandglass-archive-${todayIso()}.md`, reports.join('\n\n---\n\n'))) showToast(t('已导出当前筛选的阶段档案'));
  }

  return (
    <>
      {mode === 'phase' && !!rows.length && <PageAction><PageActionButton icon={Download} label={t('导出档案')} onClick={() => void exportArchive()} /></PageAction>}
      <div className="flex flex-wrap items-center gap-2">
        <Segmented label={t('档案视图')} value={mode} onChange={setMode} options={[{ key: 'phase', label: t('阶段档案') }, { key: 'tasks', label: '已完成任务' }]} />
        <Select ariaLabel={t('筛选项目')} value={projectId} onChange={(id) => { setProject(id); setMonthFilter('all'); setHistoryPage(1); }} className="max-w-[220px]"
          options={[{ value: 'all', label: t('全部项目') }, ...projects.map((p) => ({ value: p.id, label: p.title, dot: p.color }))]} />
        {mode === 'phase' && <Segmented label={t('阶段状态')} value={status} onChange={setStatus} options={states.map((key) => ({ key, label: key }))} />}
        {mode === 'tasks' && historyMonths.length > 0 && (
          <Select ariaLabel={t('完成月份')} value={month} onChange={(m) => { setMonthFilter(m); setHistoryPage(1); }} className="max-w-[160px]"
            options={[{ value: 'all', label: t('全部月份') }, ...historyMonths.map((m) => ({ value: m, label: t('{0} 年 {1} 月', [m.slice(0, 4), Number(m.slice(5))]) }))]} />
        )}
        <label className="flex min-w-0 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--bg-elevated)] px-2.5 focus-within:border-[var(--accent)]">
          <Search size={13} className="shrink-0 text-[var(--ink-muted)]" />
          <input type="search" aria-label={t('搜索档案')} value={query} onChange={(e) => { setQuery(e.target.value); setHistoryPage(1); }} placeholder={mode === 'phase' ? t('搜索阶段、总结或交付物') : t('搜索任务、项目或阶段')} className="w-44 min-w-0 bg-transparent py-1.5 text-xs outline-none" />
        </label>
      </div>
      {mode === 'tasks' ? <section ref={historyList} tabIndex={-1} aria-label={t('已完成任务')}>
        {!history.length && <EmptyState icon={Archive}>{t('没有符合条件的已完成任务')}</EmptyState>}
        {visible.map(({ task, project, path, date }, i) => <div key={task.id}>
          {date.slice(0, 7) !== visible[i - 1]?.date.slice(0, 7) && <h2 className="sg-section-title mb-1 mt-4">{date ? t('{0} 年 {1} 月', [date.slice(0, 4), Number(date.slice(5, 7))]) : t('完成日期未记录')}</h2>}
          <button type="button" onClick={() => useSandglassStore.getState().openTaskDialog({ taskId: task.id })}
            className="flex w-full items-center gap-3 border-b border-[var(--hairline)] py-2 text-left hover:bg-[var(--bg-hover)]">
            <time dateTime={date || undefined} className="num shrink-0 text-xs text-[var(--ink-muted)]">{date.slice(5) || '—'}</time>
            <i className="size-2 shrink-0 rounded-full" style={{ background: project?.color ?? 'var(--ink-muted)' }} />
            <span className="min-w-0 flex-1 break-words text-sm">{task.title}<small className="block text-[var(--ink-muted)]">{path}{task.isQuickWin && t(' · 计划外')}</small></span>
            <span className="num text-xs text-[var(--ink-muted)]">{t('{0} 分钟', [task.actualMinutes])}</span>
          </button>
        </div>)}
        <div className="mt-3 flex flex-wrap items-center justify-end gap-3 text-xs text-[var(--ink-muted)]">
          <Select ariaLabel={t('每页条数')} value={String(pageSize)} variant="ghost"
            options={PAGE_SIZES.map((size) => ({ value: String(size), label: t('每页 {0} 条', [size]) }))}
            onChange={(value) => {
              const size = PAGE_SIZES.find((n) => String(n) === value);
              if (size) { setPageSize(size); goToPage(1); }
            }} />
          {pageCount > 1 && <nav aria-label={t('已完成任务分页')} className="flex items-center gap-3">
            <button type="button" className="sg-link disabled:opacity-40" disabled={page === 1} onClick={() => goToPage(page - 1)}>{t('上一页')}</button>
            <span className="num">{page} / {pageCount}</span>
            <button type="button" className="sg-link disabled:opacity-40" disabled={page === pageCount} onClick={() => goToPage(page + 1)}>{t('下一页')}</button>
          </nav>}
        </div>
      </section> : <>
      {rows.length === 0 && <EmptyState icon={Archive}>{query || projectId !== 'all' || status !== '全部' ? t('没有符合筛选条件的阶段档案') : t('填写阶段总结或结束阶段后，可在这里查看档案')}</EmptyState>}
      <div>
        {rows.map(({ project, phase, deliverables }, index) => {
          const month = phase.date.slice(0, 7);
          return (
            <div key={project.id + '/' + phase.id}>
              {(index === 0 || rows[index - 1].phase.date.slice(0, 7) !== month) && <h2 className={`sg-section-title mb-1 ${index ? 'mt-5' : ''}`}>{month ? t('{0} 年 {1} 月', [month.slice(0, 4), Number(month.slice(5))]) : t('未定日期')}</h2>}
              <article className="border-b border-[var(--hairline)] py-3">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <i className="h-2 w-2 shrink-0 self-center rounded-[var(--radius-dot)]" style={{ background: project.color }} />
                  <h3 className="min-w-0 break-words text-sm font-semibold">{project.title} <span className="font-normal text-[var(--ink-muted)]">›</span> {phaseName(phase.title)}</h3>
                  <span className="sg-chip">{phase.done ? t('已结束') : t('进行中')}</span>
                  <PhaseReportButton project={project} milestoneId={phase.id} className="sg-link ml-auto inline-flex shrink-0 items-center gap-1 text-xs"><Copy size={12} />{t('复制汇报')}</PhaseReportButton>
                </div>
                <div className="num my-1 text-xs text-[var(--ink-muted)]">{phase.startDate} – {phase.date}</div>
                {phase.summary && <div className="mb-2 text-[13px] leading-relaxed text-[var(--ink-secondary)]"><MarkdownText text={phase.summary} /></div>}
                <ul className="flex flex-wrap gap-1.5">{deliverables.map((d) => (
                  <li key={d.id} className="sg-chip max-w-full" style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', background: DELIVERABLE_TONE[d.status].bg, color: DELIVERABLE_TONE[d.status].fg }}>{d.title} · {DELIVERABLE_STATUS_LABEL[d.status]}</li>
                ))}</ul>
              </article>
            </div>
          );
        })}
      </div>
      </>}
    </>
  );
}
