import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Flag, Package, SquareCheck } from 'lucide-react';
import { noteLink } from '../domain/noteLinks';
import { noteRefGroups, sameRef, type ResolvedNoteRef } from '../domain/noteRefs';
import type { NoteItem, Project } from '../domain/types';
import { useSandglassStore } from '../store/useSandglassStore';
import { EditorView } from '@codemirror/view';
import type { NavigationOrigin } from '../store/types';
import { useNoteActions } from '../hooks/useNoteActions';
import WritingArea from './WritingArea';
import { noteWidgets } from './noteWidgets';
import { isImeKey } from '../utils/ime';
import './markdownField.css';

import { t } from '../i18n';
const icons = { task: SquareCheck, milestone: Flag, deliverable: Package };

function positionMenu(view: EditorView, start: number, menu: HTMLDivElement) {
  const rect = typeof Range.prototype.getClientRects === 'function' && view.coordsAtPos(start);
  const { left: x, top: y, bottom } = rect || view.contentDOM.getBoundingClientRect();
  const line = bottom - y;
  const below = window.innerHeight - y - line - 14;
  const above = y - 14;
  const up = below < Math.min(menu.scrollHeight, 304) && above > below;
  menu.style.maxHeight = Math.min(304, up ? above : below) + 'px';
  menu.style.top = (up ? y - menu.offsetHeight - 4 : y + line + 4) + 'px';
  menu.style.left = Math.max(10, Math.min(x, window.innerWidth - menu.offsetWidth - 10)) + 'px';
}

