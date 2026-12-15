import { useImperativeHandle, useLayoutEffect, useMemo, useRef, type Ref } from 'react';
import { Compartment, EditorState, type Line, type Range } from '@codemirror/state';
import { Decoration, EditorView, keymap, placeholder, ViewPlugin, WidgetType, type ViewUpdate } from '@codemirror/view';
import { history, historyKeymap, standardKeymap } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import { markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown';
import { isImeKey } from '../utils/ime';
import type { MarkdownFieldProps } from './MarkdownField';

import { t } from '../i18n';
export interface MarkdownWidgets {
  link: (text: string, pos: number) => WidgetType | undefined;
  todo: (line: Line, pos: number, singleLine: boolean) => { check?: WidgetType; action?: WidgetType } | undefined;
}

const inline: Record<string, string> = {
  StrongEmphasis: 'strong', Emphasis: 'em', Strikethrough: 's', InlineCode: 'code',
};

// 清单只修改当前正文里的标记，不触碰工作台任务。
class CheckMark extends WidgetType {
  constructor(readonly checked: boolean) { super(); }
  eq(other: CheckMark) { return this.checked === other.checked; }
  toDOM(view: EditorView) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sg-writing-check';
    button.setAttribute('role', 'checkbox');
    button.setAttribute('aria-label', t('正文清单项'));
    button.setAttribute('aria-checked', String(this.checked));
    button.onmousedown = e => e.preventDefault();
    button.onclick = () => {
      const pos = view.posAtDOM(button);
      if (!/^\[[ xX]\]$/.test(view.state.sliceDoc(pos, pos + 3))) return;
      view.dispatch({ changes: { from: pos + 1, to: pos + 2, insert: this.checked ? ' ' : 'x' } });
      view.focus();
    };
    return button;
  }
}

// 只修饰可见文本，不把 HTML、图片或链接当作可以执行或加载的节点。
function layout(view: EditorView, widgets?: MarkdownWidgets) {
  const { state } = view;
  const marks: Range<Decoration>[] = [];
  const hidden: Range<Decoration>[] = [];
  const hide = (from: number, to: number) => {
    if (from < to && state.doc.lineAt(from).to >= to) hidden.push(Decoration.replace({}).range(from, to));
  };
  for (const range of view.visibleRanges) {
    syntaxTree(state).iterate({ ...range, enter({ name, node, from, to }) {
      if (from >= to) return;
      if (inline[name]) marks.push(Decoration.mark({ tagName: inline[name] }).range(from, to));
      if (name.startsWith('ATXHeading')) {
        marks.push(Decoration.mark({ class: 'sg-heading sg-h' + name.slice(-1) }).range(from, to));
      } else if (name === 'HeaderMark' && node.parent?.to !== to) {
        hide(from, to + (state.sliceDoc(to, to + 1) === ' ' ? 1 : 0));
      } else if (name === 'EmphasisMark' || name === 'StrikethroughMark' ||
          (name === 'CodeMark' && node.parent?.name === 'InlineCode')) {
        hide(from, to);
      } else if (name === 'Link' || name === 'Image') {
        if (state.doc.lineAt(from).to < to) return;
        const link = widgets && name === 'Link' && widgets.link(state.sliceDoc(from, to), from);
        if (link) {
          hidden.push(Decoration.replace({ widget: link }).range(from, to));
          return false;
        }
        const end = node.firstChild?.nextSibling;
        const open = name === 'Image' ? from + 2 : from + 1;
        const close = end?.name === 'LinkMark' ? end.from : -1;
        if (close > open) {
          hide(from, open);
          hide(close, to);
          marks.push(Decoration.mark({ class: 'sg-writing-link' }).range(open, close));
          return false;
        }
      } else if (name === 'ListMark' && node.parent?.parent?.name === 'BulletList') {
        if (node.nextSibling?.name === 'Task') hide(from, node.nextSibling.from);
        else marks.push(Decoration.mark({ class: 'sg-writing-bullet' }).range(from, to));
      } else if (name === 'TaskMarker') {
        const checked = state.sliceDoc(from + 1, from + 2) !== ' ';
        const line = state.doc.lineAt(from);
        const row = widgets?.todo(line, from, (node.parent?.parent?.to ?? to) <= line.to);
        hidden.push(Decoration.replace({ widget: row?.check ?? new CheckMark(checked) }).range(from, to));
        if (row?.action) marks.push(Decoration.widget({ widget: row.action, side: 1 }).range(line.to));
      } else if (name === 'QuoteMark') {
        marks.push(Decoration.mark({ class: 'sg-writing-quote' }).range(from, to));
      } else if (name === 'CodeMark' || name === 'CodeInfo') {
        marks.push(Decoration.mark({ class: 'sg-writing-marker' }).range(from, to));
      } else if (name === 'CodeText') {
        marks.push(Decoration.mark({ tagName: 'code' }).range(from, to));
      }
    } });
  }
  return { marks: Decoration.set([...marks, ...hidden], true), hidden: Decoration.set(hidden, true) };
}

