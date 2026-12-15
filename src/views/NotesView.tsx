import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { NotePreview } from '../components/NotePreview';
import { Segmented } from '../components/Segmented';
import { NoteEditor } from '../components/NoteEditor';
import { Plus, Trash2, ExternalLink, BookOpen, FlaskConical, FileText, Users, ChevronDown, NotebookPen, SearchX } from 'lucide-react';
import {
  NOTE_TEMPLATE_LABEL,
  READING_STATUS_LABEL,
  type NoteItem,
  type NoteTemplate,
  type ReadingStatus,
} from '../domain/types';
import { desktopBridge } from '../platform/desktop';
import { isStressPreview } from '../data/repository';
import { NoteRefsBar } from '../components/NoteRefsBar';
import { Select } from '../components/Select';
import { ResizeHandle } from '../components/ResizeHandle';
import { useLocalPref } from '../hooks/useLocalPref';
import { clampWidth, isWidthIn, type SidebarSize } from '../utils/resizable';
import { useSessionState } from '../hooks/useSessionState';
import { useSandglassStore } from '../store/useSandglassStore';
import { formatTimeHHMM, isoDateOfTs } from '../utils/date';
import { EmptyState } from '../components/EmptyState';
import { isImeKey } from '../utils/ime';

import { t as _t } from '../i18n';
const modes = [
  { key: 'edit', label: _t('即时') },
  { key: 'source', label: _t('源码') },
  { key: 'split', label: _t('分屏') },
  { key: 'preview', label: _t('阅读') },
] satisfies { key: 'edit' | 'source' | 'split' | 'preview'; label: string }[];

const TEMPLATES: Array<{ key: NoteTemplate; icon: React.ReactNode }> = [
  { key: 'quick', icon: <FileText size={13} /> },
  { key: 'experiment', icon: <FlaskConical size={13} /> },
  { key: 'meeting', icon: <Users size={13} /> },
  { key: 'literature', icon: <BookOpen size={13} /> },
];

type NoteSort = 'updated' | 'created' | 'project' | 'type';
const NOTE_SORT_LABEL: Record<NoteSort, string> = {
  updated: _t('最近编辑'),
  created: _t('创建时间'),
  project: _t('按项目'),
  type: _t('按类型'),
};
const NOTE_SORT_KEY = 'sandglass.notes.sort';

/** 左侧笔记列表可拖宽（220–420px），双击复原；不收起，rail 只是类型要求 */
const NOTE_LIST: SidebarSize = { rail: 220, min: 220, max: 420 };
const NOTE_LIST_DEFAULT = 276;
const isNoteListWidth = isWidthIn(NOTE_LIST);

/** 笔记标题：长标题自动换行（最多 3 行后滚动），不再被右侧控件挤成截断 */
function NoteTitle({ value, onChange }: { value: string; onChange: (title: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const resize = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    resize();
    if (typeof ResizeObserver === 'undefined') return;
    let width = el.clientWidth;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(resize);
    });
    observer.observe(el);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))}
      onKeyDown={(e) => {
        if (isImeKey(e.nativeEvent)) return;
        if (e.key === 'Enter') e.preventDefault();
      }}
      aria-label={_t('笔记标题')}
      placeholder={_t('笔记标题')}
      className="sg-display max-h-[5.4em] min-w-0 flex-1 basis-full @min-[500px]:basis-0 resize-none overflow-y-auto bg-transparent py-0.5 text-[18px] leading-[1.35] outline-none"
      style={{ color: 'var(--ink-primary)' }}
    />
  );
}

