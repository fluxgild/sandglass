import { keys } from '../platform/system';
import { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { normalizePhaseDays, projectTagUsage, templateDays, type ProjectTemplate } from '../domain/projectTemplates';
import { uid, useSandglassStore } from '../store/useSandglassStore';
import { isImeKey } from '../utils/ime';

import { t as _t } from '../i18n';
const fieldStyle = { background: 'var(--bg-field, var(--badge-bg))', border: '1px solid var(--hairline)', color: 'var(--ink-primary)' };

/** 失焦或回车才提交的文本框：避免每敲一个字就写一次库 */
function CommitInput({
  value,
  onCommit,
  className,
  ariaLabel,
  type = 'text',
  placeholder,
}: {
  value: string;
  onCommit: (v: string) => void;
  className?: string;
  ariaLabel: string;
  type?: 'text' | 'number';
  placeholder?: string;
}) {
  return (
    <input
      key={value}
      type={type}
      defaultValue={value}
      aria-label={ariaLabel}
      placeholder={placeholder}
      min={type === 'number' ? 1 : undefined}
      onBlur={(e) => {
        const v = e.currentTarget.value.trim();
        // 先复位：提交成功后 value 变了会按 key 重挂载显示新值；被拒绝（如重名）则回到原值
        e.currentTarget.value = value;
        if (v && v !== value) onCommit(v);
      }}
      onKeyDown={(e) => {
        if (isImeKey(e.nativeEvent)) return;
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.currentTarget.value = value;
          e.currentTarget.blur();
        }
      }}
      className={`rounded-[var(--radius-sm)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)] ${className ?? ''}`}
      style={fieldStyle}
    />
  );
}

function TagManager() {
  const tags = useSandglassStore((s) => s.settings.projectTags);
  const templates = useSandglassStore((s) => s.settings.projectTemplates);
  const projects = useSandglassStore((s) => s.projects);
  const { addProjectTag, renameProjectTag, deleteProjectTag } = useSandglassStore();
  const [draft, setDraft] = useState('');

  return (
    <div className="flex flex-wrap items-center gap-2">
      {tags.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] py-0.5 pl-1 pr-1 text-xs" style={{ background: 'var(--badge-bg)' }}>
          <span style={{ color: 'var(--ink-muted)' }}>#</span>
          <CommitInput value={t} ariaLabel={_t('重命名分类 {0}', [t])} className="w-[5.5em] !border-transparent !bg-transparent !px-0.5" onCommit={(v) => void renameProjectTag(t, v)} />
          <span className="font-mono-num whitespace-nowrap text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
            {projectTagUsage(t, projects, templates).label}
          </span>
          <button type="button" onClick={() => void deleteProjectTag(t)} aria-label={_t('删除分类 {0}', [t])} className="rounded p-0.5 hover:bg-[var(--bg-hover)]" style={{ color: 'var(--ink-muted)' }}>
            <X size={11} />
          </button>
        </span>
      ))}
      <form data-unsaved={!!draft.trim() || undefined}
        className="inline-flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          void addProjectTag(draft).then(() => setDraft(''));
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={_t('新分类')}
          aria-label={_t('新分类名称')}
          className="w-24 rounded-[var(--radius-sm)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
          style={fieldStyle}
        />
        <button type="submit" disabled={!draft.trim()} className="rounded-[var(--radius-sm)] p-1 hover:bg-[var(--bg-hover)] disabled:opacity-35" aria-label={_t('添加分类')}>
          <Plus size={14} />
        </button>
      </form>
    </div>
  );
}

