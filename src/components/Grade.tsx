import { useRef, useState, type ReactNode } from 'react';
import { CircleHelp, Coffee } from 'lucide-react';
import { GRADE_THRESHOLDS, gradeTerms } from '../domain/grade';
import type { DayGrade } from '../domain/types';
import { AnchoredPopover } from './AnchoredPopover';

import { t as _t } from '../i18n';
export const REST_NOTE = _t('今天没有安排，也没有专注和推进，不评级。开始专注或完成一项任务后会算');

/** S / A / B / C，或者「休息」 */
export function GradeBadge({ g, onDark = false, size }: { g: Pick<DayGrade, 'grade'>; onDark?: boolean; size?: 'sm' | 'lg' }) {
  const cls = `sg-grade ${size ?? ''} ${onDark ? 'on-dark' : ''}`;
  if (!g.grade) {
    return (
      <span className={cls} data-grade="rest">
        <Coffee size={11} aria-hidden="true" />
        {_t('休息')}
      </span>
    );
  }
  return <span className={cls} data-grade={g.grade}>{g.grade}</span>;
}

/** 投入、完成、推进三行：每行一条进度（满格是这一项拿满），后面写当天的数字 */
export function GradeTerms({ g, onDark = false }: { g: DayGrade; onDark?: boolean }) {
  const ink = onDark ? 'var(--ink-on-dark)' : 'var(--ink-secondary)';
  const muted = onDark ? 'var(--ink-on-dark-muted)' : 'var(--ink-muted)';
  const track = onDark ? 'color-mix(in srgb, var(--ink-on-dark) 14%, transparent)' : 'var(--badge-bg)';
  const fill = onDark ? 'var(--ink-on-dark-accent)' : 'var(--accent)';
  return (
    <div className="grid gap-2.5">
      {gradeTerms(g).map((t) => (
        <div key={t.key} className="grid grid-cols-[34px_60px_minmax(0,1fr)] items-center gap-x-2.5">
          <span className="col-start-1 row-start-1 text-xs font-semibold" style={{ color: t.weight === null ? muted : onDark ? ink : 'var(--ink-primary)' }}>
            {t.label}
          </span>
          <span className="font-mono-num col-start-1 row-start-2 text-[10.5px]" style={{ color: muted }}>
            {t.weight === null ? '—' : `${t.weight}%`}
          </span>
          <span
            aria-hidden="true"
            className="col-start-2 row-span-2 row-start-1 h-1.5 overflow-hidden rounded-[var(--radius-bar)]"
            style={{ background: t.weight === null ? `repeating-linear-gradient(135deg, ${track} 0 3px, transparent 3px 6px)` : track }}
          >
            <i className="block h-full" style={{ width: `${t.value * 100}%`, background: fill }} />
          </span>
          <span className="col-start-3 row-span-2 row-start-1 min-w-0 break-words text-[11.5px] leading-snug" style={{ color: t.weight === null ? muted : ink }}>
            {t.text}
            {t.detail && <span className="block" style={{ color: muted }}>{t.detail}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

/** 点评级打开的说明：总分、三项拆解和档位 */
function GradeCard({ g }: { g: DayGrade }) {
  return (
    <div className="px-1 pb-0.5 pt-0.5">
      <div className="mb-2.5 flex items-center gap-2 border-b border-[var(--hairline)] pb-2.5">
        <GradeBadge g={g} />
        <b className="text-[13px] font-semibold">{_t('推进评级')}</b>
        {g.grade && <span className="font-mono-num ml-auto text-xs font-semibold text-[var(--ink-secondary)]">{g.score} {_t('分')}</span>}
      </div>
      {g.grade ? (
        <>
          <GradeTerms g={g} />
          <p className="font-mono-num mt-2.5 border-t border-[var(--hairline)] pt-2 text-[10.5px] text-[var(--ink-muted)]">{GRADE_THRESHOLDS}</p>
        </>
      ) : (
        <p className="text-[11.5px] leading-relaxed text-[var(--ink-muted)]">{REST_NOTE}</p>
      )}
    </div>
  );
}

/** 评级本身就是按钮，点开看怎么算 */
export function GradeButton({ g, label, size, hint = false, className = '' }: {
  g: DayGrade;
  label?: ReactNode;
  size?: 'sm' | 'lg';
  /** 旁边带个问号 */
  hint?: boolean;
  className?: string;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-expanded={open}
        aria-label={_t('推进评级 {0}，看怎么算', [g.grade ?? '休息'])}
        title={_t('看怎么算')}
        onClick={() => setOpen(!open)}
        className={`inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)] ${className}`}
      >
        {label}
        <GradeBadge g={g} size={size} />
        {hint && <CircleHelp size={12} aria-hidden="true" />}
      </button>
      <AnchoredPopover anchor={anchor} open={open} onClose={() => setOpen(false)} width={330} label={_t('推进评级怎么算')}>
        <GradeCard g={g} />
      </AnchoredPopover>
    </>
  );
}
