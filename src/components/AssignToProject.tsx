import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, FolderInput } from 'lucide-react';
import { phaseCode, phaseName } from '../domain/phase';
import type { Project } from '../domain/types';
import { useSandglassStore } from '../store/useSandglassStore';

/**
 * 把临时待办归入项目：先选项目，再选阶段（默认当前阶段，也可以不指定）。
 * 菜单挂到 body，菜单栏面板和首页列表里都不会被裁掉。
 */
import { t as _t } from '../i18n';
export function AssignToProject({
  taskId,
  title,
  compact = false,
}: {
  taskId: string;
  title: string;
  compact?: boolean;
}) {
  const projects = useSandglassStore((s) => s.projects);
  const apply = useSandglassStore((s) => s.applyPersonalTodoAction);
  const showToast = useSandglassStore((s) => s.showToast);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [project, setProject] = useState<Project | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean; maxHeight: number } | null>(null);
  const available = projects.filter((p) => p.status !== 'done');

  const close = () => {
    setOpen(false);
    setProject(null);
  };

  const toggle = () => {
    if (open) return close();
    const r = triggerRef.current?.getBoundingClientRect();
    if (!r) return;
    const width = 260;
    const below = window.innerHeight - r.bottom - 8;
    const up = below < 220 && r.top > below;
    setPos({
      left: Math.min(Math.max(8, r.right - width), window.innerWidth - width - 8),
      top: up ? r.top - 6 : r.bottom + 6,
      up,
      maxHeight: Math.max(140, Math.min(320, (up ? r.top : below) - 8)),
    });
    setProject(null);
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (project) setProject(null);
      else close();
    };
    const onScroll = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, project]);

  const assign = async (p: Project, milestoneId: string | null) => {
    close();
    try {
      await apply({ kind: 'assign', taskId, projectId: p.id, milestoneId });
      const idx = p.milestones.findIndex((m) => m.id === milestoneId);
      showToast(_t('已归入「{0}」{1}', [p.title, idx >= 0 ? ` › ${phaseCode(idx)}` : '']));
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error));
    }
  };

  const pickProject = (p: Project) => {
    if (p.milestones.length === 0) void assign(p, null);
    else setProject(p);
  };

  if (available.length === 0) return null;
  const currentIdx = project ? project.milestones.findIndex((m) => !m.done) : -1;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={_t('归入项目：{0}', [title])}
        title={_t('归入项目和阶段')}
        className={`flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--accent-ink)] ${
          compact ? 'h-6 w-6 justify-center' : 'h-6 px-1.5'
        }`}
        style={{ color: open ? 'var(--accent-ink)' : 'var(--ink-muted)', background: open ? 'var(--accent-soft)' : undefined }}
      >
        <FolderInput size={13} aria-hidden="true" />
        {!compact && _t('归入')}
      </button>
      {createPortal(
        <AnimatePresence>
          {open && pos && (
            <motion.div
              ref={menuRef}
              role="menu"
              aria-label={project ? _t('选择「{0}」的阶段', [project.title]) : _t('选择项目')}
              initial={{ opacity: 0, y: pos.up ? 4 : -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.1 } }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="sg-menu fixed z-[90] flex w-[260px] flex-col overflow-hidden"
              style={{
                left: pos.left,
                maxHeight: pos.maxHeight,
                ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }),
                transformOrigin: pos.up ? 'bottom right' : 'top right',
              }}
            >
              {project ? (
                <>
                  <button
                    type="button"
                    onClick={() => setProject(null)}
                    className="flex items-center gap-1.5 px-2.5 py-2 text-left text-[11.5px] font-medium hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--ink-secondary)', borderBottom: '1px solid var(--hairline)' }}
                  >
                    <ChevronLeft size={13} aria-hidden="true" />
                    <span className="h-2 w-2 shrink-0 rounded-[var(--radius-dot)]" style={{ background: project.color }} />
                    <span className="min-w-0 flex-1 truncate">{project.title}</span>
                  </button>
                  <div className="min-h-0 overflow-y-auto overscroll-contain p-1">
                    {project.milestones.map((m, i) => (
                      <button
                        key={m.id}
                        type="button"
                        role="menuitem"
                        autoFocus={i === Math.max(0, currentIdx)}
                        onClick={() => void assign(project, m.id)}
                        className="sg-menu-item w-full text-left hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)]"
                        style={{ opacity: m.done ? 0.55 : 1 }}
                      >
                        <span
                          className="font-mono-num shrink-0 rounded-[var(--radius-sm)] px-1 text-[10.5px]"
                          style={{ border: `1px solid ${project.color}`, color: 'var(--ink-secondary)' }}
                        >
                          {phaseCode(i)}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{phaseName(m.title)}</span>
                        {i === currentIdx && <span className="shrink-0 text-[10.5px] text-[var(--accent-ink)]">{_t('当前')}</span>}
                        {m.done && <span className="shrink-0 text-[10.5px] text-[var(--ink-muted)]">{_t('已完成')}</span>}
                      </button>
                    ))}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void assign(project, null)}
                      className="sg-menu-item mt-1 w-full text-left text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]"
                      style={{ borderTop: '1px solid var(--hairline)', borderRadius: 0 }}
                    >
                      {_t('不指定阶段')}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="sg-menu-group px-2.5 pt-2">{_t('归入哪个项目')}</div>
                  <div className="min-h-0 overflow-y-auto overscroll-contain p-1 pt-0">
                    {available.map((p, i) => (
                      <button
                        key={p.id}
                        type="button"
                        role="menuitem"
                        autoFocus={i === 0}
                        onClick={() => pickProject(p)}
                        className="sg-menu-item w-full text-left hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)]"
                      >
                        <span className="h-2 w-2 shrink-0 rounded-[var(--radius-dot)]" style={{ background: p.color }} />
                        <span className="min-w-0 flex-1 truncate" title={p.title}>{p.title}</span>
                        {p.milestones.length > 0 && <ChevronRight size={13} aria-hidden="true" className="shrink-0 opacity-50" />}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