function TemplateCard({ tpl, onChange, onDelete }: { tpl: ProjectTemplate; onChange: (next: ProjectTemplate) => void; onDelete: () => void }) {
  const setPhase = (i: number, patch: Partial<ProjectTemplate['phases'][number]>) =>
    onChange({ ...tpl, phases: tpl.phases.map((p, idx) => (idx === i ? { ...p, ...patch } : p)) });

  return (
    <div className="rounded-[var(--radius-md)] p-3" style={{ background: 'var(--bg-surface)', border: '1px solid var(--hairline)' }}>
      <div className="flex items-center gap-2">
        <CommitInput value={tpl.name} ariaLabel={_t('模板名称')} className="min-w-0 flex-1 font-semibold" onCommit={(v) => onChange({ ...tpl, name: v })} />
        <span className="font-mono-num shrink-0 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
          {_t('{0} 段 · {1} 天', [tpl.phases.length, templateDays(tpl)])}
        </span>
        <button type="button" onClick={onDelete} aria-label={_t('删除模板 {0}', [tpl.name])} className="rounded p-1 hover:bg-[var(--bg-hover)]" style={{ color: 'var(--ink-muted)' }}>
          <Trash2 size={13} />
        </button>
      </div>
      <ol className="mt-2 flex flex-col gap-1.5">
        {tpl.phases.map((p, i) => (
          <li key={`${i}-${p.title}`} className="flex items-center gap-2 text-xs">
            <span className="font-mono-num w-5 shrink-0 text-right text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              {i + 1}
            </span>
            <CommitInput value={p.title} ariaLabel={_t('第 {0} 段名称', [i + 1])} className="min-w-0 flex-1" onCommit={(v) => setPhase(i, { title: v })} />
            <CommitInput
              type="number"
              value={String(p.days)}
              ariaLabel={_t('第 {0} 段天数', [i + 1])}
              className="font-mono-num w-16 text-right"
              onCommit={(v) => setPhase(i, { days: normalizePhaseDays(v) })}
            />
            <span className="shrink-0 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              {_t('天')}
            </span>
            <button
              type="button"
              onClick={() => onChange({ ...tpl, phases: tpl.phases.filter((_, idx) => idx !== i) })}
              aria-label={_t('删除第 {0} 段', [i + 1])}
              className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--ink-muted)' }}
            >
              <X size={12} />
            </button>
          </li>
        ))}
      </ol>
      <button
        type="button"
        onClick={() => onChange({ ...tpl, phases: [...tpl.phases, { title: _t('阶段 {0}', [tpl.phases.length + 1]), days: 7 }] })}
        className="mt-2 inline-flex items-center gap-1 pl-7 text-[11.5px] hover:text-[var(--accent-ink)]"
        style={{ color: 'var(--ink-muted)' }}
      >
        <Plus size={12} />
        {_t('加一段')}
      </button>
    </div>
  );
}

function TemplateManager() {
  const templates = useSandglassStore((s) => s.settings.projectTemplates);
  const { updateSettings, requestConfirm } = useSandglassStore();

  const save = (next: ProjectTemplate[]) => void updateSettings({ projectTemplates: next });

  return (
    <div className="flex flex-col gap-2.5">
      <div className="grid gap-2.5 md:grid-cols-2">
        {templates.map((t) => (
          <TemplateCard
            key={t.id}
            tpl={t}
            onChange={(next) => save(templates.map((x) => (x.id === t.id ? next : x)))}
            onDelete={async () => {
              const ok = await requestConfirm({
                title: _t('删除模板「{0}」？', [t.name]),
                message: _t('已经用它建好的项目不受影响。'),
                confirmLabel: _t('删除'),
                danger: true,
              });
              if (ok) save(templates.filter((x) => x.id !== t.id));
            }}
          />
        ))}
      </div>
      <button
        type="button"
        onClick={() => save([...templates, { id: uid('tpl'), name: _t('新模板'), phases: [{ title: _t('阶段 1'), days: 7 }] }])}
        className="inline-flex items-center gap-1 self-start rounded-[var(--radius-md)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
        style={{ border: '1px dashed var(--hairline-strong)', color: 'var(--ink-secondary)' }}
      >
        <Plus size={13} />
        {_t('新模板')}
      </button>
    </div>
  );
}

export function ProjectCatalogSettings() {
  return (
    <>
      <div className="py-3">
        <div className="mb-2 text-[13px]" style={{ color: 'var(--ink-primary)' }}>
          {_t('分类')}
        </div>
        <div className="mb-2.5 text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
          {_t('分类会显示在甘特图和')} {keys.search} {_t('里。点名称可改名，使用该分类的项目和模板会一起更新。')}
        </div>
        <TagManager />
      </div>
      <div className="py-3">
        <div className="mb-2 text-[13px]" style={{ color: 'var(--ink-primary)' }}>
          {_t('阶段模板')}
        </div>
        <div className="mb-2.5 text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
          {_t('新建项目或追加阶段时可预览排期。模板里的交付物在各阶段最后一天到期。')}
        </div>
        <TemplateManager />
      </div>
    </>
  );
}
