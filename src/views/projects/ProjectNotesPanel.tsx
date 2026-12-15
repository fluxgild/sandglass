import { NotePreview } from '../../components/NotePreview';
import { BookOpen, FileText, FlaskConical, NotebookPen, PenLine, Users } from 'lucide-react';
import { EmptyState } from '../../components/EmptyState';
import { NOTE_TEMPLATE_LABEL, type NoteItem, type NoteTemplate } from '../../domain/types';
import { replaceSessionState, useSessionState } from '../../hooks/useSessionState';
import { useSandglassStore } from '../../store/useSandglassStore';
import { formatTimeHHMM, isoDateOfTs } from '../../utils/date';

import { t } from '../../i18n';
const ICON: Record<NoteTemplate, typeof FileText> = {
  quick: FileText,
  experiment: FlaskConical,
  meeting: Users,
  literature: BookOpen,
};

/**
 * 项目里的笔记：左边列表，右边只读预览；要改点「去编辑」到笔记页，页头能「← 回到」这里（S3）。
 * 选中哪篇换页再回来还在。
 */
export function ProjectNotesPanel({ projectId, notes, phase = 'all' }: { projectId: string; notes: NoteItem[]; phase?: string }) {
  const openNote = useSandglassStore((s) => s.openNote);
  const [selectedId, setSelectedId] = useSessionState<string | null>(`projects.note.${projectId}`, notes[0]?.id ?? null);
  const active = notes.find((n) => n.id === selectedId) ?? notes[0] ?? null;

  if (!active) {
    return (
      <EmptyState icon={NotebookPen} className="py-0.5">
        {t('这个项目还没有笔记')}
      </EmptyState>
    );
  }

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(220px,280px)_minmax(0,1fr)]">
      <div className="flex flex-col gap-0.5" aria-label={t('项目笔记')}>
        {notes.map((n) => {
          const Icon = ICON[n.template];
          const on = n.id === active.id;
          return (
            <button
              key={n.id}
              type="button"
              onClick={() => setSelectedId(n.id)}
              aria-pressed={on}
              className="sg-menu-item flex w-full items-center gap-2 text-left"
              data-active={on || undefined}
            >
              <Icon size={12} className="shrink-0" style={{ color: 'var(--ink-muted)' }} />
              <span className={`min-w-0 flex-1 truncate ${on ? 'font-semibold' : ''}`}>{n.title || t('未命名笔记')}</span>
              <span className="font-mono-num shrink-0 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {isoDateOfTs(n.updatedAt).slice(5)}
              </span>
            </button>
          );
        })}
      </div>

      <article
        className="min-w-0 rounded-[var(--radius-lg)] px-5 py-4"
        style={{ background: 'var(--bg-surface)', border: '1px solid var(--hairline)' }}
        aria-label={t('预览：{0}', [active.title || '未命名笔记'])}
      >
        <header className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="sg-display text-lg leading-snug">{active.title || t('未命名笔记')}</h3>
            <p className="font-mono-num mt-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              {NOTE_TEMPLATE_LABEL[active.template]} · {isoDateOfTs(active.updatedAt)} {formatTimeHHMM(active.updatedAt)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              replaceSessionState('notes.editorMode', 'preview', 'edit');
              openNote(active.id);
            }}
            className="px-btn flex h-8 shrink-0 items-center gap-1.5 rounded-[var(--radius-md)] px-3 text-xs font-medium"
            style={{ background: 'var(--bg-surface)' }}
          >
            <PenLine size={13} />
            {t('去编辑')}
          </button>
        </header>
        <NotePreview key={active.id} note={active}
          origin={{ label: active.title || t('项目笔记'), projectTarget: { kind: 'tab', tab: 'notes', phase } }} />
      </article>
    </div>
  );
}
