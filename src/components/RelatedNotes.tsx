import { BookOpen, FileText, FlaskConical, PenLine, Users, NotebookPen } from 'lucide-react';
import type { NoteItem, NoteTemplate } from '../domain/types';
import { formatTimeHHMM, isoDateOfTs } from '../utils/date';
import { EmptyState } from './EmptyState';

import { t } from '../i18n';
const ICON: Record<NoteTemplate, typeof FileText> = {
  quick: FileText,
  experiment: FlaskConical,
  meeting: Users,
  literature: BookOpen,
};

/** 「相关笔记」列表：任务弹窗与阶段页共用。点标题打开笔记，「写一篇」新建并自动关联。 */
export function RelatedNotes({
  notes,
  onOpen,
  onCreate,
  emptyText = t('还没有相关笔记'),
  limit = 5,
  showHeading = true,
}: {
  notes: NoteItem[];
  onOpen: (id: string) => void;
  onCreate?: () => void;
  emptyText?: string;
  limit?: number;
  showHeading?: boolean;
}) {
  return (
    <div>
      {(showHeading || onCreate) && (
        <div className="mb-1.5 flex items-center justify-between">
          {showHeading && <span className="sg-label">{t('相关笔记')} {notes.length}</span>}
          {onCreate && (
            <button type="button" onClick={onCreate} className="sg-link flex items-center gap-1">
              <PenLine size={11} />
              {t('写一篇')}
            </button>
          )}
        </div>
      )}
      {notes.length === 0 ? (
        <EmptyState icon={NotebookPen} className="py-0.5">
          {emptyText}
        </EmptyState>
      ) : (
        <div className="flex flex-col">
          {notes.slice(0, limit).map((n) => {
            const Icon = ICON[n.template];
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => onOpen(n.id)}
                className="sg-row flex items-center gap-2 py-1.5 text-left text-xs hover:text-[var(--accent-ink)]"
              >
                <Icon size={12} className="shrink-0" style={{ color: 'var(--ink-muted)' }} />
                <span className="min-w-0 flex-1 truncate">{n.title || t('未命名笔记')}</span>
                <span className="num shrink-0 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {isoDateOfTs(n.updatedAt).slice(5)} {formatTimeHHMM(n.updatedAt)}
                </span>
              </button>
            );
          })}
          {notes.length > limit && (
            <span className="pt-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              {t('还有 {0} 篇，可在笔记页「按项目」查看', [notes.length - limit])}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