export function NotesView() {
  const [listWidth, setListWidth] = useLocalPref('sandglass.notes.listWidth', NOTE_LIST_DEFAULT, isNoteListWidth);
  const [listPreview, setListPreview] = useState<number | null>(null);
  const listW = listPreview ?? listWidth;
  const { notes, projects, addNote, updateNote, deleteNote, pendingNoteId, pendingNoteReturn, consumePendingNote, openDeliverable } = useSandglassStore();
  const serviceButton = useRef<HTMLButtonElement>(null);
  // 选中的笔记、筛选、搜索词、编辑模式换页再回来还在（S3）
  const [filter, setFilter] = useSessionState<'all' | NoteTemplate>('notes.filter', 'all');
  const [selectedId, setSelectedId] = useSessionState<string | null>('notes.selected', () => pendingNoteReturn?.noteId ?? pendingNoteId ?? notes[0]?.id ?? null);
  const [editorMode, setEditorMode] = useSessionState<typeof modes[number]['key']>('notes.editorMode', 'edit');
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [query, setQuery] = useSessionState('notes.query', '');
  const [sortBy, setSortBy] = useState<NoteSort>(() => {
    if (isStressPreview()) return 'updated';
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(NOTE_SORT_KEY) : null;
    return saved && saved in NOTE_SORT_LABEL ? (saved as NoteSort) : 'updated';
  });
  const changeSort = (next: NoteSort) => {
    setSortBy(next);
    if (isStressPreview()) return;
    try {
      window.localStorage.setItem(NOTE_SORT_KEY, next);
    } catch {
      // 偏好写不进去不影响使用
    }
  };
  useLayoutEffect(() => {
    const id = pendingNoteReturn?.noteId ?? pendingNoteId;
    if (!id) return;
    setSelectedId(id);
    setFilter(pendingNoteReturn?.filter ?? 'all');
    setQuery(pendingNoteReturn?.query ?? '');
    if (pendingNoteReturn && selectedId !== id) return;
    if (pendingNoteReturn?.sourceId) document.getElementById(pendingNoteReturn.sourceId)?.focus({ preventScroll: true });
    else serviceButton.current?.focus();
    consumePendingNote();
  }, [consumePendingNote, pendingNoteId, pendingNoteReturn, selectedId, setFilter, setQuery, setSelectedId]);

  const projectById = useMemo(() => new Map(projects.map((p, i) => [p.id, { ...p, order: i }])), [projects]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = notes
      .filter((n) => filter === 'all' || n.template === filter)
      .filter((n) => !q || n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q));
    const byTime = (a: NoteItem, b: NoteItem) =>
      sortBy === 'created' ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt;
    const projectRank = (n: NoteItem) => (n.projectId && projectById.has(n.projectId) ? projectById.get(n.projectId)!.order : Number.MAX_SAFE_INTEGER);
    const typeRank = (n: NoteItem) => TEMPLATES.findIndex((t) => t.key === n.template);
    return list.sort((a, b) => {
      if (sortBy === 'project') return projectRank(a) - projectRank(b) || byTime(a, b);
      if (sortBy === 'type') return typeRank(a) - typeRank(b) || byTime(a, b);
      return byTime(a, b);
    });
  }, [filter, notes, projectById, query, sortBy]);
  /** 按项目 / 类型排序时，在每组第一条前插入组标题 */
  const groupOf = (n: NoteItem): string | null => {
    if (sortBy === 'project') return n.projectId && projectById.has(n.projectId) ? projectById.get(n.projectId)!.title : _t('未关联项目');
    if (sortBy === 'type') return NOTE_TEMPLATE_LABEL[n.template];
    return null;
  };

  // 正在编辑的笔记只认用户选中的那篇，不随搜索和筛选变化；没有选中时才取结果第一篇
  const activeNote = notes.find((n) => n.id === selectedId) ?? filtered[0] ?? null;
  const origin = { label: activeNote?.title || _t('笔记'), noteReturn: { noteId: activeNote?.id ?? '', filter, query } };
  const activeOutside = !!activeNote && !filtered.some((n) => n.id === activeNote.id);
  /** 开始编辑就选中这篇：回退显示的第一篇改着改着不再匹配搜索，也不会换成别的 */
  const editActive = (patch: Partial<NoteItem>) => {
    if (!activeNote) return;
    if (activeNote.id !== selectedId) setSelectedId(activeNote.id);
    void updateNote(activeNote.id, patch);
  };

  const handleCreate = async (tpl: NoteTemplate) => {
    const created = await addNote(tpl);
    setSelectedId(created.id);
    setFilter('all');
    setCreateMenuOpen(false);
  };

  return (
    <motion.div
      className="grid h-[calc(100vh-88px)] min-h-[560px] grid-cols-1 gap-4 md:grid-cols-[min(var(--note-list-w),37%)_minmax(0,1fr)]"
      style={{ '--note-list-w': `${listW}px` } as React.CSSProperties}
    >
      {/* Left Note Index */}
      <aside className="relative flex min-h-0 flex-col pt-1">
        <ResizeHandle
          label={_t('调整笔记列表宽度')}
          value={listW}
          min={NOTE_LIST.min}
          max={NOTE_LIST.max}
          className="hidden md:block"
          onDrag={(raw) => setListPreview(clampWidth(raw, NOTE_LIST))}
          onDragEnd={(raw) => {
            setListPreview(null);
            setListWidth(clampWidth(raw, NOTE_LIST));
          }}
          onReset={() => setListWidth(NOTE_LIST_DEFAULT)}
          onStep={(d) => setListWidth(clampWidth(listWidth + d, NOTE_LIST))}
        />
        <div className="mb-3 flex items-center justify-between gap-2">
          <Select
            ariaLabel={_t('按笔记模板筛选')}
            variant="ghost"
            value={filter}
            onChange={setFilter}
            menuWidth={200}
            options={[
              { value: 'all', label: _t('全部笔记'), hint: String(notes.length) },
              ...TEMPLATES.map((t) => ({
                value: t.key,
                label: NOTE_TEMPLATE_LABEL[t.key],
                hint: String(notes.filter((n) => n.template === t.key).length),
              })),
            ]}
            display={filter === 'all' ? _t('全部笔记 ({0})', [notes.length]) : NOTE_TEMPLATE_LABEL[filter]}
          />

          <div className="relative">
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={() => setCreateMenuOpen((v) => !v)}
              className="flex h-7 items-center gap-1 rounded-[var(--radius-btn)] px-2.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--ink-secondary)', border: '1px solid var(--hairline-strong)' }}
            >
              <Plus size={13} />
              {_t('新建')}
              <ChevronDown size={12} />
            </motion.button>
            <AnimatePresence>
              {createMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -4, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.96 }}
                  className="absolute right-0 top-9 z-30 w-36 rounded-[var(--radius-xl)] p-1"
                  style={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--hairline-strong)',
                    boxShadow: 'var(--shadow-float)',
                  }}
                >
                  {TEMPLATES.map((t) => (
                    <button
                      key={t.key}
                      onClick={() => void handleCreate(t.key)}
                      className="flex w-full items-center gap-2 rounded-[var(--radius-lg)] px-2.5 py-2 text-left text-xs font-medium hover:bg-[var(--bg-hover)]"
                    >
                      <span style={{ color: 'var(--accent-ink)' }}>{t.icon}</span>
                      {NOTE_TEMPLATE_LABEL[t.key]}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        <div className="mb-2 flex items-center gap-1.5">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={_t('搜索标题或正文')}
            aria-label={_t('搜索笔记')}
            className="min-w-0 flex-1 rounded-[var(--radius-md)] px-2.5 py-1.5 text-xs outline-none"
          />
          <Select
            ariaLabel={_t('笔记排序')}
            variant="field"
            value={sortBy}
            onChange={changeSort}
            align="end"
            menuWidth={150}
            className="shrink-0"
            options={(Object.keys(NOTE_SORT_LABEL) as NoteSort[]).map((k) => ({ value: k, label: NOTE_SORT_LABEL[k] }))}
          />
        </div>
        <div className="-mx-1 flex flex-1 flex-col overflow-y-auto">
          {activeOutside && (
            <p className="px-2 pb-2 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              {_t('正在编辑的笔记不在当前搜索结果里')}
            </p>
          )}
          {filtered.length === 0 && (
            <EmptyState icon={query ? SearchX : NotebookPen} className="px-2">
              {query ? _t('没有匹配的笔记') : _t('还没有笔记，点「新建」选一个模板开始')}
            </EmptyState>
          )}
          {filtered.map((n, idx) => {
            const isSel = activeNote?.id === n.id;
            const group = groupOf(n);
            const showGroup = group !== null && (idx === 0 || groupOf(filtered[idx - 1]) !== group);
            const proj = n.projectId ? projectById.get(n.projectId) : undefined;
            const stamp = sortBy === 'created' ? n.createdAt : n.updatedAt;
            return (
              <div key={n.id} className="flex flex-col">
                {showGroup && (
                  <div className="sg-label flex items-center gap-1.5 px-3 pb-1 pt-3 first:pt-1">
                    {sortBy === 'project' && (
                      <span className="h-1.5 w-1.5 rounded-[var(--radius-dot)]" style={{ background: proj?.color ?? 'var(--hairline-strong)' }} />
                    )}
                    <span className="truncate">{group}</span>
                  </div>
                )}
                <button
                  onClick={() => setSelectedId(n.id)}
                  className="relative rounded-[var(--radius-md)] px-3 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    background: isSel ? 'var(--bg-surface)' : undefined,
                    boxShadow: isSel ? 'var(--shadow-card)' : undefined,
                  }}
                >
                  {/* 选中标记：只取直线段，上下各让出一个圆角，不跟着弧度弯 */}
                  {isSel && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 w-[2px]"
                      style={{ top: 'max(var(--radius-md), 6px)', bottom: 'max(var(--radius-md), 6px)', background: 'var(--accent)' }}
                    />
                  )}
                  <div className="flex items-center gap-1.5 truncate text-[13px] font-medium" style={{ color: 'var(--ink-primary)' }}>
                    <span className="shrink-0" style={{ color: 'var(--ink-muted)' }}>
                      {TEMPLATES.find((t) => t.key === n.template)?.icon}
                    </span>
                    <span className="truncate">{n.title || _t('未命名笔记')}</span>
                  </div>
                  <div className="num mt-1 flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    <span className="flex min-w-0 items-center gap-1">
                      {proj ? (
                        <>
                          <span className="h-1.5 w-1.5 shrink-0 rounded-[var(--radius-dot)]" style={{ background: proj.color }} />
                          <span className="truncate">{proj.title}</span>
                        </>
                      ) : (
                        <span>{NOTE_TEMPLATE_LABEL[n.template]}</span>
                      )}
                    </span>
                    <span className="shrink-0">
                      {isoDateOfTs(stamp).slice(5)} {formatTimeHHMM(stamp)}
                    </span>
                  </div>
                </button>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Right Editor / Preview Canvas */}
      <div
        className="sg-l1 @container flex min-h-0 min-w-0 flex-col p-5"
      >
        {!activeNote ? (
          <div className="flex flex-1 items-center justify-center">
            <EmptyState icon={FileText} center>
              {notes.length === 0 ? _t('点左上角「新建」选一个模板，写第一篇笔记或文献摘录') : _t('没有选中的笔记')}
            </EmptyState>
          </div>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-2 pb-3" style={{ borderBottom: '1px solid var(--hairline)' }}>
              <NoteTitle
                key={activeNote.id}
                value={activeNote.title}
                onChange={(title) => editActive({ title })}
              />

              <div className="flex shrink-0 items-center gap-2">
                <Segmented label={_t('笔记模式')} options={modes} value={editorMode} onChange={setEditorMode} />

                <button
                  onClick={() => void deleteNote(activeNote.id)}
                  className="rounded-[var(--radius-lg)] p-1.5 hover:bg-[var(--danger-soft)]"
                  style={{ color: 'var(--danger)' }}
                  aria-label={_t('删除笔记')}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>

            <NoteRefsBar key={activeNote.id} note={activeNote} returnId={pendingNoteReturn?.deliverableId} returnButton={serviceButton}
              onOpenDeliverable={deliverableId => activeNote.projectId && openDeliverable(activeNote.projectId, deliverableId, {
                label: activeNote.title || _t('笔记'), noteReturn: { noteId: activeNote.id, deliverableId, filter, query },
              })} />

            {/* Optional Literature Metadata Strip */}
            {activeNote.template === 'literature' && activeNote.literature && (
              <div
                className="mb-3 grid grid-cols-2 gap-2 rounded-[var(--radius-md)] p-2 text-xs @min-[580px]:grid-cols-4"
                style={{ background: 'var(--badge-bg)' }}
              >
                <div className="flex items-center gap-1">
                  <input
                    value={activeNote.literature.authors}
                    onChange={(e) =>
                      editActive({
                        literature: { ...activeNote.literature!, authors: e.target.value },
                      })
                    }
                    placeholder={_t('作者')}
                    className="min-w-0 flex-1 rounded-[var(--radius-lg)] px-2 py-1 outline-none"
                    style={{ background: 'var(--bg-surface)' }}
                  />
                  <input
                    value={activeNote.literature.year ?? ''}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                      editActive({
                        literature: { ...activeNote.literature!, year: digits ? Number(digits) : null },
                      });
                    }}
                    inputMode="numeric"
                    placeholder={_t('年份')}
                    aria-label={_t('发表年份')}
                    className="num w-14 shrink-0 rounded-[var(--radius-lg)] px-2 py-1 outline-none"
                    style={{ background: 'var(--bg-surface)' }}
                  />
                </div>
                <input
                  value={activeNote.literature.doi}
                  onChange={(e) =>
                    editActive({
                      literature: { ...activeNote.literature!, doi: e.target.value },
                    })
                  }
                  placeholder="DOI (10.xxxx/...)"
                  className="rounded-[var(--radius-lg)] px-2 py-1 outline-none"
                  style={{ background: 'var(--bg-surface)' }}
                />
                <div className="flex items-center gap-1">
                  <input
                    value={activeNote.literature.url}
                    onChange={(e) =>
                      editActive({
                        literature: { ...activeNote.literature!, url: e.target.value },
                      })
                    }
                    placeholder="https://arxiv.org/..."
                    className="min-w-0 flex-1 rounded-[var(--radius-lg)] px-2 py-1 outline-none"
                    style={{ background: 'var(--bg-surface)' }}
                  />
                  {activeNote.literature.url && (
                    <button
                      onClick={() => void desktopBridge.openExternal(activeNote.literature!.url)}
                      className="rounded-[var(--radius-lg)] p-1.5"
                      style={{ color: 'var(--accent-ink)' }}
                      title={_t('在浏览器打开链接')}
                    >
                      <ExternalLink size={14} />
                    </button>
                  )}
                </div>
                <Select
                  ariaLabel={_t('阅读状态')}
                  variant="field"
                  value={activeNote.literature.readingStatus}
                  onChange={(readingStatus) =>
                    editActive({
                      literature: { ...activeNote.literature!, readingStatus },
                    })
                  }
                  options={(Object.keys(READING_STATUS_LABEL) as ReadingStatus[]).map((st) => ({ value: st, label: READING_STATUS_LABEL[st] }))}
                />
              </div>
            )}

            {/* 阅读时隐藏编辑区，返回时保留光标、滚动位置和撤销栈。 */}
            <div className={`grid min-h-0 flex-1 grid-rows-1 gap-4 overflow-hidden ${editorMode === 'split' ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <NoteEditor key={activeNote.id} note={activeNote} edit={editActive} origin={origin} mode={editorMode}
                project={activeNote.projectId ? projectById.get(activeNote.projectId) : undefined} />
              {(editorMode === 'split' || editorMode === 'preview') && (
                <NotePreview key={'preview-' + activeNote.id} note={activeNote} split={editorMode === 'split'} edit={editActive}
                  origin={origin} />
              )}
            </div>
          </>
        )}
      </div>
    </motion.div>
  );
}
