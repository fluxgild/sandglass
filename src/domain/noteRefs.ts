import type { NoteItem, NoteRef, Project, Task } from './types';
import { phaseCode, phaseName } from './phase';

import { t as _t } from '../i18n';
export interface ResolvedNoteRef {
  ref: NoteRef;
  label: string;
}

/** 把关联解析成可展示的文字；目标已被删除或不属于该项目时返回 null（展示时直接忽略） */
export function resolveNoteRef(ref: NoteRef, project: Project | undefined, tasks: Task[], syncTodo = false): ResolvedNoteRef | null {
  if (ref.kind === 'task') {
    // 未归属项目的笔记可以生成临时待办。归入项目后仍用原 ID 找到它。
    const task = tasks.find(t => t.id === ref.id && (syncTodo || !project || t.projectId === project.id));
    return task ? { ref, label: task.title } : null;
  }
  if (!project) return null;
  if (ref.kind === 'milestone') {
    const idx = project.milestones.findIndex((m) => m.id === ref.id);
    return idx < 0 ? null : { ref, label: `${phaseCode(idx)} · ${phaseName(project.milestones[idx].title)}` };
  }
  if (ref.kind === 'deliverable') {
    const d = project.deliverables.find((x) => x.id === ref.id);
    return d ? { ref, label: d.title } : null;
  }
  return null;
}

export const sameRef = (a: NoteRef, b: NoteRef) => a.kind === b.kind && a.id === b.id;

/** 直接关联到某个任务 / 交付物 / 阶段的笔记 */
export function notesLinkedTo(notes: NoteItem[], ref: NoteRef): NoteItem[] {
  return notes.filter((n) => n.refs.some((r) => sameRef(r, ref)));
}

/**
 * 某个阶段的「相关笔记」：直接关联到该阶段，或关联到该阶段下的交付物 / 任务。
 * 按最近编辑排序。
 */
export function notesForPhase(notes: NoteItem[], project: Project, tasks: Task[], milestoneId: string): NoteItem[] {
  const deliverableIds = new Set(project.deliverables.filter((d) => d.milestoneId === milestoneId).map((d) => d.id));
  const taskIds = new Set(tasks.filter((t) => t.projectId === project.id && t.milestoneId === milestoneId).map((t) => t.id));
  return notes
    .filter(
      (n) =>
        n.projectId === project.id &&
        n.refs.some(
          (r) =>
            (r.kind === 'milestone' && r.id === milestoneId) ||
            (r.kind === 'deliverable' && deliverableIds.has(r.id)) ||
            (r.kind === 'task' && taskIds.has(r.id)),
        ),
    )
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** 标题下的关联选择和正文 @ 共用同一组候选与排序。 */
export function noteRefGroups(project: Project, tasks: Task[], query: string) {
  const q = query.trim().toLowerCase();
  const match = (text: string) => !q || text.toLowerCase().includes(q);
  const phaseOptions = project.milestones
    .map((m, idx) => ({ ref: { kind: 'milestone', id: m.id } as NoteRef, label: `${phaseCode(idx)} · ${phaseName(m.title)}`, done: m.done }))
    .filter((o) => match(o.label));
  const deliverableOptions = project.deliverables
    .map((d) => ({ ref: { kind: 'deliverable', id: d.id } as NoteRef, label: d.title, done: d.status === 'delivered' }))
    .filter((o) => match(o.label));
  const taskOptions = tasks
    .filter((t) => t.projectId === project.id)
    .sort((a, b) => Number(a.done) - Number(b.done) || b.updatedAt - a.updatedAt)
    .map((t) => ({ ref: { kind: 'task', id: t.id } as NoteRef, label: t.title, done: t.done }))
    .filter((o) => match(o.label));

  return [
    { title: _t('阶段'), items: phaseOptions },
    { title: _t('交付物'), items: deliverableOptions },
    { title: _t('任务'), items: taskOptions },
  ];
}
