import { daysFromToday, isoDateOfTs } from '../utils/date';
import { projectHeaderStatus } from './pageStatus';
import { phaseOverdueDays } from './phase';
import { needsFollowUp, archivedProjectIds, inArchivedProject, onHomeTracks } from './projectStatus';
import type { ProjectHealthItem } from './telemetry';
import type { Deliverable, Project, Task } from './types';

import { t as _t } from '../i18n';
export type AttentionKind = 'rework' | 'phase_overdue' | 'deliverable_overdue' | 'blocked' | 'deliverable_due' | 'review' | 'stale';
export interface AttentionReason {
  kind: AttentionKind;
  tone: 'danger' | 'warning' | 'accent';
  head: string;
  tail: string;
  milestoneId?: string;
  deliverableId?: string;
  urgency: number;
}
export interface AttentionItem {
  health: ProjectHealthItem;
  reasons: AttentionReason[];
}

const priority: Record<AttentionKind, number> = {
  rework: 0, phase_overdue: 1, deliverable_overdue: 2, blocked: 3, deliverable_due: 4, review: 5, stale: 6,
};

function compareReasons(a: AttentionReason, b: AttentionReason) {
  return priority[a.kind] - priority[b.kind] || b.urgency - a.urgency;
}

export function dueLabel(daysLeft: number): string {
  return [_t('今天到期'), _t('明天到期'), _t('后天到期')][daysLeft] ?? _t('{0} 天后到期', [daysLeft]);
}

export function computeAttention(health: ProjectHealthItem[], tasks: Task[], today: string, lookaheadDays: number): AttentionItem[] {
  const items: AttentionItem[] = [];
  for (const item of health) {
    const { project } = item;
    if (!onHomeTracks(project.status)) continue;
    const reasons: AttentionReason[] = [];
    const projectTasks = tasks.filter((t) => t.projectId === project.id);
    project.milestones.forEach((ms, index) => {
      const days = phaseOverdueDays(ms, today);
      if (!days) return;
      const pending = projectTasks.filter((t) => t.milestoneId === ms.id && !t.done).length;
      reasons.push({
        kind: 'phase_overdue', milestoneId: ms.id, urgency: days, tone: 'danger',
        head: _t('第 {0} 阶段超期 {1} 天', [index + 1, days]),
        tail: pending ? _t('，还有 {0} 项没做完', [pending]) : _t('，任务都做完了，可以收尾'),
      });
    });

    for (const d of project.deliverables) {
      if (d.status === 'delivered') continue;
      const title = _t('交付「{0}」', [d.title]);
      if (d.status === 'rework') {
        const days = d.targetDate ? daysFromToday(d.targetDate, today) : null;
        const due = days === null ? '' : ' · ' + (days < 0 ? _t('已过 {0} 天', [-days]) : dueLabel(days));
        reasons.push({ kind: 'rework', deliverableId: d.id, head: title + '需返工' + due, tail: '',
          tone: 'danger', urgency: days === null ? 0 : -days });
        continue;
      }
      if (d.status === 'review') {
        reasons.push({ kind: 'review', deliverableId: d.id, head: title + '待验收', tail: '', tone: 'accent', urgency: 0 });
        continue;
      }
      if (!d.targetDate) continue;
      const days = daysFromToday(d.targetDate, today);
      if (days > lookaheadDays) continue;
      const pending = projectTasks.filter((t) => t.deliverableId === d.id && !t.done).length;
      reasons.push({
        kind: days < 0 ? 'deliverable_overdue' : 'deliverable_due', deliverableId: d.id,
        tone: days < 0 ? 'danger' : 'warning', urgency: -days,
        head: title + (days < 0 ? _t('已过 {0} 天', [-days]) : dueLabel(days)),
        tail: pending ? _t('，还有 {0} 项任务没做完', [pending]) : '',
      });
    }
    if (project.status === 'blocked' && (!project.blockedFollowUpDate || needsFollowUp(project.blockedFollowUpDate, today))) {
      const follow = !!project.blockedFollowUpDate;
      reasons.push({ kind: 'blocked', head: follow ? _t('待跟进') : _t('阻塞'), tail: '：' + (project.blockedReason || _t('还没写原因')), tone: follow ? 'warning' : 'danger', urgency: 0 });
    }
    if (item.stagnant) {
      reasons.push({
        kind: 'stale', head: _t('{0} 天没动', [item.daysSinceActivity]), tone: 'warning', urgency: item.daysSinceActivity,
        tail: project.resumeNote ? _t('，上次停在：') + project.resumeNote : '',
      });
    }
    if (reasons.length) items.push({ health: item, reasons: reasons.sort(compareReasons) });
  }
  return items.sort((a, b) => compareReasons(a.reasons[0], b.reasons[0]));
}

export function todayPickCount(tasks: Task[], projects: Project[], today: string): { done: number; total: number } {
  const archived = archivedProjectIds(projects);
  let done = 0;
  let total = 0;
  for (const t of tasks) {
    if (!t.isFocus || t.personalTodoLane || inArchivedProject(t, archived)) continue;
    if (t.done) {
      if (t.completedAt === null || isoDateOfTs(t.completedAt) !== today) continue;
      done++;
    }
    total++;
  }
  return { done, total };
}

type FocusDeliveryLine =
  | { kind: 'deliverable'; deliverable: Deliverable; when: string; tone: AttentionReason['tone'] | 'muted'; acceptance: { delivered: number; total: number } | null }
  | { kind: 'phase'; text: string }
  | null;

export function focusDeliveryLine(project: Project | null, task: Task | null, today: string, lookaheadDays: number): FocusDeliveryLine {
  if (!project) return null;
  const current = project.milestones.find((ms) => !ms.done);
  let deliverable = project.deliverables.find((d) => d.id === task?.deliverableId && d.status !== 'delivered');
  if (!deliverable && current) {
    for (const d of project.deliverables) {
      if (d.milestoneId !== current.id || d.status === 'delivered' || !d.targetDate) continue;
      if (!deliverable?.targetDate || d.targetDate < deliverable.targetDate) deliverable = d;
    }
  }
  if (!deliverable) {
    const text = projectHeaderStatus(project, today);
    return text ? { kind: 'phase', text } : null;
  }

  const milestoneId = deliverable.milestoneId ?? current?.id;
  const group = milestoneId ? project.deliverables.filter((d) => d.milestoneId === milestoneId) : [];
  const acceptance = group.length ? { delivered: group.filter((d) => d.status === 'delivered').length, total: group.length } : null;
  let when = '';
  let tone: AttentionReason['tone'] | 'muted' = 'muted';
  if (deliverable.status === 'rework') {
    when = '需返工';
    tone = 'danger';
  } else if (deliverable.status === 'review') {
    when = '待验收';
    tone = 'accent';
  } else if (deliverable.targetDate) {
    const days = daysFromToday(deliverable.targetDate, today);
    when = days < 0 ? _t('已过 {0} 天', [-days]) : dueLabel(days);
    if (days < 0) tone = 'danger';
    else if (days <= lookaheadDays) tone = 'warning';
  }
  return { kind: 'deliverable', deliverable, when, tone, acceptance };
}
