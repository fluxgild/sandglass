import { ArrowLeft, ArrowRight, ArrowUpRight, ChevronDown, ChevronRight, Crosshair, FolderKanban, Search, Waypoints, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Dialog } from '../../components/Dialog';
import { EmptyState } from '../../components/EmptyState';
import { PixelMeter } from '../../components/PixelMeter';
import { ProjectLinkKind } from '../../components/ProjectLinkKind';
import { Segmented } from '../../components/Segmented';
import { Select } from '../../components/Select';
import { WorkSignals } from '../../components/WorkSignals';
import { StatusMark } from '../../components/StatusMark';
import { nextStep } from '../../domain/workProgress';
import { phaseCode, phaseName } from '../../domain/phase';
import { indexWaits, taskWaitKey, waitStep, type TraceStep } from '../../domain/waiting';
import { WaitPath } from './WaitPath';
import { projectRelations, type ProjectRelation } from '../../domain/projectRelations';
import type { ProjectHealthItem } from '../../domain/telemetry';
import { PROJECT_STATUS_LABEL, type Task } from '../../domain/types';
import type { NavigationOrigin, OverviewReturn } from '../../store/types';
import { useSandglassStore } from '../../store/useSandglassStore';
import { LocalMaterial } from './LocalMaterial';
import { openMaterial } from './shared';

import { t } from '../../i18n';
type Props = {
  initial: OverviewReturn; health: ProjectHealthItem[]; tasks: Task[];
  origin: (view: OverviewReturn) => NavigationOrigin;
  onProject: (id: string, origin: NavigationOrigin) => void;
  onClose: () => void;
};

function Summary({ item, open }: { item: ProjectHealthItem; open: () => void }) {
  const { project, progress, progressPercent, work } = item;
  const current = project.milestones.find(m => !m.done);
  const next = project.deliverables.find(d => d.status === 'review') ??
    project.deliverables.find(d => d.status === 'rework') ??
    project.deliverables.find(d => d.status !== 'delivered' && d.milestoneId === (current?.id ?? null)) ??
    project.deliverables.find(d => d.status !== 'delivered');
  const pending = current && nextStep(work.phases.get(current.id)!) === '待收尾';
  const action = project.status === 'blocked' ? project.blockedReason || t('等待跟进') :
    pending ? t('待收尾 · ') + phaseName(current.title) :
    next ? (next.status === 'review' ? t('验收 · ') : next.status === 'rework' ? t('返工 · ') : t('待交付 · ')) + next.title :
    item.nextTask ? t('下一项 · ') + item.nextTask.title : work.blocked ? t('等待返工') :
    work.waiting ? t('在等 ') + work.waiting + t(' 项') :
    !current && nextStep(work) === '待收尾' ? t('项目待收尾') : t('暂无待推进事项');
  return <button type="button" onClick={open} title={project.title} aria-label={t('查看项目：') + project.title}
    className="group block w-full min-w-0 space-y-2 text-left">
    <span className="flex items-center gap-2 font-semibold group-hover:text-[var(--accent-ink)]">
      <i className="size-2 shrink-0 rounded-[var(--radius-dot)]" style={{ background: project.color }} />
      <span className="line-clamp-2 text-sm [overflow-wrap:anywhere]">{project.title}</span>
      <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-[11px] font-medium">
        <StatusMark status={project.status} size={12} />{PROJECT_STATUS_LABEL[project.status]}
      </span><ArrowUpRight size={13} className="shrink-0" />
    </span>
    {progress.phaseCount > 0 ? <>
      <span className="flex items-center gap-2">
        <span className="truncate">{current ? phaseCode(progress.phaseIndex - 1) + ' · ' + phaseName(current.title) : t('阶段已全部收尾')}</span>
        <span className="font-mono-num ml-auto shrink-0">{t('收尾')} {work.closed}/{progress.phaseCount}</span>
      </span>
      <span className="flex gap-0.5 overflow-hidden" aria-hidden>
        {project.milestones.map((m, i) => <i key={m.id} title={phaseCode(i) + ' · ' + phaseName(m.title)}
          className="h-1.5 min-w-0 flex-1 rounded-[var(--radius-bar)]"
          style={{ background: m.done ? 'var(--success)' : m === current ? 'var(--progress)' : 'var(--hairline-strong)' }} />)}
      </span>
    </> : work.total > 0 && <PixelMeter blocks={20} height={6} value={progressPercent} color="var(--progress)" />}
    <span className="flex flex-wrap items-center gap-2 text-[var(--ink-secondary)]">
      {work.total > 0 && <span>{t('任务')} {work.done}/{work.total}</span>}
      {work.deliveries > 0 && <span>{t('已交付')} {work.delivered}/{work.deliveries}</span>}
      <span className={item.daysLeft !== null && item.daysLeft < 0 ? 'text-[var(--danger)]' : ''}>
        {project.deadline ? project.deadline.slice(5) + t(' 截止') : t('未设截止日')}
      </span>
    </span>
    <WorkSignals row={work} />
    <span className="line-clamp-2 text-[var(--ink-secondary)] [overflow-wrap:anywhere]" title={action}>{action}</span>
  </button>;
}

