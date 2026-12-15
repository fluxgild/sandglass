import type { Deliverable, Project, Task } from './types';

/** 重复任务会生成下一期，不参与完成比例，但仍可能在等。 */
import { t as _t } from '../i18n';
export const countsForProgress = (task: Task) => task.recurrence === 'none';

export function taskRatio(tasks: Task[]) {
  const list = tasks.filter(countsForProgress);
  return list.length ? list.filter(t => t.done).length + '/' + list.length : '—';
}

export function waitsForRework(task: Task, projects: Project[]) {
  const on = task.waitingOn;
  return !task.done && !!task.waitingFor && on?.kind === 'deliverable' &&
    !!projects.find(p => p.id === on.projectId && p.status !== 'done')
      ?.deliverables.some(d => d.id === on.id && d.status === 'rework');
}

function counts() {
  return { done: 0, total: 0, delivered: 0, deliveries: 0, review: 0, rework: 0, waiting: 0, blocked: 0 };
}

export type WorkCounts = ReturnType<typeof counts>;
export type ProjectWork = ReturnType<typeof projectWork>;

/** 阶段、任务和交付分别统计。等待方只统计在自己的项目，关联或共用材料不会传递阻塞。 */
export function projectWork(project: Project, tasks: Task[], projects: Project[]) {
  const all = counts();
  const phases = new Map(project.milestones.map(m => [m.id, { ...counts(), items: [] as Deliverable[] }]));
  const deliveries = new Map<string, Task[]>();
  const blocked = new Set<string>();
  const seen = new Set<string>();
  for (const d of project.deliverables) {
    const phase = phases.get(d.milestoneId ?? '');
    phase?.items.push(d);
    deliveries.set(d.id, []);
    for (const row of [all, phase]) {
      if (!row) continue;
      row.deliveries++;
      if (d.status === 'delivered') row.delivered++;
      if (d.status === 'review') row.review++;
      if (d.status === 'rework') row.rework++;
    }
  }
  for (const t of tasks) {
    if (t.projectId !== project.id || seen.has(t.id)) continue;
    seen.add(t.id);
    if (t.deliverableId) deliveries.get(t.deliverableId)?.push(t);
    const stuck = waitsForRework(t, projects);
    if (stuck) blocked.add(t.id);
    for (const row of [all, phases.get(t.milestoneId ?? '')]) {
      if (!row) continue;
      if (countsForProgress(t)) {
        row.total++;
        if (t.done) row.done++;
      }
      if (stuck) row.blocked++;
      else if (!t.done && t.waitingFor) row.waiting++;
    }
  }
  return { ...all, phases, deliveriesById: deliveries, blockedIds: blocked,
    closed: project.milestones.filter(m => m.done).length };
}

/** 只有任务或交付物提供了完成依据时才提示收尾；不会写入任何状态。 */
export function nextStep(row: WorkCounts) {
  if (row.rework) return '需返工';
  if (row.review) return '待验收';
  if (row.done < row.total || row.waiting || row.blocked) return '';
  if (row.delivered < row.deliveries) return row.total ? _t('未交付') : '';
  return row.total || row.deliveries ? '待收尾' : '';
}
