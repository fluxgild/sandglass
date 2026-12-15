import type { Deliverable, Project, Task } from './types';

import { t as _t } from '../i18n';
type Kind = NonNullable<Task['waitingOn']>['kind'];
export type TraceStep = { key: string; direction: 'wait' | 'impact'; targetKey?: string };
export type WaitNode = {
  key: string; project: Project | undefined; waiters: WaitNode[]; target?: WaitNode;
} & ({ kind: 'task'; item: Task } | { kind: 'deliverable'; item: Deliverable });

export const waitKey = (kind: Kind, projectId: string | null, id: string) => JSON.stringify([kind, projectId, id]);
export const taskWaitKey = (task: Task) => waitKey('task', task.projectId, task.id);

// 删除或归档会把等待降为文字，仅在本次追查中保留原目标，避免把历史文字猜成断链。
export function waitStep(task: Task): TraceStep {
  const on = task.waitingOn;
  return { key: taskWaitKey(task), direction: 'wait', targetKey: on ? waitKey(on.kind, on.projectId, on.id) : undefined };
}

/** 只索引明确的等待。项目、任务与交付物可同名，甚至可用同一个本地 ID。 */
export function indexWaits(projects: Project[], tasks: Task[]) {
  const live = new Map(projects.filter(p => p.status !== 'done').map(p => [p.id, p]));
  const nodes = new Map<string, WaitNode>();
  for (const project of live.values()) for (const item of project.deliverables) {
    const key = waitKey('deliverable', project.id, item.id);
    nodes.set(key, { kind: 'deliverable', key, project, item, waiters: [] });
  }
  for (const item of tasks) {
    const project = item.projectId ? live.get(item.projectId) : undefined;
    if (item.projectId && !project) continue;
    const key = taskWaitKey(item);
    if (!nodes.has(key)) nodes.set(key, { kind: 'task', key, project, item, waiters: [] });
  }
  for (const node of nodes.values()) {
    if (node.kind !== 'task' || node.item.done) continue;
    const on = node.item.waitingOn;
    if (!on) continue;
    const target = nodes.get(waitKey(on.kind, on.projectId, on.id));
    if (!target || (target.kind === 'task' ? target.item.done : target.item.status === 'delivered')) continue;
    node.target = target;
    target.waiters.push(node);
  }
  return nodes;
}

export interface WaitCandidate {
  kind: Kind;
  id: string;
  projectId: string;
  title: string;
  projectTitle: string;
  status: string;
  done: boolean;
}

/** 自己和所有直接或间接等自己的任务都不能再作为等待对象。 */
export function blockedWaitTargets(tasks: Task[], id: string) {
  const children = new Map<string, string[]>();
  for (const t of tasks) {
    if (t.waitingOn?.kind !== 'task') continue;
    const parent = t.waitingOn.id;
    const list = children.get(parent);
    if (list) list.push(t.id);
    else children.set(parent, [t.id]);
  }
  const ids = new Set([id]);
  for (const key of ids) for (const child of children.get(key) ?? []) ids.add(child);
  return ids;
}

export function waitCandidates(tasks: Task[], projects: Project[], currentProjectId: string | null, query: string, taskId?: string | null): WaitCandidate[] {
  const blocked = taskId ? blockedWaitTargets(tasks, taskId) : null;
  const needle = query.trim().toLowerCase();
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    if (task.done || !task.projectId || blocked?.has(task.id)) continue;
    const group = groups.get(task.projectId);
    if (group) group.push(task);
    else groups.set(task.projectId, [task]);
  }
  return projects.filter(p => p.status !== 'done')
    .sort((a, b) => Number(b.id === currentProjectId) - Number(a.id === currentProjectId) || b.updatedAt - a.updatedAt)
    .flatMap(p => {
      const common = { projectId: p.id, projectTitle: p.title, done: false };
      return [
        ...(groups.get(p.id) ?? []).map(t => ({ ...common, kind: 'task' as const, id: t.id, title: t.title, status: t.boardStatus })),
        ...p.deliverables.filter(d => d.status !== 'delivered').map(d => ({ ...common, kind: 'deliverable' as const, id: d.id, title: d.title, status: d.status })),
      ];
    }).filter(row => row.title.toLowerCase().includes(needle));
}

export function waitTarget(on: Task['waitingOn'], tasks: Task[], projects: Project[]) {
  if (!on || (on.kind !== 'task' && on.kind !== 'deliverable')) return null;
  const p = projects.find(p => p.id === on.projectId);
  if (!p) return null;
  const target = on.kind === 'task' ? tasks.find(t => t.id === on.id && t.projectId === p.id) : p.deliverables.find(d => d.id === on.id);
  if (!target) return null;
  return { title: target.title, projectTitle: p.title, projectId: p.id, done: 'done' in target ? target.done : target.status === 'delivered' };
}

/** 保存草稿和恢复快照时，以当前对象校准关联。目标消失或归档时保留文字。 */
export function currentWaitFields(on: Task['waitingOn'], tasks: Task[], projects: Project[]): Partial<Pick<Task, 'waitingOn' | 'waitingFor' | 'followUpDate'>> {
  if (!on) return {};
  const projectId = on.kind === 'task' ? tasks.find(t => t.id === on.id)?.projectId : on.projectId;
  if (!projectId || !projects.some(p => p.id === projectId && p.status !== 'done')) return { waitingOn: null };
  const link = { ...on, projectId };
  const target = waitTarget(link, tasks, projects);
  if (!target) return { waitingOn: null };
  if (target.done) return { waitingOn: null, waitingFor: null, followUpDate: null };
  return { waitingOn: link, waitingFor: target.title };
}

function linkedTasks(kind: Kind, id: string, tasks: Task[], projectId?: string): Task[] {
  return tasks.filter(t => t.waitingOn?.kind === kind && t.waitingOn.id === id && (!projectId || t.waitingOn.projectId === projectId));
}

export function waitersOf(kind: Kind, id: string, tasks: Task[], projectId?: string): Task[] {
  return linkedTasks(kind, id, tasks, projectId).filter(t => !t.done);
}

export function releaseWaiters(kind: Kind, id: string, tasks: Task[], projectId?: string): Task[] {
  return linkedTasks(kind, id, tasks, projectId).map(t => ({ ...t, waitingOn: null, waitingFor: null, followUpDate: null }));
}

export function orphanWaiters(kind: Kind, id: string, tasks: Task[], projectId?: string) {
  return linkedTasks(kind, id, tasks, projectId).map(t => ({ id: t.id, waitingFor: t.waitingFor ?? '', waitingOn: null }));
}

export function patchWaiters(tasks: Task[], patches: Array<Partial<Task> & { id: string }>, now = Date.now()): Task[] {
  if (!patches.length) return tasks;
  const byId = new Map(patches.map(p => [p.id, p]));
  return tasks.map(t => byId.has(t.id) ? { ...t, ...byId.get(t.id), updatedAt: now } : t);
}

export function releasedMessage(title: string, event: string, released: Task[]) {
  if (!released.length) return null;
  return `「${title}」${event}，${released.length === 1 ? released[0].title + _t(' 可以开始了') : released.length + _t(' 项不用再等了')}`;
}