function Connections({ peer, filter, origin, trace }: {
  trace: (step: TraceStep) => void;
  peer: ProjectRelation; filter: OverviewReturn['filter']; origin: () => NavigationOrigin;
}) {
  const store = useSandglassStore.getState;
  const openTask = (taskId: string) => store().openTaskDialog({ taskId, origin: origin() });
  const cell = 'min-w-0 rounded-[var(--radius-sm)] px-1 py-1.5 text-left leading-relaxed [overflow-wrap:anywhere] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-ink)]';
  return <div className="space-y-3">
    {filter !== 'shared' && (peer.needs.length > 0 || peer.supplies.length > 0) &&
      <div className="grid grid-cols-2 gap-8 px-1 text-xs font-medium text-[var(--ink-muted)]">
        <span>{t('中心项目')}</span><span>{t('关联项目')}</span>
      </div>}
    {filter !== 'shared' && [peer.needs, peer.supplies].map((links, index) => !!links.length &&
      <section key={index}>
        <h4 className="mb-1 flex items-center gap-1 text-xs font-semibold text-[var(--accent-ink)]">
          {index ? t('对方在等本项目') : t('本项目在等对方')} · {links.length}
        </h4>
        {links.map(({ task, target, title }) => {
          const taskButton = <button type="button" className={cell} onClick={() => openTask(task.id)}>{task.title}</button>;
          const targetButton = <button type="button" className={cell} onClick={() => target.kind === 'task' ?
            openTask(target.id) : store().openDeliverable(target.projectId, target.id, origin())}>{title}</button>;
          // 左列始终对应中心项目，箭头从等待方指向依赖对象。
          const Arrow = index ? ArrowLeft : ArrowRight;
          return <div key={task.id} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-t border-[var(--hairline)]">
            {index ? targetButton : taskButton}
            <button type="button" className="sg-link inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-1 hover:bg-[var(--accent-soft)]"
              aria-label={t('追查等待：') + task.title} title={t('在原图追查等待')} data-trace={taskWaitKey(task)} onClick={() => trace(waitStep(task))}>
              <Arrow aria-hidden size={15}/><span className="text-[11px]">{t('追查')}</span>
            </button>
            {index ? taskButton : targetButton}
          </div>;
        })}
      </section>)}
    {filter !== 'wait' && !!peer.shared.length && <section>
      <h4 className="mb-1 text-xs font-semibold text-[var(--accent-ink)]">{t('共用资料 ·')} {peer.shared.length}</h4>
      {peer.shared.map(({ material: m, deliveryId }) => <div key={m.id} className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          {m.kind === 'link' ? <button type="button" title={m.value} className="flex w-full items-center gap-1.5 py-1.5 hover:text-[var(--accent-ink)]"
            onClick={() => void openMaterial(peer.project.id, m)}><ProjectLinkKind kind={m.linkKind} /><span className="truncate">{m.name}</span></button>
            : <LocalMaterial floating projectId={peer.project.id} item={{ id: m.id, label: m.name, path: m.value, kind: m.kind }} />}
        </div>
        <button type="button" className="sg-link shrink-0" onClick={() => deliveryId ?
          store().openDeliverable(peer.project.id, deliveryId, origin(), m.id) : store().openProjectContext(peer.project.id, origin(), m.id)}>
          {deliveryId ? t('查看交付卡') : t('在项目中定位')}
        </button>
      </div>)}
    </section>}
  </div>;
}

