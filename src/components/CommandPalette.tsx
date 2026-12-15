import { keys } from '../platform/system';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CalendarClock,
  Flag,
  Package,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Calendar,
  ListTodo,
  FileText,
  FolderKanban,
  Maximize2,
  Minimize2,
  Moon,
  NotebookPen,
  Play,
  Plus,
  Save,
  Search,
  Settings,
  Sun,
  CircleHelp,
} from 'lucide-react';
import { MOTIF_LIST } from '../domain/motifs';
import { phaseName } from '../domain/phase';
import { canStartTaskFocus } from '../domain/projectStatus';
import type { NavView } from '../domain/types';
import { useSandglassStore } from '../store/useSandglassStore';
import { useAppearance } from '../hooks/useAppearance';
import { MotifIcon } from './MotifIcon';
import { useGuideStore } from '../hooks/useGuide';
import { useDialogCancel, useDialogEscape } from '../hooks/useDialogKeyboard';
import { timerIsActive } from '../platform/timerService';
import { collapseToOrb } from '../platform/orbActions';
import { isImeKey } from '../utils/ime';
import { formatFriendlyDate, todayIso } from '../utils/date';

/** 几段正文拼成一条可搜的文字，都为空时没有正文 */
import { t as _t } from '../i18n';
const body = (...parts: string[]) => {
  const raw = parts.map((x) => x.trim()).filter(Boolean).join(' · ');
  return raw ? { raw, lower: raw.toLowerCase() } : undefined;
};

