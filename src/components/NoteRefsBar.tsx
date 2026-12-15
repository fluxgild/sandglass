import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import type { NoteItem, NoteRef } from '../domain/types';
import { noteRefGroups, resolveNoteRef, sameRef } from '../domain/noteRefs';
import { useSandglassStore } from '../store/useSandglassStore';
import { DeliverableChip, MilestoneChip, TaskChip } from './EntityChip';
import { Select, type SelectOption } from './Select';

/**
 * 笔记的「关联」行：把笔记挂到所属项目的阶段 / 任务 / 交付物上（可多选）。
 * 反向在任务弹窗、阶段页与阶段汇报里都能看到这篇笔记。
 */
import { t } from '../i18n';
export function NoteRefsBar({ note, onOpenDeliverable, returnId, returnButton }: {
  note: NoteItem; onOpenDeliverable: (id: string) => void; returnId?: string; returnButton: React.Ref<HTMLButtonElement>;
}) {
  const projects = useSandglassStore((s) => s.projects);
  const tasks = useSandglassStore((s) => s.tasks);
  const updateNote = useSandglassStore((s) => s.updateNote);
  const project = projects.find((p) => p.id === note.projectId);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(!!returnId);
  const [query, setQuery] = useState('');
  // 按钮靠右时弹层改为右对齐，避免溢出容器
  const [alignRight, setAlignRight] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const resolved = useMemo(
    () => note.refs.map((r) => resolveNoteRef(r, project, tasks)).filter((x): x is NonNullable<typeof x> => !!x),
    [note.refs, project, tasks],
  );

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // 关联增减会让按钮换行移动，打开期间每次都重新判断
  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    setAlignRight(rect.left + 320 > window.innerWidth - 16);
  }, [open, resolved.length]);

  const showToast = useSandglassStore((s) => s.showToast);
  const pickable = projects.filter((p) => p.status !== 'done' || p.id === note.projectId);
  const grouped = pickable.some((p) => p.status === 'done');
  const projectOptions: SelectOption[] = [
    { value: '', label: t('不关联项目') },
    ...pickable.map((p) => ({
      value: p.id,
      label: p.title,
      dot: p.color,
      group: grouped ? (p.status === 'done' ? t('已归档') : t('项目')) : undefined,
    })),
  ];
  const projectPicker = (
    <>
      <span className="sg-label mr-0.5">{t('项目')}</span>
      <Select
        ariaLabel={t('笔记所属项目')}
        variant="pill"
        value={note.projectId ?? ''}
        options={projectOptions}
        menuWidth={280}
        className="h-6 max-w-[240px] px-2 text-[11.5px]"
        onChange={(id) => {
          // 关联只在同一项目内有意义：换项目时清掉旧项目的关联
          const hadRefs = note.refs.length > 0 || note.content.includes('](#sg/');
          void updateNote(note.id, { projectId: id || null });
          if (hadRefs) showToast(t('已换项目，原来的关联已清除'));
        }}
      />
    </>
  );

  if (!project && !resolved.length) {
    return (
      <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
        {projectPicker}
        <span className="ml-1">{t('选择所属项目后，可以把这篇笔记关联到它的阶段、任务或交付物。')}</span>
      </div>
    );
  }

  const has = (ref: NoteRef) => note.refs.some((r) => sameRef(r, ref));
  const toggle = (ref: NoteRef) =>
    void updateNote(note.id, { refs: has(ref) ? note.refs.filter((r) => !sameRef(r, ref)) : [...note.refs, ref] });

  const groups = project && open ? noteRefGroups(project, tasks, query) : [];
  const visible = expanded || resolved.length <= 2 ? resolved : [resolved[0], resolved[resolved.length - 1]];

  return (
    <div className="mb-3 flex max-h-36 flex-wrap items-center gap-1.5" style={{ overflowY: expanded && !open ? 'auto' : undefined }}>
      {projectPicker}
      <span aria-hidden="true" className="mx-1.5 h-3.5 w-px" style={{ background: 'var(--hairline-strong)' }} />
      <span className="sg-label mr-1">{t('关联')}</span>
      {resolved.length === 0 && (
        <span className="text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
          {t('还没关联——挂到阶段 / 任务 / 交付物上，复盘和阶段汇报会自动带上它')}
        </span>
      )}
      {visible.map(({ ref, label }) => (
        <span key={`${ref.kind}:${ref.id}`} className="group inline-flex min-w-0 max-w-[min(220px,42%)] items-center">
          {ref.kind === 'milestone' ? (
            <MilestoneChip label={label} color={project?.color ?? 'var(--accent)'} />
          ) : ref.kind === 'deliverable' ? (
            <button type="button" tabIndex={0} className="inline-flex min-w-0 items-center gap-1 text-xs text-[var(--accent-ink)]"
              ref={returnId === ref.id ? returnButton : undefined} onClick={() => onOpenDeliverable(ref.id)}>
              <span className="shrink-0">{t('服务于')}</span> <DeliverableChip label={label} />{ref.evidence && <span className="shrink-0">{t('· 验收依据')}</span>}
            </button>
          ) : (
            <TaskChip label={label} />
          )}
          <button
            type="button"
            onClick={() => toggle(ref)}
            aria-label={t('取消关联：{0}', [label])}
            className="ml-0.5 rounded p-0.5 opacity-40 transition-opacity hover:bg-[var(--bg-hover)] group-hover:opacity-100"
            style={{ color: 'var(--ink-muted)' }}
          >
            <X size={11} />
          </button>
        </span>
      ))}

      {resolved.length > 2 && (
        <button type="button" className="sg-link h-6 px-1 text-xs" aria-expanded={expanded}
          aria-label={expanded ? t('收起关联') : t('显示其余 ') + (resolved.length - 2) + t(' 项关联')}
          onClick={() => setExpanded(!expanded)}>
          {expanded ? t('收起') : '+' + (resolved.length - 2)}
        </button>
      )}
      {project && <div ref={panelRef} className="relative">
        <button
          type="button"
          ref={buttonRef}
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex h-6 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-[11.5px] font-medium hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--accent-ink)' }}
        >
          <Plus size={12} />
          {t('关联')}
        </button>
        {open && (
          <div
            role="dialog"
            aria-label={t('选择要关联的阶段、交付物或任务')}
            className={`absolute top-8 z-30 ${alignRight ? 'right-0' : 'left-0'} flex max-h-[360px] w-[320px] flex-col rounded-[var(--radius-lg)] p-2`}
            style={{ background: 'var(--bg-popover)', border: '1px solid var(--hairline-strong)', boxShadow: 'var(--shadow-float)' }}
          >
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('在「{0}」里搜索', [project.title])}
              className="mb-1.5 rounded-[var(--radius-sm)] px-2 py-1.5 text-xs outline-none"
            />
            <div className="min-h-0 flex-1 overflow-y-auto">
              {groups.map((g) =>
                g.items.length === 0 ? null : (
                  <div key={g.title} className="mb-1">
                    <div className="sg-label px-1.5 pb-0.5 pt-1.5">{g.title}</div>
                    {g.items.map((o) => {
                      const on = has(o.ref);
                      return (
                        <button
                          key={o.ref.id}
                          type="button"
                          onClick={() => toggle(o.ref)}
                          className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-1.5 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)]"
                          style={{ color: o.done ? 'var(--ink-muted)' : 'var(--ink-primary)' }}
                        >
                          <span
                            className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px]"
                            style={{
                              border: `1.5px solid ${on ? 'var(--accent)' : 'var(--hairline-strong)'}`,
                              background: on ? 'var(--accent)' : 'transparent',
                              color: 'var(--on-accent)',
                            }}
                          >
                            {on && <Check size={9} strokeWidth={3.5} />}
                          </span>
                          <span className="truncate">{o.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ),
              )}
              {groups.every((g) => g.items.length === 0) && (
                <p className="px-1.5 py-3 text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {t('没有匹配的阶段、交付物或任务')}
                </p>
              )}
            </div>
          </div>
        )}
      </div>}
    </div>
  );
}
