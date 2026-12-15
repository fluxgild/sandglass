import { taskWaitKey, type WaitNode } from '../../../domain/waiting';
import { useSandglassStore } from '../../../store/useSandglassStore';
import { deliverableMaterials } from '../../../domain/deliverables';
import { useDeliveryDraft } from '../useDeliveryDraft';
import { ProjectLinkKind } from '../../../components/ProjectLinkKind';
import { GitFork, Layers, ListTodo, Minus, Package, Paperclip } from 'lucide-react';
import { StatusMark } from '../../../components/StatusMark';
import { DELIVERABLE_TONE } from '../../../components/statusOptions';
import { WaitingChip } from '../../../components/WaitingChip';
import { taskRatio } from '../../../domain/workProgress';
import { WorkSignals } from '../../../components/WorkSignals';
import { waiting, type MapItem, type MapSignal } from '../../../domain/panorama';
import { DELIVERABLE_STATUS_LABEL, type Project } from '../../../domain/types';
import { LocalMaterial } from '../LocalMaterial';
import { openMaterial } from '../shared';
import { TaskCheck } from '../TaskCheck';
import type { Box } from './layout';

import { t } from '../../../i18n';
export type Inspect = (item: MapItem, trigger: HTMLButtonElement, action?: 'wait') => void;

