import { ChevronDown, ChevronRight, LocateFixed } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { AnchoredPopover } from '../../components/AnchoredPopover';
import { StatusMark } from '../../components/StatusMark';
import { phaseCode, phaseName } from '../../domain/phase';
import { DELIVERABLE_STATUS_LABEL, type Deliverable } from '../../domain/types';
import type { ProjectHealthItem } from '../../domain/telemetry';
import { WorkSignals } from '../../components/WorkSignals';
import { nextStep, taskRatio } from '../../domain/workProgress';
import { useSandglassStore } from '../../store/useSandglassStore';
import './phaseStrip.css';

/** 在任务板按成果核对任务，展开时不改变各列的高度或滚动位置。 */
import { t as _t } from '../../i18n';
function PhaseDeliveries({ health, items, phase, name }: {
  health: ProjectHealthItem; items: Deliverable[]; phase: string; name: string;
}) {
  const { project, work } = health;
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<string>();
  const anchor = useRef<HTMLButtonElement>(null);
  const store = useSandglassStore.getState;
  const sourceId = 'phase-deliveries-' + project.id;
  const origin = { label: project.title, projectTarget: { kind: 'tab', tab: 'board', phase, sourceId } } as const;
  const close = () => {
    setOpen(false);
    anchor.current?.focus({ preventScroll: true });
  };
  return <>
    <button type="button" id={sourceId} ref={anchor} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}
      className="sg-link font-mono-num inline-flex shrink-0 items-center gap-0.5" title={_t('查看交付物 · ') + name}>
      {_t('交付')} {items.filter(d => d.status === 'delivered').length}/{items.length}<ChevronDown size={12} />
    </button>
    <AnchoredPopover anchor={anchor} open={open} onClose={close} label={name + _t('的交付物')} width={420}>
      <div className="max-h-[min(40vh,300px)] overflow-y-auto overscroll-contain px-1 text-xs">
        <h3 className="sg-label mb-1 truncate">{name} {_t('· 交付物')}</h3>
        {open && items.map((d, i) => {
          const tasks = work.deliveriesById.get(d.id) ?? [];
          const ratio = taskRatio(tasks);
          const blocked = tasks.find(t => work.blockedIds.has(t.id))?.waitingOn;
          const show = expanded === d.id;
          const detail = () => { close(); store().openDeliverable(project.id, d.id, origin); };
          return <div key={d.id} className="sg-row py-1.5">
            <div className="flex items-center gap-2">
              <button type="button" autoFocus={i === 0} className="flex min-w-0 flex-1 items-center gap-1 py-1 text-left font-medium hover:text-[var(--accent-ink)]"
                aria-expanded={tasks.length ? show : undefined} title={d.title}
                onClick={tasks.length ? () => setExpanded(show ? undefined : d.id) : detail}>
                {tasks.length > 0 && (show ? <ChevronDown size={13} /> : <ChevronRight size={13} />)}
                <span className="truncate">{d.title}</span>
                {ratio !== '—' && <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">{_t('任务')} {ratio}</span>}
              </button>
              <span className="inline-flex items-center gap-1"><StatusMark status={d.status} size={12} />{DELIVERABLE_STATUS_LABEL[d.status]}</span>
              {blocked && <button type="button" className="text-[var(--danger)] hover:underline"
                onClick={() => { close(); store().openDeliverable(blocked.projectId, blocked.id, origin); }}>{_t('查看受阻原因')}</button>}
              {(!!d.records?.length || d.status === 'delivered') && <button type="button" className="sg-link" aria-label={_t('交付清单：') + d.title}
                onClick={() => { close(); store().openDeliveryCheck(project.id, d.id, true); }}>清单</button>}
              {d.status === 'review' && project.status !== 'done'
                ? <button type="button" className="sg-link" onClick={() => { close(); store().openDeliveryCheck(project.id, d.id); }}>{_t('验收')}</button>
                : <button type="button" className="sg-link" onClick={detail}>{_t('详情')}</button>}
            </div>
            {show && tasks.map(t => <button key={t.id} type="button" className="flex w-full items-center gap-2 py-1.5 pl-4 text-left hover:bg-[var(--bg-hover)]"
              onClick={() => { close(); store().openTaskDialog({ taskId: t.id, origin }); }}>
              <StatusMark status={t.boardStatus} size={13} /><span className="min-w-0 flex-1 truncate">{t.title}</span>
              {work.blockedIds.has(t.id) && <span className="text-[var(--danger)]">{_t('等返工')}</span>}
            </button>)}
          </div>;
        })}
      </div>
    </AnchoredPopover>
  </>;
}

