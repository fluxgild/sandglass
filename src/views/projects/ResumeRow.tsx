import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, FileText, Package, Pencil, RotateCcw, SquareCheck } from 'lucide-react';
import { focusRoundProjectId } from '../../domain/focusRound';
import { captureResumeLinks, EMPTY_RESUME_LINKS, resumeTaskOf } from '../../domain/resume';
import { waitTarget } from '../../domain/waiting';
import type { Project } from '../../domain/types';
import { useSandglassStore } from '../../store/useSandglassStore';
import type { NavigationOrigin } from '../../store/types';
import { isImeKey } from '../../utils/ime';

import { t } from '../../i18n';
const isDateChange = ({ field }: { field: string }) => field === '截止日期' || field === '排期';
const row = 'flex min-h-9 min-w-0 gap-2 rounded-[var(--radius-md)] px-3 py-1.5 text-[12.5px]';

export function ResumeRow({ project, origin }: { project: Project; origin?: NavigationOrigin }) {
  const task = useSandglassStore(s => resumeTaskOf(project, s.tasks, true));
  const note = useSandglassStore(s => s.notes.find(n => n.id === project.resumeNoteId && n.projectId === project.id));
  const delivery = project.deliverables.find(d => d.id === project.resumeDeliverableId);
  const sessions = useSandglassStore(s => s.focusSessions);
  const since = useMemo(() => sessions.reduce((last, item) => !item.source && item.projectId === project.id ? Math.max(last, item.endedAt) : last, 0),
    [sessions, project.id]);
  const dateChange = useSandglassStore(s => since && task && s.activity.find(e => e.at > since && e.agent && e.projectId === project.id &&
    e.object === 'task' && e.objectId === task.id && e.changes.some(isDateChange)));
  const released = useSandglassStore(s => !!task && !task.waitingFor && !task.done && s.lastRelease?.ids.includes(task.id));
  const store = useSandglassStore.getState;
  const sourceId = (kind: string) => 'resume-' + project.id + '-' + kind;
  const source = (kind: string): NavigationOrigin => ({
    label: origin?.label ?? project.title,
    projectTarget: { ...(origin?.projectTarget?.kind === 'tab' ? origin.projectTarget : { kind: 'tab', tab: 'board', phase: 'all' }), sourceId: sourceId(kind) },
  });
  const [draft, setDraft] = useState<string | null>(null);
  const original = useRef<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const editing = draft !== null;

  useLayoutEffect(() => {
    const el = input.current;
    if (!el || !editing) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);

  if (project.status === 'done') return null;

  function beginEdit() {
    original.current = project.resumeNote;
    setDraft(project.resumeNote);
  }

  function finishEdit(value: string | null) {
    const before = original.current;
    original.current = null; // 回车或 Esc 已经处理过，随后的失焦不用再保存。
    setDraft(null);
    if (before === null || value === null) return;
    const resumeNote = value.trim();
    if (resumeNote === before) return;
    const s = store();
    // 关联计时器上正在做或选中的任务；它不在这个项目时，取这个项目最近专注过的任务。
    const current = { taskId: s.timer.taskId, projectId: focusRoundProjectId(s.timer, s.tasks) };
    const links = resumeNote ? captureResumeLinks(project, s, current) : EMPTY_RESUME_LINKS;
    void s.updateProject(project.id, { resumeNote, ...links });
  }

  if (editing) {
    return (
      <div className={`${row} items-start`} style={{ background: 'var(--bg-elevated)', border: '1px solid var(--accent)' }}>
        <RotateCcw size={13} className="mt-[3px] shrink-0 text-[var(--ink-muted)]" />
        <span className="mt-[3px] shrink-0 text-[var(--ink-muted)]">{t('上次停在：')}</span>
        <textarea
          ref={input}
          rows={1}
          maxLength={500}
          aria-label={t('停手现场')}
          placeholder={t('停在哪、结论是什么，下次回来先做什么')}
          className="max-h-[4.5em] min-w-0 flex-1 resize-none overflow-y-auto bg-transparent leading-relaxed text-[var(--ink-primary)] outline-none"
          value={draft}
          onChange={(e) => setDraft(e.target.value.replace(/\n/g, ' '))}
          onBlur={(e) => finishEdit(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (isImeKey(e.nativeEvent)) return;
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              finishEdit(null);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              finishEdit(e.currentTarget.value);
            }
          }}
        />
      </div>
    );
  }

  if (!project.resumeNote) {
    return (
      <button type="button" onClick={beginEdit}
        className={`${row} w-full items-center bg-transparent text-left text-[var(--ink-muted)] hover:bg-[var(--bg-hover)]`}
        style={{ border: '1px dashed var(--hairline-strong)' }}
      >
        <RotateCcw size={13} className="shrink-0" />
        <span className="truncate">{t('写一句停在哪，下次回来一眼看到')}</span>
      </button>
    );
  }

  const action = task?.waitingFor ? t('查看等待项') : released ? t('已解除等待，接着做') : t('接着做');
  const label = task?.waitingFor || task?.title;
  function resume() {
    if (!task || task.done) return;
    const state = store();
    if (task.waitingFor) {
      const on = task.waitingOn;
      const origin = source('resume');
      if (!on || !waitTarget(on, state.tasks, state.projects)) return state.openTaskDialog({ taskId: task.id, origin });
      if (on.kind === 'deliverable') return state.openDeliverable(on.projectId, on.id, origin);
      return state.openTaskDialog({ taskId: on.id, origin });
    }
    void state.startFocus(task.id, 'pomodoro');
    state.jumpTo('today');
  }

  return (
    <div className={`${row} flex-col gap-y-0`} style={{ background: 'var(--bg-elevated)', border: '1px solid var(--hairline)' }}>
      <div className="flex min-h-6 min-w-0 items-center gap-2">
        <RotateCcw size={13} className="shrink-0 text-[var(--ink-muted)]" />
        <span className="shrink-0 text-[var(--ink-muted)]">{t('上次停在：')}</span>
        <button type="button" className="min-w-0 truncate text-left text-[var(--ink-secondary)]" title={project.resumeNote} onClick={beginEdit}>
          {project.resumeNote}
        </button>
        <button type="button" title={t('编辑停手现场')} aria-label={t('编辑停手现场')} onClick={beginEdit}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--ink-muted)] hover:bg-[var(--bg-hover)]"
        >
          <Pencil size={12} />
        </button>
        {task && !task.done && (
          <button type="button" id={sourceId('resume')} title={`${action}：${label}`} aria-label={`${action}：${label}`}
            className="ml-auto flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-soft)]"
            onClick={resume}
          >
            {action}<span className="hidden max-w-[16rem] truncate lg:inline">：{label}</span>
            <ArrowRight size={12} />
          </button>
        )}
      </div>
      {(task || note || delivery) && (
        <div className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 pl-5 text-xs text-[var(--ink-secondary)]">
          {delivery?.status === 'rework' && <button type="button" className="sg-link shrink-0 text-[var(--danger)]"
            onClick={() => store().showTimeline({ projectId: project.id, cardId: delivery.id, rejected: true })}>{t('看返工原因')}</button>}
          {!!dateChange && <button type="button" className="sg-link truncate"
            onClick={() => store().showTimeline({ projectId: project.id, agentId: dateChange.id })}>
            {t('上次专注后 ·')} {dateChange.agent} {t('改了')}{dateChange.changes.find(isDateChange)?.field}
          </button>}
          {task && <button tabIndex={0} id={sourceId('task')} type="button" aria-label={t('任务：{0}', [task.title])} className={linkStyle}
            onClick={() => store().openTaskDialog({ taskId: task.id, origin: source('task') })}>
            <SquareCheck size={12} /><span className="truncate">{task.title}</span>
          </button>}
          {note && <button tabIndex={0} id={sourceId('note')} type="button" aria-label={t('笔记：{0}', [note.title])} className={linkStyle}
            onClick={() => store().openNote(note.id, source('note'))}>
            <FileText size={12} /><span className="truncate">{note.title}</span>
          </button>}
          {delivery && <button tabIndex={0} id={sourceId('delivery')} type="button" aria-label={t('交付物：{0}', [delivery.title])} className={linkStyle}
            onClick={() => store().openDeliverable(project.id, delivery.id, source('delivery'))}>
            <Package size={12} /><span className="truncate">{delivery.title}</span>
          </button>}
        </div>
      )}
    </div>
  );
}

const linkStyle = 'flex h-7 min-w-0 max-w-full items-center gap-1 hover:text-[var(--accent-ink)] [&>svg]:shrink-0';
