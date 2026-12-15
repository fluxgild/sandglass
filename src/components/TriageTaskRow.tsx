import type { ReactNode } from 'react';
import { Scissors } from 'lucide-react';
import type { Task } from '../domain/types';
import { useSandglassStore } from '../store/useSandglassStore';

import { t } from '../i18n';
export function TriageTaskRow({ task, reason, overdue, children }: { task: Task; reason: ReactNode; overdue?: boolean; children: ReactNode }) {
  const openTaskDialog = useSandglassStore((s) => s.openTaskDialog);
  const toggleTaskDone = useSandglassStore((s) => s.toggleTaskDone);
  return (
    <div className="sg-row flex flex-wrap items-center gap-x-2 gap-y-1 py-2">
      <button type="button" onClick={() => void toggleTaskDone(task.id)} aria-label={t('已经做完：{0}', [task.title])} title={t('其实已经做完了')}
        className="h-4 w-4 shrink-0 rounded-[var(--radius-sm)] border-[1.5px] hover:bg-[var(--accent-soft)]" style={{ borderColor: overdue ? 'var(--danger)' : 'var(--hairline-strong)' }} />
      <button type="button" onClick={() => openTaskDialog({ taskId: task.id })} className="min-w-0 flex-1 truncate text-left text-[12.5px] hover:text-[var(--accent-ink)]">{task.title}</button>
      <span className="font-mono-num text-[11px]" style={{ color: overdue ? 'var(--danger)' : 'var(--ink-muted)' }}>{reason}</span>
      <div className="flex w-full shrink-0 flex-wrap items-center gap-1 pl-6 sm:w-auto sm:pl-0">{children}</div>
      {!task.waitingFor && task.deferCount >= 3 && <button type="button" onClick={() => openTaskDialog({ taskId: task.id })} className="flex w-full items-center gap-1 pl-6 text-left text-[11px] text-[var(--warning)]">
        <Scissors size={11} />{t('已经顺延 {0} 次，可能太大了：拆成几个 10 分钟能开始的子步骤', [task.deferCount])}
      </button>}
    </div>
  );
}
