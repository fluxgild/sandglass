import { useRef, useState, type ReactNode } from 'react';
import { CircleHelp } from 'lucide-react';
import { AnchoredPopover } from '../../components/AnchoredPopover';

/** 问号或「怎么算的」：点开看算法 */
import { t } from '../../i18n';
export function HowButton({ label, how, text }: { label: string; how: ReactNode; text?: string }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-expanded={open}
        aria-label={t('{0}怎么算的', [label])}
        onClick={() => setOpen(!open)}
        className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] px-1 py-0.5 text-[11px] text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-secondary)]"
      >
        <CircleHelp size={12} aria-hidden="true" />
        {text}
      </button>
      <AnchoredPopover anchor={anchor} open={open} onClose={() => setOpen(false)} width={280} label={t('{0}怎么算的', [label])}>
        <p className="px-1 py-0.5 text-xs leading-relaxed text-[var(--ink-secondary)]">{how}</p>
      </AnchoredPopover>
    </>
  );
}

/** 数据页的一张图：标题和范围、图、底部一句结论和「怎么算的」 */
export function DataCard({ title, sub, note, how, children, className = '' }: {
  title: string;
  sub?: ReactNode;
  note: string;
  how: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-label={title} className={`sg-l1 flex min-w-0 flex-col p-4 ${className}`}>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h3 className="text-[13px] font-semibold text-[var(--ink-primary)]">{title}</h3>
        {sub && <span className="num text-[11px] text-[var(--ink-muted)]">{sub}</span>}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-dashed border-[var(--hairline-strong)] pt-2.5">
        <span className="min-w-0 text-xs text-[var(--accent-ink)]">{note}</span>
        <HowButton label={title} how={how} text={t('怎么算的')} />
      </div>
    </section>
  );
}
