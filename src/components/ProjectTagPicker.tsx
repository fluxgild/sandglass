import { useEffect, useRef, useState } from 'react';
import { Plus, Settings2 } from 'lucide-react';
import { useSandglassStore } from '../store/useSandglassStore';
import { isImeKey } from '../utils/ime';

import { t as _t } from '../i18n';
const chip = (on: boolean) => ({
  background: on ? 'var(--accent-soft)' : 'var(--badge-bg)',
  color: on ? 'var(--accent-ink)' : 'var(--ink-secondary)',
});

/** 分类胶囊组：设置里的分类 + 「未分类」+ 就地新建 */
export function ProjectTagChips({ value, onChange }: { value: string; onChange: (tag: string) => void }) {
  const tags = useSandglassStore((s) => s.settings.projectTags);
  const addProjectTag = useSandglassStore((s) => s.addProjectTag);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');

  const commit = async () => {
    const tag = await addProjectTag(draft);
    if (tag) onChange(tag);
    setDraft('');
    setAdding(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tags.map((t) => (
        <button key={t} type="button" onClick={() => onChange(t)} aria-pressed={value === t} className="rounded-[var(--radius-sm)] px-2.5 py-1 font-medium" style={chip(value === t)}>
          #{t}
        </button>
      ))}
      <button type="button" onClick={() => onChange('')} aria-pressed={value === ''} className="rounded-[var(--radius-sm)] px-2.5 py-1 font-medium" style={chip(value === '')}>
        {_t('未分类')}
      </button>
      {adding ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(e) => {
            if (isImeKey(e.nativeEvent)) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              void commit();
            }
            if (e.key === 'Escape') {
              e.stopPropagation();
              setDraft('');
              setAdding(false);
            }
          }}
          placeholder={_t('新分类名')}
          className="w-24 rounded-[var(--radius-sm)] px-2 py-1 outline-none"
          style={{ background: 'var(--bg-surface)', border: '1px solid var(--accent)', color: 'var(--ink-primary)' }}
        />
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="inline-flex items-center gap-0.5 rounded-[var(--radius-sm)] px-2 py-1 font-medium"
          style={{ border: '1px dashed var(--hairline-strong, var(--hairline))', color: 'var(--ink-muted)' }}
        >
          <Plus size={11} />
          {_t('新分类')}
        </button>
      )}
    </div>
  );
}

/** 项目页头部的分类标签：点开就地换分类 */
export function ProjectTagMenu({ projectId, tag }: { projectId: string; tag: string }) {
  const updateProject = useSandglassStore((s) => s.updateProject);
  const jumpTo = useSandglassStore((s) => s.jumpTo);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (isImeKey(e)) return;
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={_t('分类：用于首页筛选，点击更换')}
        aria-expanded={open}
        className="rounded-[var(--radius-sm)] px-2 py-0.5 text-[11px] font-semibold transition-opacity hover:opacity-80"
        style={tag ? { background: 'var(--accent-soft)', color: 'var(--accent-ink)' } : { border: '1px dashed var(--hairline)', color: 'var(--ink-muted)' }}
      >
        {tag ? `#${tag}` : _t('未分类')}
      </button>
      {open && (
        <div
          className="absolute left-0 top-full z-30 mt-1.5 w-[300px] rounded-[var(--radius-md)] p-3 text-xs"
          style={{ background: 'var(--bg-elevated, var(--bg-surface))', border: '1px solid var(--hairline)', boxShadow: 'var(--shadow-pop, var(--shadow-card))' }}
        >
          <ProjectTagChips
            value={tag}
            onChange={(next) => {
              void updateProject(projectId, { tag: next });
              setOpen(false);
            }}
          />
          <button
            type="button"
            onClick={() => jumpTo('settings')}
            className="mt-3 inline-flex items-center gap-1 text-[11px] hover:text-[var(--accent-ink)]"
            style={{ color: 'var(--ink-muted)' }}
          >
            <Settings2 size={11} />
            {_t('在设置里管理分类与模板')}
          </button>
        </div>
      )}
    </div>
  );
}
