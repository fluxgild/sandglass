import type { CompletedFocus, Project, Task, TimerSnapshot } from './types';

import { t as _t } from '../i18n';
export function focusRoundProjectId(round: Pick<TimerSnapshot, 'taskId' | 'taskAtStart'>, tasks: Task[]): string | null {
  if (!round.taskId) return null;
  // 旧轮次没有启动快照。快照里的空项目表示开始时未归属项目。
  const task = round.taskAtStart ?? tasks.find(t => t.id === round.taskId);
  return task?.projectId ?? null;
}

export function focusFeedbackContext(round: CompletedFocus | null, next: Task | null, tasks: Task[], projects: Project[]) {
  if (!round) return { nextChanged: false, finishedProjectLabel: null };
  const previousProjectId = focusRoundProjectId(round, tasks);
  const projectChanged = previousProjectId !== (next?.projectId ?? null);
  const nextChanged = projectChanged || round.taskId !== (next?.id ?? null);
  if (!projectChanged) return { nextChanged, finishedProjectLabel: null };
  const finishedProjectLabel = previousProjectId ? projects.find(p => p.id === previousProjectId)?.title ?? null
    : round.taskId ? _t('未归属项目') : _t('自由专注');
  return { nextChanged, finishedProjectLabel };
}