export function NoteEditor({ note, project, edit, origin, mode }: {
  note: NoteItem; project?: Project; edit: (patch: Partial<NoteItem>) => void;
  origin: NavigationOrigin; mode: 'edit' | 'source' | 'split' | 'preview';
}) {
  const tasks = useSandglassStore((s) => s.tasks);
  const area = useRef<EditorView>(null);
  const inserting = useRef<NoteItem['refs'] | undefined>(undefined);
  const { open, convert, notice } = useNoteActions(note, project, tasks, origin, (offset, converted) => {
    const pos = note.content.slice(0, offset).replace(/\r\n/g, '\n').length;
    return 'note-edit-' + (converted ? pos + '- [ ] '.length : pos);
  });
  const latest = useRef({ open, convert, note });
  useLayoutEffect(() => { latest.current = { open, convert, note }; });
  const widgets = useMemo(() => noteWidgets(project, tasks, {
    open: (ref, id) => latest.current.open(ref, id),
    convert: pos => {
      const view = area.current;
      const raw = latest.current.note.content;
      if (!view || raw.replace(/\r\n?/g, '\n') !== view.state.doc.toString()) return;
      // CodeMirror 的换行占一个位置，旧 Markdown 可用 CRLF。
      const offset = raw.includes('\r\n') ? pos + (raw.match(/\r?\n/g) ?? [])
        .slice(0, view.state.doc.lineAt(pos).number - 1).filter(eol => eol.length === 2).length : pos;
      latest.current.convert(offset);
    },
    toggle: id => void useSandglassStore.getState().toggleTaskDone(id),
  }), [project, tasks]);
  const menu = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [mention, setMention] = useState<{ start: number; end: number; query: string } | null>(null);
  const [index, setIndex] = useState(0);
  const options = useMemo(() => {
    if (!project || !mention) return [];
    return noteRefGroups(project, tasks, mention.query)
      .flatMap((group) => group.items.map((item) => ({
        ...item, type: group.title, linked: note.refs.some((r) => sameRef(item.ref, r)),
      })))
      .sort((a, b) => Number(a.done) - Number(b.done) || Number(a.linked) - Number(b.linked));
  }, [project, tasks, mention, note.refs]);
  const selected = Math.min(index, options.length - 1);

  function change(content: string) {
    const view = area.current!;
    const refs = inserting.current;
    edit(refs ? { content, refs } : { content });
    const { head: end, empty } = view.state.selection.main;
    const line = view.state.doc.lineAt(end);
    const match = !refs && empty && /(?:^|[^\w@＠.])[@＠]([^\s@＠，。！？、：；()[\]{}]*)$/u.exec(line.text.slice(0, end - line.from));
    setMention(match ? { start: end - 1 - match[1].length, end, query: match[1] } : null);
    setIndex(0);
  }

  useLayoutEffect(() => {
    const view = area.current;
    if (!view) return;
    setMention(null);
    if (mode !== 'preview') view.requestMeasure();
  }, [mode]);

  useLayoutEffect(() => {
    const view = area.current;
    if (!view) return;
    const el = view.contentDOM;
    el.setAttribute('aria-autocomplete', 'list');
    if (!mention || !menu.current || mention.end > view.state.doc.length) return;
    el.setAttribute('aria-controls', listId);
    if (selected >= 0) el.setAttribute('aria-activedescendant', listId + '-' + selected);
    const place = () => { if (menu.current) positionMenu(view, mention.start, menu.current); };
    place();
    view.scrollDOM.addEventListener('scroll', place);
    window.addEventListener('resize', place);
    return () => {
      el.removeAttribute('aria-controls');
      el.removeAttribute('aria-activedescendant');
      view.scrollDOM.removeEventListener('scroll', place);
      window.removeEventListener('resize', place);
    };
  }, [listId, mention, selected, options]);

  useLayoutEffect(() => {
    menu.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selected, options]);

  function insert({ ref, label }: ResolvedNoteRef) {
    const view = area.current;
    if (!mention || !view || !view.state.selection.main.empty || view.state.selection.main.head !== mention.end ||
        view.state.sliceDoc(mention.start, mention.end).replace(/^＠/, '@') !== '@' + mention.query ||
        view.state.doc.toString() !== note.content.replace(/\r\n?/g, '\n')) return;
    const link = noteLink(ref, label);
    inserting.current = note.refs.some(r => sameRef(r, ref)) ? note.refs : [...note.refs, ref];
    try {
      view.dispatch({
        changes: { from: mention.start, to: mention.end, insert: link },
        selection: { anchor: mention.start + link.length },
        scrollIntoView: true, userEvent: 'input.complete',
      });
    } finally {
      inserting.current = undefined;
    }
    view.focus();
  }

  return (
    <div hidden={mode === 'preview'} className={mode === 'preview' ? 'hidden' : 'flex min-h-0 min-w-0 flex-col'}>
      <div className={'sg-writing sg-note-body min-h-0 flex-1 ' + (mode === 'edit' ? 'text-sm' : 'sg-note-source text-[13px]')}
        onPointerDown={() => setMention(null)}
        onBlur={() => setMention(null)}
        onKeyDownCapture={(e) => {
          if (!mention || isImeKey(e.nativeEvent)) return;
          if (e.key === 'Escape') setMention(null);
          else if (e.key === 'Enter' && selected >= 0) insert(options[selected]);
          else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && options.length) {
            const dir = e.key === 'ArrowDown' ? 1 : -1;
            setIndex((selected + dir + options.length) % options.length);
          } else {
            if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab'].includes(e.key)) setMention(null);
            return;
          }
          e.stopPropagation();
          e.preventDefault();
        }}
      >
        <WritingArea ref={area} label={t('笔记正文')} placeholder={t('直接写正文，支持 Markdown，输入 @ 关联任务、交付物或阶段…')}
          value={note.content} onChange={change} source={mode !== 'edit'} widgets={widgets} />
      </div>
      {notice}
      {mention && createPortal(
        <div ref={menu} className="sg-menu fixed z-50 flex w-[min(344px,calc(100vw-20px))] flex-col p-1.5 text-[11.5px] text-[var(--ink-muted)]"
          onMouseDown={(e) => e.preventDefault()}>
          {project && (
            <div className="flex items-center gap-2 px-2 py-1.5">
              <span className="size-2 shrink-0 rounded-[1px]" style={{ background: project.color }} />
              <span className="flex-1 truncate">{project.title}</span>{t('插入关联')}
            </div>
          )}
          <div id={listId} role="listbox" aria-label={t('插入关联')} className="min-h-0 overflow-y-auto">
            {!options.length && <div role="status" className="px-2 py-3">
              {project ? t('没有匹配的任务、交付物或阶段') : t('先在标题下选择所属项目，再输入 @ 关联')}
            </div>}
            {options.map((item, i) => {
              const Icon = icons[item.ref.kind];
              return (
                <div role="option" id={listId + '-' + i} key={item.ref.kind + item.ref.id} aria-selected={i === selected}
                  className="sg-menu-item cursor-pointer" style={{ background: i === selected ? 'var(--accent-soft)' : undefined }}
                  onMouseMove={() => setIndex(i)} onClick={() => insert(item)}>
                  <Icon size={14} className="shrink-0" />
                  <span className="min-w-0 flex-1 truncate" title={item.label}>{item.label}</span>
                  <span className="text-[11.5px] text-[var(--ink-muted)]">{item.linked && t('已关联 · ')}{item.type}</span>
                </div>
              );
            })}
          </div>
          {!!options.length && <div className="mt-1 border-t border-[var(--hairline)] px-2 pb-1 pt-2"><span>{t('↑ ↓ 选择')}</span><span className="mx-4">{t('↵ 插入')}</span>{t('Esc 收起')}</div>}
        </div>, document.body,
      )}
    </div>
  );
}