/** 当前阶段由收尾记录决定。按下节点只改变本项目的查看范围。 */
export function PhaseStrip({ health, value, onChange, board }: {
  health: ProjectHealthItem; value: string; onChange: (id: string) => void; board: boolean;
}) {
  const { project, work } = health;
  const phases = project.milestones;
  const current = project.status === 'done' ? undefined : phases.find(m => !m.done);
  const selected = phases.find(m => m.id === value);
  const phase = selected ?? current;
  const row = phase && work.phases.get(phase.id);
  const scope = selected && row ? row : work;
  const review = row?.items.find(d => d.status === 'review') ??
    (!selected && project.deliverables.find(d => d.status === 'review'));
  const other = current && selected && selected !== current;
  const step = project.status !== 'done' && !phase?.done && nextStep(row ?? work);
  const hint = step && step !== '待验收' && step !== '需返工' && step;
  const compact = phases.length > 7;
  const track = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    const node = el.querySelector<HTMLElement>('[aria-pressed="true"]') ?? el.querySelector<HTMLElement>('[aria-current]');
    if (!node) return;
    const bounds = el.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    if (rect.top < bounds.top || rect.bottom > bounds.bottom) el.scrollTop += rect.top - bounds.top - (bounds.height - rect.height) / 2;
    if (rect.right > bounds.right || rect.left < bounds.left) {
      el.scrollLeft += rect.left - bounds.left - (bounds.width - rect.width) / 2;
    }
  }, [phase, compact]);
  if (!phases.length && !(board && (scope.review || scope.blocked || scope.rework || hint))) return null;

  return <nav aria-label={_t('阶段进度')} className="sg-phase-strip" data-board={board} data-compact={compact}>
    {!board && <div className="sg-rail-heading"><strong>{_t('项目阶段')}</strong><span>完成 {work.closed}/{phases.length}</span></div>}
    {phases.length > 0 && <div ref={track} className="sg-phase-track">
      {phases.map((m, i) => {
        const stats = work.phases.get(m.id)!;
        const status = m.done ? 'done' : m === current ? 'doing' : 'todo';
        const issue = stats.blocked ? 'blocked' : stats.rework ? 'rework' : stats.review ? 'review' : null;
        const label = phaseCode(i) + ' · ' + phaseName(m.title);
        const info = [
          m.done ? _t('已收尾') : m === current ? _t('当前阶段') : '',
          stats.total && _t('任务 ') + stats.done + '/' + stats.total,
          stats.deliveries && _t('交付 ') + stats.delivered + '/' + stats.deliveries,
          stats.blocked && _t('受阻 ') + stats.blocked, stats.rework && _t('需返工 ') + stats.rework,
          stats.review && _t('待验收 ') + stats.review,
        ].filter(Boolean).join(' · ');
        return <button key={m.id} type="button" className="sg-phase-step" data-status={status}
          aria-pressed={m === selected} aria-current={m === current ? 'step' : undefined}
          aria-label={label} aria-description={info} title={[label, info].filter(Boolean).join(' · ')}
          onClick={() => onChange(m === selected ? 'all' : m.id)}>
          <span className="sg-phase-disc">
            <StatusMark status={status} size={m === current ? 20 : 15} fraction={stats.total ? stats.done / stats.total : .5} />
          </span>
          <span className="sg-phase-name"><span className="truncate">{phaseName(m.title)}</span></span>
          {issue && <span className="sg-phase-issue"><StatusMark status={issue} size={12} /></span>}
        </button>;
      })}
    </div>}
    {(board || other || compact) && <div className="sg-phase-facts flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2 text-[11px] text-[var(--ink-muted)]">
      {phase && row && <span className="inline-flex min-w-0 max-w-full items-center gap-2">
        <b className="max-w-52 truncate font-semibold text-[var(--ink-primary)]">
          {phase === current ? _t('当前') : _t('查看')} · {phaseName(phase.title)}
        </b>
        {row.total > 0 && <span className="font-mono-num shrink-0">{_t('任务')} {row.done}/{row.total}</span>}
        {row.deliveries > 0 && (board
          ? <PhaseDeliveries key={project.id + ':' + value} health={health} items={row.items} name={phaseName(phase.title)} phase={value} />
          : <span className="font-mono-num shrink-0">{_t('交付')} {row.delivered}/{row.deliveries}</span>)}
      </span>}
      {hint && <span className="shrink-0 text-[var(--warning)]">{hint}</span>}
      {other && <button type="button" className="sg-link inline-flex items-center gap-1" onClick={() => onChange(current.id)}>
        <LocateFixed size={12} />{_t('回到当前阶段')}
      </button>}
      {board && <div className="sg-phase-alerts ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">
        {!selected && phase && !!(scope.blocked || scope.rework || scope.review) && <span>{_t('全项目')}</span>}
        <WorkSignals row={scope} />
        {review && project.status !== 'done' && <button type="button" aria-label={_t('验收交付物：') + review.title}
          title={_t('核对验收条件和材料 · ') + review.title}
          className="px-btn-primary max-w-48 truncate bg-[var(--accent)] rounded-[var(--radius-btn)] px-2 py-1 font-semibold"
          onClick={e => {
            e.currentTarget.focus({ preventScroll: true });
            useSandglassStore.getState().openDeliveryCheck(project.id, review.id);
          }}>
          {_t('验收 ·')} {review.title}
        </button>}
      </div>}
    </div>}
  </nav>;
}
