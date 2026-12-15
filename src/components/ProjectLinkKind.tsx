import { BookOpen, FileText, GitFork, Link2, Server } from 'lucide-react';
import { LINK_KIND_LABEL, type ProjectLink } from '../domain/types';

import { t } from '../i18n';
type Kind = ProjectLink['kind'];
const kinds = {
  repo: { icon: GitFork, color: 'var(--proj-3)' },
  doc: { icon: FileText, color: 'var(--proj-5)' },
  paper: { icon: BookOpen, color: 'var(--proj-1)' },
  env: { icon: Server, color: 'var(--proj-2)' },
  other: { icon: Link2, color: 'var(--ink-secondary)' },
};

export function ProjectLinkKind({ kind = 'other', label = false }: { kind?: Kind; label?: boolean }) {
  const { icon: Icon, color } = kinds[kind] ?? kinds.other;
  return <span title={LINK_KIND_LABEL[kind]} className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] px-1 py-0.5 text-[11px] font-semibold"
    style={{ color: `color-mix(in srgb, ${color} 78%, var(--ink-primary))`, background: `color-mix(in srgb, ${color} 12%, transparent)` }}>
    <Icon size={label ? 12 : 13} aria-hidden />
    {label && LINK_KIND_LABEL[kind]}
  </span>;
}

export function LinkKindPicker({ value, onChange }: { value: Kind; onChange: (kind: Kind) => void }) {
  return <div role="group" aria-label={t('链接类型')} className="flex flex-wrap gap-1">
    {(Object.keys(kinds) as Kind[]).map(kind =>
      <button type="button" key={kind} aria-pressed={value === kind} onClick={() => onChange(kind)}
        className="inline-flex rounded-[var(--radius-sm)] p-0.5 hover:bg-[var(--bg-hover)] aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-[var(--ink-secondary)]">
        <ProjectLinkKind kind={kind} label />
      </button>)}
  </div>;
}