interface PaletteAction {
  id: string;
  group: string;
  label: string;
  hint?: string;
  /** 正文：笔记内容、阶段目标与结论、交付结果、复盘；命中时显示片段 */
  note?: { raw: string; lower: string };
  archived?: boolean;
  openDetails?: () => void;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette({ onTaskDetails }: { onTaskDetails?: (id: string) => void }) {
  const {
    cmdkOpen,
    cmdkSwitch,
    setCmdkOpen,
    projects,
    tasks,
    notes,
    dailyReviews,
    settings,
    setView,
    setReviewTab,
    openReview,
    openProject,
    openDeliverable,
    openNote,
    setHyperfocusOpen,
    setHomeMode,
    openTaskDialog,
    updateSettings,
    startFocus,
    setFocusTarget,
    timer,
  } = useSandglassStore();
  const appearance = useAppearance();
  const pickingNext = cmdkSwitch && !timerIsActive(timer);

  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setCmdkOpen(false), [setCmdkOpen]);
  const cancelSearch = useDialogCancel(cmdkOpen, close);
  useDialogEscape(cmdkOpen, cancelSearch);
  const newTask = useCallback(() => {
    if (useSandglassStore.getState().taskDialog.open) {
      if (cmdkOpen) cancelSearch();
      return;
    }
    close();
    openTaskDialog();
  }, [cancelSearch, close, cmdkOpen, openTaskDialog]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isImeKey(e)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (cmdkOpen) cancelSearch();
        else setCmdkOpen(true);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        newTask();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cancelSearch, cmdkOpen, newTask, setCmdkOpen]);

  useLayoutEffect(() => {
    if (cmdkOpen) {
      setQuery('');
      setActive(0);
      inputRef.current?.focus();
    }
  }, [cmdkOpen]);

  const indexedNotes = useMemo(() => notes.map((note) => ({ note, lower: note.content.toLowerCase() })), [notes]);
  const actions = useMemo<PaletteAction[]>(() => {
    const go = (view: NavView) => () => {
      setView(view);
      close();
    };
    const projectById = new Map(projects.map((p) => [p.id, p]));
    const list: PaletteAction[] = [
      {
        id: 'act-new-task',
        group: '操作',
        label: _t('新建任务'),
        hint: keys.create,
        icon: <Plus size={15} />,
        run: newTask,
      },
      {
        id: 'act-triage',
        group: '操作',
        label: _t('整理逾期任务'),
        hint: _t('改到今天 / 明天 / 某天，或去掉截止日'),
        icon: <CalendarClock size={15} />,
        run: () => {
          close();
          useSandglassStore.getState().setTriageOpen(true);
        },
      },
      {
        id: 'act-guide',
        group: '操作',
        label: _t('使用指南'),
        icon: <CircleHelp size={15} />,
        run: () => {
          close();
          useGuideStore.getState().open();
        },
      },
      {
        id: 'act-backup',
        group: '操作',
        label: _t('立即备份'),
        hint: _t('和「设置 › 本地备份」的立即备份相同'),
        icon: <Save size={15} />,
        run: () => {
          close();
          const { createManualBackup, showToast } = useSandglassStore.getState();
          createManualBackup().then(
            () => showToast(_t('已保存手动备份')),
            (err: unknown) => showToast(_t('手动备份失败：{0}', [err instanceof Error ? err.message : String(err)])),
          );
        },
      },
      {
        id: 'act-hf',
        group: '操作',
        label: _t('进入全屏专注'),
        icon: <Maximize2 size={15} />,
        run: () => {
          setHyperfocusOpen(true);
          close();
        },
      },
      {
        id: 'act-orb',
        group: '操作',
        label: _t('收起成小条'),
        icon: <Minimize2 size={15} />,
        run: () => {
          close();
          void collapseToOrb();
        },
      },
      {
        id: 'act-calm',
        group: '操作',
        label: settings.homeMode === 'calm' ? _t('首页：展开推进视图') : _t('首页：回到意境态'),
        icon: settings.homeMode === 'calm' ? <ArrowDown size={15} /> : <ArrowUp size={15} />,
        run: () => {
          setHomeMode(settings.homeMode === 'calm' ? 'detail' : 'calm');
          setView('today');
          close();
        },
      },
      {
        id: 'act-theme',
        group: '操作',
        label: appearance === 'dark' ? _t('切换到浅色') : _t('切换到深色'),
        icon: appearance === 'dark' ? <Sun size={15} /> : <Moon size={15} />,
        run: () => {
          void updateSettings({ themeMode: appearance === 'dark' ? 'light' : 'dark' });
          close();
        },
      },
      ...MOTIF_LIST.filter((m) => m.key !== settings.motif).map((m) => ({
        id: `motif-${m.key}`,
        group: _t('主题'),
        label: _t('切换到{0} · {1}', [m.name, m.english]),
        hint: m.subtitle,
        icon: <MotifIcon motif={m.key} size={15} />,
        run: () => {
          void updateSettings({ motif: m.key });
          close();
        },
      })),
      { id: 'nav-today', group: _t('页面'), label: _t('首页'), icon: <MotifIcon motif={settings.motif} size={15} />, run: go('today') },
      { id: 'nav-projects', group: _t('页面'), label: _t('项目工作台'), icon: <FolderKanban size={15} />, run: go('projects') },
      { id: 'nav-tasks', group: _t('页面'), label: _t('任务'), icon: <ListTodo size={15} />, run: go('tasks') },
      { id: 'nav-calendar', group: _t('页面'), label: _t('甘特时间轴'), icon: <Calendar size={15} />, run: go('calendar') },
      { id: 'nav-telemetry', group: _t('页面'), label: _t('复盘'), icon: <BarChart3 size={15} />, run: go('telemetry') },
      { id: 'nav-notes', group: _t('页面'), label: _t('笔记'), icon: <FileText size={15} />, run: go('notes') },
      { id: 'nav-due', group: _t('页面'), label: _t('到期事项'), icon: <CalendarClock size={15} />, run: go('due') },
      { id: 'nav-settings', group: _t('页面'), label: _t('设置'), icon: <Settings size={15} />, run: go('settings') },
    ];

    for (const p of projects) {
      list.push({
        id: `p-${p.id}`,
        group: _t('项目'),
        archived: p.status === 'done',
        label: p.title,
        hint: p.stakeholder || (p.tag ? `#${p.tag}` : _t('未分类')),
        icon: <span className="block h-2 w-2 rounded-[var(--radius-dot)]" style={{ background: p.color }} />,
        run: () => {
          openProject(p.id);
          close();
        },
      });
      for (const phase of p.milestones) {
        list.push({
          id: `phase-${p.id}-${phase.id}`, group: _t('阶段'), label: phaseName(phase.title), hint: p.title,
          note: body(phase.goal, phase.summary), archived: p.status === 'done', icon: <Flag size={15} />,
          run: () => { openProject(p.id, phase.id, 'milestones'); close(); },
        });
      }
      for (const d of p.deliverables) {
        list.push({
          id: `delivery-${p.id}-${d.id}`, group: _t('交付物'), label: d.title, hint: p.title,
          note: body(d.outcomeNote), archived: p.status === 'done', icon: <Package size={15} />,
          run: () => { openDeliverable(p.id, d.id); close(); },
        });
      }
    }

    // 新任务追加在列表末尾，这里按新建时间倒序，空查询时列的才是最近的任务
    for (const t of tasks.filter((x) => !x.personalTodoLane).sort((a, b) => b.createdAt - a.createdAt)) {
      const project = t.projectId ? projectById.get(t.projectId) : undefined;
      if (pickingNext && project?.status !== 'active') continue;
      const canFocus = canStartTaskFocus(t, project);
      const details = () => {
        close();
        if (onTaskDetails) onTaskDetails(t.id);
        else openTaskDialog({ taskId: t.id });
      };
      list.push({
        id: `t-${t.id}`,
        group: t.done ? '已完成任务' : canFocus ? '专注' : _t('归档任务'),
        label: t.title,
        hint: project?.title,
        archived: project?.status === 'done',
        openDetails: details,
        icon: canFocus ? <Play size={15} /> : <ListTodo size={15} />,
        run: canFocus ? () => {
          if (cmdkSwitch) {
            void setFocusTarget(t.id);
          } else {
            void startFocus(t.id);
          }
          setView('today');
          close();
        } : details,
      });
    }

    for (const { note: n, lower } of indexedNotes) {
      list.push({
        id: `n-${n.id}`,
        group: _t('笔记'),
        label: n.title || _t('未命名笔记'),
        note: { raw: n.content, lower },
        archived: !!n.projectId && projectById.get(n.projectId)?.status === 'done',
        icon: <FileText size={15} />,
        run: () => {
          openNote(n.id);
          close();
        },
      });
    }

    // 写过字的复盘，最新的在前；只选了心情、情绪的不列
    const year = todayIso().slice(0, 4);
    for (const r of [...dailyReviews].sort((a, b) => b.date.localeCompare(a.date))) {
      const text = body(r.winNote, r.blockerNote, r.nextStepNote);
      if (!text) continue;
      list.push({
        id: `review-${r.date}`,
        group: _t('复盘'),
        label: formatFriendlyDate(r.date),
        hint: r.date.startsWith(year) ? undefined : _t('{0} 年', [r.date.slice(0, 4)]),
        note: text,
        icon: <NotebookPen size={15} />,
        run: () => {
          setReviewTab('day');
          openReview('day', r.date);
          setView('telemetry');
          close();
        },
      });
    }

    return list;
  }, [
    appearance,
    dailyReviews,
    indexedNotes,
    newTask,
    onTaskDetails,
    openDeliverable,
    openNote,
    openProject,
    openReview,
    openTaskDialog,
    projects,
    close,
    setReviewTab,
    setHomeMode,
    setHyperfocusOpen,
    setView,
    settings.homeMode,
    settings.motif,
    startFocus,
    setFocusTarget,
    tasks,
    updateSettings,
    cmdkSwitch,
    pickingNext,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (cmdkSwitch) {
      // 换任务：只列能开始专注的任务，去掉正在专注的这一项
      return actions
        .filter((a) => a.group === '专注' && !a.archived && a.id !== `t-${timer.taskId}`)
        .filter((a) => !q || a.label.toLowerCase().includes(q) || (a.hint?.toLowerCase().includes(q) ?? false))
        .slice(0, 30);
    }
    if (!q) {
      // 空查询：常用操作 + 最近未完成任务
      return [...actions.filter((a) => a.group === '操作'), ...actions.filter((a) => a.group === '专注' && !a.archived).slice(0, 5)];
    }
    const hit = (a: PaletteAction) =>
      a.label.toLowerCase().includes(q) ||
      a.group.toLowerCase().includes(q) ||
      (a.hint?.toLowerCase().includes(q) ?? false) ||
      (a.note?.lower.includes(q) ?? false);
    // 标题命中排在正文命中之前
    const byTitle = actions.filter((a) => a.label.toLowerCase().includes(q));
    const rest = actions.filter((a) => !a.label.toLowerCase().includes(q) && hit(a));
    // 搜不到也不白打字：最后一项总是「记为临时待办」
    const title = query.trim();
    const capture: PaletteAction = {
      id: 'act-capture-todo',
      group: '操作',
      label: _t('记为临时待办：{0}', [title]),
      hint: _t('之后可以归入项目'),
      icon: <ListTodo size={15} />,
      run: () => {
        void useSandglassStore.getState().applyPersonalTodoAction({ kind: 'add', title });
        useSandglassStore.getState().showToast(_t('已记到临时待办（首页「今天要做」里可以归入项目）'));
        close();
      },
    };
    const matches = [...byTitle, ...rest].sort((a, b) => Number(!!a.archived) - Number(!!b.archived));
    return [...matches.slice(0, 30), capture];
  }, [actions, close, cmdkSwitch, query, timer.taskId]);

  const activeIndex = Math.min(active, Math.max(0, filtered.length - 1));

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  return (
    <AnimatePresence>
      {cmdkOpen && (
        <motion.div
          key="cmdk-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={cancelSearch}
          className="fixed inset-0 z-50 flex items-start justify-center pt-24 backdrop-blur-[3px]"
          style={{ background: 'color-mix(in srgb, var(--bg-chamber) 30%, transparent)' }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={cmdkSwitch ? _t('换任务') : _t('搜索或命令')}
            initial={{ opacity: 0, scale: 0.97, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-[var(--radius-xl)]"
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--hairline-strong)',
              boxShadow: 'var(--shadow-float)',
            }}
          >
            <div className="flex items-center gap-3 px-4 py-3.5" style={{ borderBottom: '1px solid var(--hairline)' }}>
              <Search size={17} style={{ color: 'var(--ink-muted)' }} />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={(e) => {
                  if (isImeKey(e.nativeEvent)) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActive((i) => (filtered.length ? (Math.min(i, filtered.length - 1) + 1) % filtered.length : 0));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActive((i) => (filtered.length ? (Math.min(i, filtered.length - 1) - 1 + filtered.length) % filtered.length : 0));
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    const item = filtered[activeIndex];
                    if (e.metaKey || e.ctrlKey) item?.openDetails?.();
                    else item?.run();
                  }
                }}
                role="combobox"
                aria-expanded="true"
                aria-controls="cmdk-list"
                aria-activedescendant={filtered[activeIndex] ? `cmdk-${filtered[activeIndex].id}` : undefined}
                aria-label={cmdkSwitch ? _t('换到哪项任务') : _t('搜索或命令')}
                placeholder={cmdkSwitch ? _t('换到哪项任务…') : _t('搜索任务、项目、阶段、交付物、笔记或复盘…')}
                className="flex-1 bg-transparent text-sm outline-none"
                style={{ color: 'var(--ink-primary)' }}
              />
              <span className="font-mono-num rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[11px]" style={{ border: '1px solid var(--hairline-strong)', color: 'var(--ink-muted)' }}>
                ESC
              </span>
            </div>

            <div ref={listRef} id="cmdk-list" role="listbox" className="max-h-80 overflow-y-auto p-1.5">
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
                  {cmdkSwitch ? _t('没有可以换的任务') : _t('没有匹配的项目、任务、笔记或命令')}
                </div>
              ) : (
                filtered.map((item, idx) => {
                  const on = idx === activeIndex;
                  return (
                    <button
                      key={item.id}
                      id={`cmdk-${item.id}`}
                      data-index={idx}
                      role="option"
                      aria-selected={on}
                      onClick={item.run}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter') return;
                        if (isImeKey(e.nativeEvent)) { e.preventDefault(); return; }
                        if (e.metaKey || e.ctrlKey) {
                          e.preventDefault();
                          item.openDetails?.();
                        }
                      }}
                      onMouseMove={() => active !== idx && setActive(idx)}
                      className="flex w-full items-center gap-3 rounded-[var(--radius-md)] px-3 py-2 text-left text-[13px]"
                      style={{ background: on ? 'var(--accent-soft)' : undefined }}
                    >
                      <span className="flex w-4 justify-center" style={{ color: on ? 'var(--accent-ink)' : 'var(--ink-muted)' }}>
                        {item.icon}
                      </span>
                      <span className="min-w-0 flex-1" style={{ color: 'var(--ink-primary)' }}>
                        <span className="block truncate">{item.label}
                          {item.hint && <span className="ml-2 text-[11.5px] text-[var(--ink-muted)]">{item.hint}</span>}
                        </span>
                        {item.note && <NoteMatch raw={item.note.raw} query={query.trim()} />}
                      </span>
                      {item.archived && <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">{_t('已归档')}</span>}
                      {item.openDetails ? (
                        <span className="flex shrink-0 flex-col text-right text-[10px] text-[var(--ink-muted)]">
                          {item.group === '已完成任务' && <span>{_t('已完成')}</span>}
                          {item.group === '专注' && <span><kbd>↵</kbd> {pickingNext ? _t('选择') : cmdkSwitch ? _t('换任务') : _t('开始专注')}</span>}
                          {item.group !== '专注' ? <span><kbd>↵</kbd> {_t('打开详情')}</span> : <span><kbd>{keys.submit}</kbd> {_t('详情')}</span>}
                        </span>
                      ) : <span className="sg-label shrink-0">{item.group}</span>}
                    </button>
                  );
                })
              )}
            </div>
            <div className="flex gap-3 px-4 py-2 text-[11px]" style={{ borderTop: '1px solid var(--hairline)', color: 'var(--ink-muted)' }}>
              <span>{_t('↑↓ 选择')}</span>
              {cmdkSwitch ? (
                <>
                  <span>{_t('↵ 换到这项任务')}</span>
                  <span>{pickingNext ? _t('选择下一轮任务，点开始后计时') : _t('已专注的时间记给原任务，新任务从头计时')}</span>
                </>
              ) : (
                <>
                  <span>{_t('↵ 执行')}</span>
                  <span>{keys.create} {_t('新建任务')}</span>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** 在原文上截取，保留原始大小写和标点。 */
function NoteMatch({ raw, query }: { raw: string; query: string }) {
  if (!query) return null;
  const pattern = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(pattern, 'iu').exec(raw);
  if (!match) return null;
  const start = match.index;
  const end = start + match[0].length;
  return (
    <span className="mt-0.5 block line-clamp-2 break-words text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">
      {start > 22 && '…'}{raw.slice(Math.max(0, start - 22), start)}
      <mark className="rounded-[var(--radius-sm)] bg-[var(--accent-soft)] font-semibold text-[var(--accent-ink)]">{match[0]}</mark>
      {raw.slice(end, end + 36)}{end + 36 < raw.length && '…'}
    </span>
  );
}
