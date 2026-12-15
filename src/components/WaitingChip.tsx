import { needsFollowUp } from '../domain/projectStatus';
import { Clock3 } from 'lucide-react';
import { waitsForRework } from '../domain/workProgress';
import { useSandglassStore } from '../store/useSandglassStore';
import { StatusMark } from './StatusMark';
import type { Project, Task } from '../domain/types';

import { t } from '../i18n';
export function WaitingChip({ task, today, projects, currentProjectId }: { task: Task; today: string; projects?: Project[]; currentProjectId?: string | null }) {
  const all = useSandglassStore(s => projects ?? s.projects);
  if (!task.waitingFor || task.done) return null;
  const on = task.waitingOn;
  const blocked = waitsForRework(task, all);
  const project = on && currentProjectId !== undefined && on.projectId !== currentProjectId && all.find(p => p.id === on.projectId);
  const due = needsFollowUp(task.followUpDate, today);
  return <span className="sg-chip max-w-full" title={task.waitingFor} style={{
    color: blocked ? 'var(--danger)' : due ? 'var(--warning)' : 'var(--ink-muted)',
    background: blocked ? 'var(--danger-soft)' : due ? 'var(--warning-soft)' : 'var(--badge-bg)',
  }}>{blocked ? <StatusMark status="blocked" size={12} /> : <Clock3 size={11} className="shrink-0" />}
    <span className="min-w-0 truncate">{blocked ? t('受阻 · 等返工 · ') : t('等 · ')}{task.waitingFor}{project && ' · ' + project.title}</span>
    {task.followUpDate && <span className="shrink-0">{task.followUpDate.slice(5)} {due ? t('待跟进') : t('再问')}</span>}
  </span>;
}
