import { materialDirectory } from './delivery';
import { projectMaterials, type Material } from './deliverables';
import { waitStep, waitKey, type TraceStep } from './waiting';
import { phaseName } from './phase';
import { projectWork, type WorkCounts } from './workProgress';
import type { Deliverable, Milestone, Project, Task } from './types';

import { t as _t } from '../i18n';
export type MapLayout = 'down' | 'side' | 'outline' | 'across';
export type MapFilter = 'all' | 'review' | 'waiting' | 'blocked' | 'impact';
export type MapSignal = 'blocked' | 'review' | 'rework';
export type MapFocus = {
  signal?: MapSignal; key: string; steps: TraceStep[];
  back: { source: string; selector: string; left: number; top: number; zoom: number; layout: MapLayout };
};
export type PanoramaReturn = {
  focus?: MapFocus; traceSource?: string;
  layout: MapLayout; expanded: string[]; filteredOpen?: string[]; filter: MapFilter; query: string;
  zoom: number; left: number; top: number; source?: string;
  beforeSearch?: { left: number; top: number };
};

type Named = { key: string; title: string };
export type Leaf = Named & ({ kind: 'task'; task: Task; waiters: Task[]; blocked: boolean } | { kind: 'material'; material: Material; delivery: Deliverable; directory: string });
export type DeliveryBranch = Named & {
  kind: 'group'; delivery?: Deliverable; children: Leaf[]; waiters: Task[]; tasks: Task[]; blocked: number;
};
export type PhaseBranch = Named & {
  kind: 'phase'; phase?: Milestone; index: number; current: boolean; children: DeliveryBranch[];
  progress?: string;
  stats?: WorkCounts;
};
export type MapItem = PhaseBranch | DeliveryBranch | Leaf;
export const taskKey = (id: string) => 'task:' + id;
export const deliveryKey = (id: string) => 'delivery:' + id;

// 任务始终按自身阶段归组，跨阶段关联只保留交付物名称，不重复计算验收。
export function buildPanorama(project: Project, projects: Project[], tasks: Task[], work = projectWork(project, tasks, projects)) {
  const active = new Set(projects.filter(p => p.status !== 'done').map(p => p.id));
  const impacts = new Map<string, Task[]>();
  const seen = new Set<string>();
  const own: Task[] = [];
  for (const task of tasks) {
    if (seen.has(task.id)) continue;
    seen.add(task.id);
    if (task.projectId === project.id) own.push(task);
    const on = task.waitingOn;
    if (!on || task.done || on.projectId !== project.id || (task.projectId && !active.has(task.projectId))) continue;
    const key = on.kind === 'task' ? taskKey(on.id) : deliveryKey(on.id);
    if (!impacts.has(key)) impacts.set(key, []);
    impacts.get(key)!.push(task);
  }
  const current = project.status === 'done' ? -1 : project.milestones.findIndex(m => !m.done);
  const phases: PhaseBranch[] = project.milestones.map((phase, index) => ({
    kind: 'phase', key: 'phase:' + phase.id, title: phaseName(phase.title), index, phase,
    current: index === current, children: [], stats: work.phases.get(phase.id),
  }));
  const loose: PhaseBranch = { kind: 'phase', key: 'loose', title: _t('未分阶段'), index: -1, current: false, children: [] };
  const byPhase = new Map(phases.map(branch => [branch.phase!.id, branch]));
  const materials = new Map(projectMaterials(project).map(m => [m.id, m]));
  const groups = new Map<string, DeliveryBranch>();
  function group(parent: PhaseBranch, key: string, delivery?: Deliverable, title = delivery?.title ?? _t('未关联交付物')) {
    const branch: DeliveryBranch = {
      kind: 'group', key, title, delivery, tasks: [],
      children: [], waiters: impacts.get(key) ?? [], blocked: 0,
    };
    groups.set(key, branch);
    parent.children.push(branch);
    return branch;
  }
  for (const delivery of project.deliverables) {
    const parent = byPhase.get(delivery.milestoneId ?? '') ?? loose;
    const branch = group(parent, deliveryKey(delivery.id), delivery);
    const siblings = delivery.materialRefs.flatMap(ref => materials.get(ref.id) ?? []);
    for (const ref of delivery.materialRefs) {
      const m = materials.get(ref.id);
      if (m) branch.children.push({ kind: 'material', key: JSON.stringify([delivery.id, m.id]),
        title: m.name, material: { ...m, evidence: ref.evidence }, delivery, directory: materialDirectory(m, siblings) });
    }
  }
  for (const task of own) {
    const parent = byPhase.get(task.milestoneId ?? '') ?? loose;
    let branch = task.deliverableId ? groups.get(deliveryKey(task.deliverableId)) : undefined;
    if (!branch || (byPhase.get(branch.delivery?.milestoneId ?? '') ?? loose) !== parent) {
      const key = branch ? 'cross:' + JSON.stringify([parent.key, branch.key]) : 'free:' + parent.key;
      branch = groups.get(key) ?? group(parent, key, undefined, branch && _t('关联 · ') + branch.title);
    }
    branch.tasks.push(task);
    const key = taskKey(task.id);
    const blocked = work.blockedIds.has(task.id);
    if (blocked) branch.blocked++;
    branch.children.push({ kind: 'task', key, title: task.title, task, waiters: impacts.get(key) ?? [], blocked });
  }
  if (loose.children.length) phases.push(loose);
  for (const phase of phases) {
    const deliveries = phase.children.filter(g => g.delivery);
    if (deliveries.length) phase.progress = deliveries.filter(g => g.delivery?.status === 'delivered').length + '/' + deliveries.length;
  }
  return phases;
}