const liveMarkdown = (widgets?: MarkdownWidgets) => ViewPlugin.fromClass(class {
  current;
  constructor(view: EditorView) { this.current = layout(view, widgets); }
  update(update: ViewUpdate) {
    if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
      this.current = layout(update.view, widgets);
    }
  }
}, {
  decorations: plugin => plugin.current.marks,
  provide: plugin => EditorView.atomicRanges.of(view => view.plugin(plugin)?.current.hidden ?? Decoration.none),
});

const formatting = new Compartment();
const plain: [] = [];
const live = liveMarkdown();

interface WritingAreaProps extends MarkdownFieldProps {
  source: boolean;
  widgets?: MarkdownWidgets;
  ref?: Ref<EditorView>;
}

export default function WritingArea({ value, onChange, label, placeholder: hint, autoFocus, source, maxLength, widgets, ref }: WritingAreaProps) {
  const mode = useMemo(() => source ? plain : widgets ? liveMarkdown(widgets) : live, [source, widgets]);
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const latest = useRef({ value, onChange, mode });
  useLayoutEffect(() => { latest.current = { value, onChange, mode }; });

  const extensions = useMemo(() => [
    EditorView.contentAttributes.of({ 'aria-label': label, 'aria-multiline': 'true', tabindex: '0', spellcheck: 'false' }),
    EditorView.lineWrapping, history(), markdownLanguage,
    keymap.of([...markdownKeymap, ...historyKeymap, ...standardKeymap]),
    hint ? placeholder(hint) : [],
    maxLength ? EditorState.changeFilter.of(tr =>
      tr.newDoc.length <= maxLength || tr.newDoc.length < tr.startState.doc.length) : [],
    EditorView.updateListener.of(update => {
      if (!update.docChanged) return;
      const text = update.state.doc.toString();
      latest.current.onChange(latest.current.value.includes('\r\n') ? text.replaceAll('\n', '\r\n') : text);
    }),
  ], [label, hint, maxLength]);

  useLayoutEffect(() => {
    const view = new EditorView({ parent: host.current!, doc: latest.current.value, extensions: [extensions, formatting.of(latest.current.mode)] });
    editor.current = view;
    if (autoFocus) view.focus();
    return () => { view.destroy(); editor.current = null; };
  }, [extensions, autoFocus]);

  useImperativeHandle(ref, () => editor.current!);

  useLayoutEffect(() => {
    const view = editor.current!;
    // 外部修改时清掉旧撤销栈；自己的输入回传时保留光标和输入法组合。
    const text = value.includes('\r') ? value.replace(/\r\n?/g, '\n') : value;
    if (view.state.doc.toString() !== text) {
      const selection = { anchor: Math.min(view.state.selection.main.head, text.length) };
      const top = view.scrollDOM.scrollTop;
      view.setState(EditorState.create({ doc: text, selection, extensions: [extensions, formatting.of(mode)] }));
      view.scrollDOM.scrollTop = top;
    } else if (formatting.get(view.state) !== mode) {
      view.dispatch({ effects: formatting.reconfigure(mode) });
    }
  }, [value, mode, extensions, autoFocus]);

  return <div ref={host} onKeyDownCapture={e => {
    // 选词的 Enter 交给输入法，不执行编辑器的换行或列表续写。
    if (e.key === 'Enter' && isImeKey(e.nativeEvent)) e.stopPropagation();
  }} />;
}
