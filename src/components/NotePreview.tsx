import { createContext, useContext } from 'react';
import { useNoteActions } from '../hooks/useNoteActions';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import rehypeSanitize from 'rehype-sanitize';
import { ArrowUpRight, Flag, ListPlus, Package, Square, SquareCheck } from 'lucide-react';
import { parseNoteLink, todoLine } from '../domain/noteLinks';
import { resolveNoteRef } from '../domain/noteRefs';
import { TASK_BOARD_LABEL, type NoteItem, type NoteRef, type Project, type Task } from '../domain/types';
import { useSessionScroll } from '../hooks/useSessionState';
import type { NavigationOrigin } from '../store/types';
import { useSandglassStore } from '../store/useSandglassStore';

import { t as _t } from '../i18n';
interface PreviewContext {
  note: NoteItem;
  project?: Project;
  tasks: Task[];
  open: (ref: NoteRef, sourceId: string) => void;
  convert: (offset: number) => void;
  edit?: (patch: Partial<NoteItem>) => void;
}
const Preview = createContext<PreviewContext>(null!);

const components: Components = {
  a: function InlineLink({ node, href, children, ...props }) {
    const { project, tasks, open } = useContext(Preview);
    const ref = parseNoteLink(href);
    if (!ref) return <a {...props} href={href}>{children}</a>;
    const target = resolveNoteRef(ref, project, tasks, props.title === 'sg:todo');
    if (!target) return <>{children}</>;
    const Icon = ref.kind === 'task' ? SquareCheck : ref.kind === 'deliverable' ? Package : Flag;
    const id = 'note-link-' + node?.position?.start.offset;
    return (
      <button type="button" id={id} className="sg-note-link" onClick={() => open(ref, id)}>
        <Icon size={13} className="mr-1 inline align-[-1px]" />{target.label}
      </button>
    );
  },
  li: function Todo({ node, children, ...props }) {
    const { note, project, tasks, edit, convert, open } = useContext(Preview);
    const offset = node?.position?.start.offset;
    if (offset == null || !props.className?.includes('task-list-item')) {
      return <li {...props}>{children}</li>;
    }
    const row = todoLine(note.content, offset);
    const multiline = node?.position?.start.line !== node?.position?.end.line;
    if (!row || (multiline && !row.syncTodo)) return <li {...props}>{children}</li>;
    const task = row.syncTodo && tasks.find((t) => t.id === row.taskId);
    const checked = task ? task.done : row.checked;
    const Icon = checked ? SquareCheck : Square;
    const id = 'note-link-' + offset;
    function toggle() {
      if (task) void useSandglassStore.getState().toggleTaskDone(task.id);
      else if (edit) {
        const index = offset! + row!.line.indexOf('[') + 1;
        edit({ content: note.content.slice(0, index) + (checked ? ' ' : 'x') + note.content.slice(index + 1) });
      }
    }
    return (
      <li className="sg-note-todo" data-done={checked || undefined}>
        <button type="button" role="checkbox" aria-checked={checked} aria-label={task ? task.title : row.text}
          className="shrink-0" disabled={!task && !edit} onClick={toggle}>
          <Icon size={16} />
        </button>
        {task && row.taskOnly && !multiline ? (
          <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" id={id}
            onClick={() => open({ kind: 'task', id: task.id }, id)}>
            <span className="sg-note-link">{task.title}</span>
            <span className="ml-auto flex shrink-0 items-center gap-1 text-[11.5px] text-[var(--ink-muted)]">
              {TASK_BOARD_LABEL[task.boardStatus]} <ArrowUpRight size={13} />
            </span>
          </button>
        ) : (
          <>
            <div className="min-w-0 flex-1">{children}</div>
            {!checked && !row.taskId && project?.status !== 'done' && (
              <button type="button" className="px-btn-primary sg-note-convert" id={id} onClick={() => convert(offset)}>
                <ListPlus size={14} />{note.projectId ? _t('转成任务') : _t('转成临时待办')}
              </button>
            )}
          </>
        )}
      </li>
    );
  },
};

/** 笔记页与项目中的只读预览共用。项目中可以转换待办，但不能改写普通清单。 */
export function NotePreview({ note, origin, edit, split }: {
  note: NoteItem; origin: NavigationOrigin; edit?: PreviewContext['edit']; split?: boolean;
}) {
  const project = useSandglassStore((s) => s.projects.find((p) => p.id === note.projectId));
  const tasks = useSandglassStore((s) => s.tasks);
  const pane = useSessionScroll('note.preview.' + note.id);
  const { open, convert, notice } = useNoteActions(note, project, tasks, origin, pos => 'note-link-' + pos);
  return (
    <div className={edit ? 'flex h-full min-h-0 min-w-0 flex-col' : undefined} style={{ borderLeft: split ? '1px solid var(--hairline)' : undefined }}>
      <div ref={pane} className={'sg-prose text-sm [overflow-wrap:anywhere]' + (edit ? ' min-h-0 flex-1 overflow-y-auto px-4 py-1' : '')}>
        <Preview.Provider value={{ note, project, tasks, open, convert, edit }}>
          <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} rehypePlugins={[rehypeSanitize]} components={components}>
            {note.content || _t('*暂无正文内容*')}
          </ReactMarkdown>
        </Preview.Provider>
      </div>
      {notice}
    </div>
  );
}