// 多个命中项逐个查看。状态变化后仍保留选中对象，直到用户退出聚焦。
export function focusChoices(phase: PhaseBranch, signal: MapSignal) {
  if (signal === 'blocked') return phase.children.flatMap(g => g.children.filter(l => l.kind === 'task' && l.blocked).map(l => l.key));
  return phase.children.filter(g => g.delivery?.status === signal).map(g => g.key);
}

export function focusBranch(phases: PhaseBranch[], key: string, projectId: string) {
  for (const phase of phases) for (const group of phase.children) {
    const leaf = group.children.find(l => l.kind === 'task' && l.key === key);
    if (group.key !== key && !leaf) continue;
    const branch = { ...group, children: leaf ? [leaf] : [] };
    const step: TraceStep | undefined = leaf?.kind === 'task' ? waitStep(leaf.task) :
      group.delivery && { key: waitKey('deliverable', projectId, group.delivery.id), direction: 'wait' };
    if (step) return { phase: { ...phase, children: [branch] }, source: phase, step, group };
  }
}

export function initialBranches(phases: PhaseBranch[]) {
  const phase = phases.find(p => p.current) ?? phases.find(p => p.children.length);
  const group = phase?.children.find(g => g.delivery?.status === 'review') ??
    phase?.children.find(g => g.delivery && g.delivery.status !== 'delivered') ?? phase?.children[0];
  return [phase?.key, group?.key].filter((key): key is string => !!key);
}

export const waiting = (t: Task) => !t.done && !!t.waitingFor;

export function filterPanorama(phases: PhaseBranch[], filter: MapFilter, search: string) {
  const query = search.trim().toLocaleLowerCase();
  if (!query && filter === 'all') return phases;
  const matches = (s: string) => s.toLocaleLowerCase().includes(query);
  return phases.flatMap(phase => {
    const children = phase.children.flatMap(group => {
      if (filter === 'review' && group.delivery?.status !== 'review') return [];
      const whole = matches(phase.title) || matches(group.title);
      const leaves = group.children.filter(leaf => {
        if (filter === 'waiting' && !(leaf.kind === 'task' && waiting(leaf.task))) return false;
        if (filter === 'blocked' && !(leaf.kind === 'task' && leaf.blocked)) return false;
        if (filter === 'impact' && !group.waiters.length && !(leaf.kind === 'task' && leaf.waiters.length)) return false;
        return whole || matches(leaf.title) || (leaf.kind === 'task' && matches(leaf.task.waitingFor ?? ''));
      });
      if (!leaves.length && (!whole || filter === 'waiting' || filter === 'blocked' || (filter === 'impact' && !group.waiters.length))) return [];
      return [{ ...group, children: leaves }];
    });
    return children.length || (filter === 'all' && matches(phase.title)) ? [{ ...phase, children }] : [];
  });
}