export function MapNode({ box, projectId, projects, waits, today, open, toggle, inspect, focus, focused }: {
  waits?: Map<string, WaitNode>;
  focus: (key: string, signal?: MapSignal | 'impact', source?: string) => void; focused: boolean;
  box: Box; projectId: string; projects: Project[]; today: string; open: boolean; toggle: () => void; inspect: Inspect;
}) {
  const { x, y, w, h, item } = box;
  const title = item.title;
  const common = { type: 'button' as const, onClick: (e: React.MouseEvent<HTMLButtonElement>) => inspect(item, e.currentTarget), title };
  const phase = item.kind === 'phase' ? item : undefined;
  const group = item.kind === 'group' ? item : undefined;
  const style = { left: x, top: y, width: w, height: h };
  const state = phase?.current ? 'current' : phase?.phase?.done ? 'done' : phase?.phase ? 'future' : undefined;
  const branch = phase ?? group;
  const delivery = group?.delivery;
  const blocked = group?.children.find(c => c.kind === 'task' && c.blocked);
  const before = blocked?.kind === 'task' && !focused ? waits?.get(taskWaitKey(blocked.task))?.target : undefined;
  const draft = useDeliveryDraft(projectId, item.kind === 'material' ? item.delivery : delivery);
  const project = projects.find(p => p.id === projectId);
  const canPick = draft.canPick && project && project.status !== 'done';
  const tone = delivery && DELIVERABLE_TONE[delivery.status];
  const pending = group?.tasks.filter(waiting).length;
  const materials = delivery?.materialRefs.length ?? 0;
  const date = delivery?.targetDate;
  const compact = w < 238;
  const stats = phase?.stats;
  const signals = stats && [stats.blocked, stats.rework, stats.review].filter(Boolean);
  const signalWidth = signals?.reduce((sum, n) => sum + 58 + String(n).length * 7, 0) ?? 0;
  return <div className="sg-map-node" data-kind={item.kind} data-block={!!group?.blocked} data-state={state} data-map-key={item.key}
    data-stacked={item.kind === 'task' && h > 30} style={style}>
    {phase && <div className="sg-map-title">
      <StatusMark status={state === 'current' ? 'doing' : state === 'done' ? 'done' : 'todo'} />
      <span className="sg-map-phase min-w-0 flex-1">
        <button {...common} className="flex min-w-0 flex-1 items-center gap-1 text-left after:absolute after:inset-0"
          aria-label={t('阶段详情：') + title} aria-current={phase.current ? 'step' : undefined}
          title={phase.phase ? t('阶段') + (phase.index + 1) + ' · ' + title : title}>
          <strong className="min-w-0 flex-1 truncate">{title}</strong>
          {phase.progress && <span className="shrink-0 font-mono-num text-[11px]" title={t('已交付 / 交付物')}>{t('交付')} {phase.progress}</span>}
        </button>
        <span className="flex items-center gap-1.5 text-[11px]">
          {phase.current && signalWidth + 116 <= w && <span className="text-[var(--progress)]">{t('当前阶段')}</span>}
          {stats && <WorkSignals row={stats} compact={signalWidth + 54 > w} onPick={signal => focus(phase.key, signal)} />}
        </span>
      </span>
    </div>}
    {group && <div className="sg-map-title">
      <span className="flex min-w-0 items-center gap-1.5">
        <button {...common} aria-label={(delivery ? t('交付详情：') : t('任务组：')) + title}
          className="flex min-w-0 items-center gap-1.5 text-left after:absolute after:inset-0">
          {delivery ? <Package size={14} className="shrink-0 text-[var(--accent)]"/> : <ListTodo size={14} className="shrink-0"/>}
          <strong className="truncate">{title}</strong>
        </button>
        {canPick && delivery && <button type="button" className="sg-link relative ml-auto shrink-0 px-1 text-[11px]"
          aria-label={t('验收交付物：') + delivery.title} onClick={e => {
            e.currentTarget.focus({ preventScroll: true });
            useSandglassStore.getState().openDeliveryCheck(projectId, delivery.id, false, draft.ids(deliverableMaterials(project, delivery)));
          }}>{t('验收')}</button>}
        {!!group.waiters.length && !focused && <button type="button" data-signal="impact" className="sg-link relative ml-auto flex shrink-0 items-center gap-1 text-[11px]"
          title={group.waiters.length + t(' 项在等它')} aria-label={title + t(' 的影响范围')} onClick={() => focus(group.key, 'impact')}>
          <Layers size={12}/>{t('{0} 项等它', [group.waiters.length])}</button>}
      </span>
      <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11px] text-[var(--ink-muted)]">
        {tone && delivery && <span className="sg-chip" style={{ background: tone.bg, color: tone.fg }}><StatusMark status={delivery.status} size={11} />{DELIVERABLE_STATUS_LABEL[delivery.status]}</span>}
        {group.blocked ? <span className="text-[var(--danger)]">{t('受阻')} {group.blocked}</span> :
          pending ? <span>{t('在等')} {pending}</span> :
            !open && materials && date && compact ? null : group.tasks.length ? <span>{t('任务')} {taskRatio(group.tasks)}</span> :
              delivery?.criteria.length ? <span>{t('条件')} {delivery.criteria.filter(c => c.checkedOn).length}/{delivery.criteria.length}</span> : null}
        {!open && materials > 0 && <span title={t('关联材料 ') + materials + t(' 项')} className="inline-flex items-center gap-0.5">
          {compact ? <Paperclip size={11}/> : t('材料 ')}{materials}</span>}
        {!open && date && !(compact && group.blocked) && <time dateTime={date} title={t('目标日 ') + date} className="ml-auto font-mono-num">{date.slice(5)}</time>}
      </span>
      {before && blocked && <button type="button" data-signal="wait"
        aria-label={blocked.title + t(' · 等待') + before.item.title + t(' · 影响 ') + before.waiters.length + t(' 项')}
        title={blocked.title + t(' · 等待「') + before.project?.title + t('」返工 · ') + before.item.title}
        className="relative flex min-w-0 flex-col items-stretch border-t border-[var(--hairline)] pt-1 text-left text-[11px] hover:text-[var(--accent-ink)]"
        onClick={() => focus(blocked.key, undefined, group.key)}>
        <span className="truncate font-medium">{blocked.title}</span>
        <span className="flex items-center gap-1"><span className="min-w-0 flex-1 truncate text-[var(--danger)]">{t('等{0}', [before.item.title])}</span>
          <span className="sg-link shrink-0">{t('影响 {0} 项', [before.waiters.length])}</span></span>
      </button>}
    </div>}
    {!focused && branch && branch.children.length > 0 && <button type="button" className="sg-map-fold" aria-expanded={open}
      aria-label={(open ? t('收起：') : t('展开：')) + title} title={(open ? t('收起') : t('展开')) + '「' + title + t('」的 ') + branch.children.length + t(' 项')} onClick={toggle}>
      {open ? <Minus size={13}/> : branch.children.length}
    </button>}
    {item.kind === 'task' && <>
      <TaskCheck task={item.task}/>
      <button {...common} className={'min-w-0 flex-1 truncate text-left text-[12.5px] hover:text-[var(--accent-ink)]' +
        (item.task.done ? ' text-[var(--ink-muted)] line-through' : '')}>{title}</button>
      {waiting(item.task) && <button type="button" className={h > 30 ? 'absolute bottom-1 left-5 right-1 flex' : 'flex max-w-[48%] shrink-0'}
        aria-label={t('查看等待项：') + item.task.waitingFor} title={t('在等 ') + item.task.waitingFor} onClick={e => inspect(item, e.currentTarget, 'wait')}>
        <WaitingChip task={item.task} today={today} projects={projects} currentProjectId={projectId}/>
      </button>}
      {!focused && waiting(item.task) && <button type="button" data-signal="wait" className="sg-map-icon text-[var(--accent-ink)]"
        aria-label={t('追查等待：') + title} title={t('在原图追查等待')} onClick={() => focus(item.key)}><GitFork size={13}/></button>}
      {!!item.waiters.length && <button type="button" className="sg-map-icon text-[var(--accent-ink)]" aria-label={title + t(' 的影响范围')}
        title={item.waiters.length + t(' 项在等它')} data-signal="impact" onClick={() => focus(item.key, 'impact')}><Layers size={12}/>{item.waiters.length}</button>}
    </>}
    {item.kind === 'material' && (item.material.kind === 'link'
      ? <button type="button" title={item.material.value} className="flex h-full w-full items-center gap-1.5 px-1 text-left"
          onClick={() => void openMaterial(projectId, item.material)}>
          <ProjectLinkKind kind={item.material.linkKind} /><span className="truncate">{title}</span>
        </button>
      : <LocalMaterial floating projectId={projectId} preview={{ material: item.material, directory: item.directory,
        selected: draft.selected(item.material), toggle: canPick ? () => draft.toggle(item.material) : undefined,
        grid: h > 100 }} item={{ id: item.material.id, kind: item.material.kind, label: title, path: item.material.value }}/>
    )}
  </div>;
}
