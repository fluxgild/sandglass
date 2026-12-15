import { StatusMark } from '../../components/StatusMark';
import { TASK_BOARD_LABEL, type Task } from '../../domain/types';
import { useSandglassStore } from '../../store/useSandglassStore';

import { t } from '../../i18n';
export function TaskCheck({ task }: { task: Task }) {
  return <button type="button" role="checkbox" aria-checked={task.done} aria-label={task.title}
    className="flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)]"
    title={TASK_BOARD_LABEL[task.boardStatus] + (task.done ? t(' · 取消完成') : t(' · 标为完成'))}
    onClick={() => void useSandglassStore.getState().toggleTaskDone(task.id)}>
    <StatusMark status={task.done ? 'done' : task.boardStatus} size={15} />
  </button>;
}
