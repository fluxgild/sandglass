import { ArrowDown, ArrowUp, ArrowUpRight, GitFork, RotateCcw } from 'lucide-react';
import { StatusMark } from '../../components/StatusMark';
import { DELIVERABLE_STATUS_LABEL, TASK_BOARD_LABEL } from '../../domain/types';
import { waitStep, type TraceStep, type WaitNode } from '../../domain/waiting';
import type { NavigationOrigin } from '../../store/types';
import { useSandglassStore } from '../../store/useSandglassStore';

import { t } from '../../i18n';
type Props = {
  nodes: Map<string, WaitNode>; steps: TraceStep[];
  summary?: boolean; advance?: (step: TraceStep) => void; origin: (key: string) => NavigationOrigin; traceSource?: string;
  attached?: boolean;
};

/** 只展开当前对象的一跳。反查允许沿原边返回，连续同向追查才有回环。 */
export function WaitPath({ nodes, steps, advance, origin, attached, traceSource, summary }: Props) {
  const release = useSandglassStore(s => s.lastRelease);
  const activity = useSandglassStore(s => s.activity);
  const current = steps[steps.length - 1];
  const node = nodes.get(current.key);
  const reverse = current.direction === 'impact';
  const seen = new Set<string>();
  for (let i = steps.length - 1; i >= 0 && steps[i].direction === current.direction; i--) seen.add(steps[i].key);
  const open = (n: WaitNode) => {
    const store = useSandglassStore.getState();
    if (n.kind === 'task') store.openTaskDialog({ taskId: n.item.id, origin: origin(n.key) });
    else if (n.project) store.openDeliverable(n.project.id, n.item.id, origin(n.key));
  };
  function object(n: WaitNode, child = false) {
    const status = n.kind === 'task' ? n.item.boardStatus : n.item.status;
    const label = n.kind === 'task' ? TASK_BOARD_LABEL[n.item.boardStatus] : DELIVERABLE_STATUS_LABEL[n.item.status];
    const reason = n.kind === 'deliverable' && status === 'rework' &&
      (activity.find(e => e.projectId === n.project?.id && e.objectId === n.item.id &&
        e.action === 'reject' && e.statusIndex === n.item.statusHistory.length - 1)?.note ?? n.item.outcomeNote);
    const cycle = child && seen.has(n.key);
    const canFollow = n.kind === 'task' && !n.item.done && (n.item.waitingFor || n.item.waitingOn);
    return <div key={n.key} className="sg-l1 min-w-0 px-3 py-2">
      <button type="button" data-trace-source={n.key === traceSource || undefined} className="group block w-full text-left" onClick={() => open(n)} aria-label={t('打开原件：') + n.item.title}>
        <span className="flex items-center gap-2 text-[11px] text-[var(--ink-secondary)]">
          <span className="min-w-0 flex-1 truncate" title={n.project?.title}>{n.project?.title ?? t('独立任务')} · {n.kind === 'task' ? t('任务') : t('交付物')}</span>
          <span className="inline-flex shrink-0 items-center gap-1"><StatusMark status={status} size={12}/>{label}</span>
        </span>
        <span className="mt-1 flex items-center gap-2 font-semibold group-hover:text-[var(--accent-ink)]">
          <span className="min-w-0 [overflow-wrap:anywhere]">{n.item.title}</span><ArrowUpRight size={13} className="shrink-0"/>
        </span>
      </button>
      {reason && <p className="mt-1 line-clamp-2 text-[var(--danger)] [overflow-wrap:anywhere]" title={reason}>{reason}</p>}
      {cycle ? <p className="mt-1 flex items-center gap-1 text-[var(--warning)]"><RotateCcw size={12}/>{t('循环等待，已回到此项')}</p> :
        <div className="flex flex-wrap items-center gap-x-4 empty:hidden">
          {advance && child && !reverse && canFollow && <button type="button" className="sg-link pt-1.5" onClick={() => advance(waitStep(n.item))}>{t('继续查它在等什么')}</button>}
          {advance && (child || !reverse) && n.waiters.length > 0 && <button type="button" className="sg-link flex items-center gap-1 pt-1.5"
            aria-label={t('谁在等它：') + n.item.title} onClick={() => advance({ key: n.key, direction: 'impact' })}>
            <GitFork size={12}/>{t('谁在等它 ·')} {n.waiters.length}</button>}
        </div>}
    </div>;
  }
  if (!node) return <p role="status">{t('原对象已移除或项目已归档')}</p>;
  const task = node.kind === 'task' ? node.item : undefined;
  const lost = task?.waitingOn || (current.targetKey && !nodes.has(current.targetKey));
  const resumed = task && !task.done && !task.waitingFor && !task.waitingOn && release?.ids.includes(task.id);
  return <section aria-label={t('等待路径')} className="mx-auto w-full max-w-[480px] space-y-1.5 text-xs text-[var(--ink-primary)]">
    {(!attached || steps.length > 1) && object(node)}
    {reverse ? <>
      <div className="flex items-center justify-center gap-1 text-[var(--accent-ink)]"><ArrowUp size={14}/>{t('在等它 ·')} {node.waiters.length}</div>
      {!node.waiters.length && <p role="status" className="text-center text-[var(--ink-secondary)]">{t('当前没有任务在等它')}</p>}
      <div className={summary ? 'sg-impact-grid' : 'space-y-1.5'}>{node.waiters.map(n => object(n, true))}</div>
    </> : node.target ? <>
      <div className="flex items-center justify-center gap-1 text-[var(--ink-muted)]"><ArrowDown size={14}/>{t('在等')}</div>
      {object(node.target, true)}
    </> : task && <div className="sg-l1 p-3 [overflow-wrap:anywhere]" role="status">
      {task.done ? t('任务已完成') : task.waitingOn || task.waitingFor ? <>
        <p>{lost ? t('原对象已失效') : t('文字等待')} · {task.waitingFor || t('未找到原对象')}</p>
        <button type="button" className="sg-link mt-1" data-trace-source={attached && steps.length === 1 && node.key === traceSource || undefined} onClick={() => open(node)}>{t('编辑等待关系')}</button>
      </> : resumed ? t('现在可继续，原排期保留') : t('当前没有等待项')}
    </div>}
  </section>;
}
