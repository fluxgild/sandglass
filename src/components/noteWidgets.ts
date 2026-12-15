import { WidgetType } from '@codemirror/view';
import { parseNoteLink, todoLine } from '../domain/noteLinks';
import { resolveNoteRef } from '../domain/noteRefs';
import type { NoteRef, Project, Task } from '../domain/types';
import type { MarkdownWidgets } from './WritingArea';

import { t as _t } from '../i18n';
interface Commands {
  open: (ref: NoteRef, id: string) => void;
  convert: (offset: number) => void;
  toggle: (taskId: string) => void;
}

// 文本和位置不变时复用对应按钮，打字不会让其它行丢失焦点。
class NoteButton extends WidgetType {
  constructor(readonly id: string, readonly label: string, readonly style: string,
    readonly action: () => void, readonly target = '', readonly checked?: boolean) { super(); }

  eq(other: NoteButton) {
    return this.id === other.id && this.label === other.label && this.style === other.style &&
      this.target === other.target && this.checked === other.checked;
  }

  toDOM() {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = this.id;
    button.className = this.style;
    if (this.checked !== undefined) {
      button.setAttribute('role', 'checkbox');
      button.setAttribute('aria-label', this.label);
      button.setAttribute('aria-checked', String(this.checked));
    } else button.textContent = this.label;
    button.onmousedown = e => e.preventDefault();
    button.onclick = this.action;
    return button;
  }
}

export function noteWidgets(project: Project | undefined, tasks: Task[], commands: Commands): MarkdownWidgets {
  const byId = new Map(tasks.map(t => [t.id, t]));
  return {
    link(text, pos) {
      const match = /\]\((#sg\/[^\s)]+)( "sg:todo")?\)$/.exec(text);
      const ref = parseNoteLink(match?.[1]);
      if (!ref) return;
      const target = resolveNoteRef(ref, project, tasks, !!match?.[2]);
      if (!target) return;
      const id = 'note-edit-' + pos;
      return new NoteButton(id, target.label, 'sg-note-link', () => commands.open(ref, id), match![1]);
    },
    todo(line, pos, singleLine) {
      const start = line.text.lastIndexOf('-', pos - line.from);
      if (start < 0) return;
      const offset = line.from + start;
      const row = todoLine(line.text, start);
      if (!row) return;
      // 带 sg:todo 的任务跟随真实状态。普通 @ 提及仍只勾正文。
      const task = row.syncTodo && row.taskId && byId.get(row.taskId);
      if (task) {
        return { check: new NoteButton('note-edit-check-' + pos, task.title, 'sg-writing-check',
          () => commands.toggle(task.id), task.id, task.done) };
      }
      if (row.taskId || row.checked || !singleLine || project?.status === 'done') return;
      return { action: new NoteButton('note-edit-' + offset, project ? _t('转成任务') : _t('转成临时待办'),
        'sg-link sg-writing-convert', () => commands.convert(offset)) };
    },
  };
}
