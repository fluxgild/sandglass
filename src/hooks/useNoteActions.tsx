import { useLayoutEffect, useRef, useState } from 'react';
import { CircleCheck, Undo2 } from 'lucide-react';
import { todoLine, type NoteConversion } from '../domain/noteLinks';
import { resolveNoteRef } from '../domain/noteRefs';
import type { NoteItem, NoteRef, Project, Task } from '../domain/types';
import type { NavigationOrigin } from '../store/types';
import { useSandglassStore } from '../store/useSandglassStore';

import { t } from '../i18n';
export function useNoteActions(note: NoteItem, project: Project | undefined, tasks: Task[], origin: NavigationOrigin, rowId: (offset: number, converted: boolean) => string) {
  const [last, setLast] = useState<NoteConversion | null>(null);
  const focusRow = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (focusRow.current === null) return;
    document.getElementById(rowId(focusRow.current, !!last))?.focus({ preventScroll: true });
    focusRow.current = null;
  });

  function open(ref: NoteRef, sourceId: string) {
    const store = useSandglassStore.getState();
    const from = { ...origin };
    if (origin.noteReturn) from.noteReturn = { ...origin.noteReturn, sourceId };
    if (origin.projectTarget?.kind === 'tab') from.projectTarget = { ...origin.projectTarget, sourceId };
    if (ref.kind === 'task') store.openTaskDialog({ taskId: ref.id, origin: from });
    else if (project && ref.kind === 'deliverable') store.openDeliverable(project.id, ref.id, from);
    else if (project) store.openProject(project.id, ref.id, 'milestones', from);
  }

  function convert(offset: number) {
    const result = useSandglassStore.getState().convertNoteTodo(note, offset);
    if (!result) return;
    focusRow.current = offset;
    setLast(result);
  }

  function undo() {
    const store = useSandglassStore.getState();
    if (last && store.undoNoteConversion(last)) focusRow.current = last.offset;
    else store.showToast(t('任务或原文已有变化，已保留当前内容'));
    setLast(null);
  }

  const phase = last?.task.milestoneId && resolveNoteRef({ kind: 'milestone', id: last.task.milestoneId }, project, tasks);
  const notice = last && tasks.includes(last.task) && todoLine(note.content, last.offset)?.line === last.converted && (
    <div role="status" className="mt-2 flex items-center gap-1.5 border-t border-[var(--hairline)] pt-2 text-[11.5px] text-[var(--ink-muted)]">
      <CircleCheck size={14} className="shrink-0 text-[var(--success)]" />
      <span className="truncate">{t('已转到')} {project?.title ?? t('临时待办')}{phase && ' › ' + phase.label}</span>
      <button type="button" className="sg-link flex shrink-0 items-center gap-1 px-1 py-1" onClick={undo}>
        <Undo2 size={13} />{t('撤销')}
      </button>
    </div>
  );
  return { open, convert, notice };
}