export default function ProjectOverview({ initial, health, tasks, origin, onProject, onClose }: Props) {
  const [view, setView] = useState(initial);
  const { mode, filter, query = '' } = view;
  const center = health.find(h => h.project.id === view.center) ?? health[0];
  const grid = mode === 'grid';
  const scroll = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const traceBack = useRef<HTMLButtonElement>(null);
  const restore = useRef<{ top: number; detail: number; key: string } | null>(null);
  useLayoutEffect(() => {
    (scroll.current?.querySelector<HTMLElement>('[data-trace-source]') ?? traceBack.current ?? close.current)?.focus({ preventScroll: true });
    if (scroll.current) scroll.current.scrollTop = initial.scrollTop ?? 0;
    if (detail.current) detail.current.scrollTop = initial.detailTop ?? 0;
  }, [initial]);
  useLayoutEffect(() => {
    if (view === initial) return;
    const back = restore.current;
    if (back) {
      if (scroll.current) scroll.current.scrollTop = back.top;
      if (detail.current) detail.current.scrollTop = back.detail;
      const button = Array.from(detail.current?.querySelectorAll<HTMLElement>('[data-trace]') ?? []).find(el => el.dataset.trace === back.key);
      (button ?? close.current)?.focus({ preventScroll: true });
      restore.current = null;
    } else if (view.trace) {
      if (scroll.current) scroll.current.scrollTop = 0;
      traceBack.current?.focus({ preventScroll: true });
    } else if (view.peer) detail.current?.parentElement?.scrollIntoView({ block: 'nearest' });
  }, [view, initial]);
  const source = (traceSource?: string) => origin({ ...view, traceSource, scrollTop: scroll.current?.scrollTop, detailTop: detail.current?.scrollTop });
  const change = (patch: Partial<OverviewReturn>) => {
    setView({ ...view, peer: undefined, trace: undefined, beforeTrace: undefined, ...patch });
    if (scroll.current) scroll.current.scrollTop = 0;
  };
  function follow(step: TraceStep) {
    setView({ ...view, trace: [...(view.trace ?? []), step],
      beforeTrace: view.beforeTrace ?? { top: scroll.current?.scrollTop ?? 0, detail: detail.current?.scrollTop ?? 0 } });
  }
  function back() {
    if (!view.trace) return onClose();
    if (view.trace.length > 1) return setView({ ...view, trace: view.trace.slice(0, -1) });
    if (view.beforeTrace) restore.current = { ...view.beforeTrace, key: view.trace[0].key };
    setView({ ...view, trace: undefined, beforeTrace: undefined });
  }
  const projects = useMemo(() => health.map(h => h.project), [health]);
  const waits = useMemo(() => grid ? undefined : indexWaits(projects, tasks), [grid, projects, tasks]);
  const links = useMemo(() => waits ? projectRelations(center.project, projects, tasks, waits) : [], [waits, center, projects, tasks]);
  const peers = links.filter(p => filter === 'all' || (filter === 'wait' ? p.needs.length + p.supplies.length : p.shared.length));
  const cards = health.filter(h => h.project.title.toLowerCase().includes(query.trim().toLowerCase()));
  const choose = (id: string) => change({ mode: 'relations', center: id, filter: 'all' });
  return createPortal(<Dialog open onClose={back} size={health.length <= 4 ? 'wide' : 'xl'} containFocus ariaLabel={t('多项目总览')}>
    <div className="flex flex-wrap items-center gap-4 border-b border-[var(--hairline)] px-5 py-3">
      <h2 className="sg-section-title">{t('多项目')}</h2>
      <Segmented label={t('多项目视图')} value={mode} onChange={mode => change({ mode })}
        options={[{ key: 'grid', label: t('并排看') }, { key: 'relations', label: t('项目关系') }]} />
      {grid ? <label className="ml-auto flex items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--bg-field)] px-2 py-1.5 text-xs text-[var(--ink-muted)] focus-within:ring-1 focus-within:ring-[var(--accent)]">
        <Search size={13} /><input className="sg-field-hint w-40 bg-transparent text-[var(--ink-primary)] outline-none" aria-label={t('查找项目')}
          placeholder={health.length + t(' 个项目中查找')} value={query} onChange={e => change({ query: e.target.value })} />
      </label> : <>
        <Select ariaLabel={t('关系中心项目')} className="ml-auto max-w-[216px]" menuWidth={310} value={center.project.id} onChange={choose}
          options={health.map(({ project: p }) => ({ value: p.id, label: p.title, dot: p.color }))} />
        <Segmented label={t('关系类型')} value={filter} onChange={filter => change({ filter })}
          options={[{ key: 'all', label: '全部' }, { key: 'wait', label: t('在等') }, { key: 'shared', label: t('共用资料') }]} />
      </>}
      <button ref={close} type="button" aria-label={t('关闭多项目总览')} onClick={onClose} className="rounded-[var(--radius-sm)] p-1 hover:bg-[var(--bg-hover)]"><X size={16}/></button>
    </div>
    <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 text-xs" style={{ background: 'var(--ground), var(--bg-window)' }}>
      {grid ? <div className={health.length === 1 ? '' : 'grid grid-cols-2 gap-3'}>
        {cards.map(item => <section key={item.project.id} className="sg-l1 flex min-w-0 flex-col justify-between p-4">
          <Summary item={item} open={() => onProject(item.project.id, source())} />
          <button type="button" className="sg-link mt-3 flex items-center gap-1 self-start" onClick={() => choose(item.project.id)}
            aria-label={t('查看关系：') + item.project.title}><Waypoints size={13}/>{t('查看关系')}</button>
        </section>)}
        {!cards.length && <EmptyState className="col-span-2 py-8" icon={FolderKanban}>{t('没有找到匹配的项目')}</EmptyState>}
      </div> : <div className="grid min-h-full grid-cols-[240px_1fr] items-start gap-10">
        <div className="sg-l1 sticky top-0 p-4" style={{ borderTop: '3px solid ' + center.project.color }}>
          <div className="sg-label mb-3">{t('中心项目 · 直接关联')} {peers.length}</div>
          <Summary item={center} open={() => onProject(center.project.id, source())} />
        </div>
        <div className="min-w-0">
          {view.trace && waits ? <section className="relative before:absolute before:top-10 before:-left-10 before:w-10 before:border-t before:border-[var(--ink-muted)]">
            <div className="mx-auto mb-2 flex max-w-[480px] items-center gap-2">
              <button type="button" className="sg-link flex shrink-0 items-center gap-1 py-1" ref={traceBack} onClick={back} title={t('Esc 逐层返回')}>
                <ArrowLeft size={14}/>{view.trace.length > 1 ? t('返回上一步') : t('返回关系图')}
              </button>
              <span className="truncate text-[var(--ink-secondary)]">{view.trace.slice(0, -1).map(s => waits.get(s.key)?.item.title ?? t('原对象已移除')).join(' / ')}</span>
            </div>
            <WaitPath traceSource={initial.traceSource} nodes={waits} steps={view.trace} advance={follow} origin={source}/>
          </section> : <>
          {!peers.length && <EmptyState icon={Waypoints} className="py-12">
            {health.length === 1 ? t('目前只有一个未归档项目。添加另一个项目后，可查看跨项目等待和共用资料。')
              : links.length ? t('没有这类关系') : t('与其他未归档项目暂无等待关系或共用资料')}
          </EmptyState>}
          {peers.map(peer => {
            const other = peer.project;
            const expanded = view.peer === other.id;
            return <div key={other.id} className="relative pb-3 before:absolute before:-left-5 before:inset-y-0 before:border-l before:border-[var(--ink-muted)] before:opacity-40 first:before:top-10 last:before:bottom-[calc(100%-2.5rem)]">
              <div aria-hidden className={'absolute top-10 border-t border-[var(--ink-muted)] opacity-40 ' + (peer === peers[0] ? '-left-10 w-10' : '-left-5 w-5')} />
              <section className="sg-l1 min-w-0 px-4 py-3" style={expanded ? { borderColor: 'var(--accent)' } : undefined}>
                <div className="flex items-center gap-3">
                  <button type="button" className="min-w-0 flex-1 text-left" aria-expanded={expanded} aria-label={t('关联明细：') + other.title}
                    onClick={() => setView({ ...view, peer: expanded ? undefined : other.id })}>
                    <span className="flex items-center gap-2 text-sm font-semibold">
                      {expanded ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}
                      <i className="size-2 shrink-0 rounded-[var(--radius-dot)]" style={{ background: other.color }}/>
                      <span className="line-clamp-2 [overflow-wrap:anywhere]">{other.title}</span>
                    </span>
                    <span className="mt-2 flex gap-3 pl-5 text-[var(--ink-secondary)]">
                      {filter !== 'shared' && !!peer.needs.length && <span>{t('等对方 {0} 项', [peer.needs.length])}</span>}
                      {filter !== 'shared' && !!peer.supplies.length && <span>{t('对方等我 {0} 项', [peer.supplies.length])}</span>}
                      {filter !== 'wait' && !!peer.shared.length && <span>{t('共用资料 {0} 份', [peer.shared.length])}</span>}
                    </span>
                  </button>
                  <button type="button" className="sg-link p-1" onClick={() => choose(other.id)} title={t('以此项目为中心')} aria-label={t('以此项目为中心：') + other.title}><Crosshair size={15} /></button>
                  <button type="button" className="sg-link p-1" title={t('打开项目')} aria-label={t('查看项目：') + other.title} onClick={() => onProject(other.id, source())}><ArrowUpRight size={15}/></button>
                </div>
                {expanded && <div ref={detail} role="region" aria-label={t('关联内容：') + other.title} tabIndex={0}
                  className="mt-3 max-h-[36vh] overflow-y-auto rounded-[var(--radius-md)] bg-[var(--bg-elevated)] p-3">
                  <Connections peer={peer} filter={filter} origin={source} trace={follow}/>
                </div>}
              </section>
            </div>;
          })}
          </>}
        </div>
      </div>}
    </div>
  </Dialog>, document.body);
}
