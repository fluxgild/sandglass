import { useRef, useState } from 'react';
import { AnchoredPopover } from '../../components/AnchoredPopover';
import { CURRENCIES, parseDueAmount } from '../../domain/dueItems';
import type { DueCategory, DueItem } from '../../domain/types';
import { useSandglassStore } from '../../store/useSandglassStore';
import { DUE_COLOR, DUE_ICON } from './dueIcons';

/** 类别图标：浅底小方块，到期页、首页、菜单栏共用 */
import { t } from '../../i18n';
export function DueIcon({ category, size = 26 }: { category: DueCategory; size?: number }) {
  const Icon = DUE_ICON[category];
  const color = DUE_COLOR[category];
  return (
    <span
      aria-hidden="true"
      className="grid shrink-0 place-items-center rounded-[var(--radius-md)]"
      style={{ width: size, height: size, background: `color-mix(in srgb, ${color} 13%, transparent)`, color: `color-mix(in srgb, ${color} 80%, var(--ink-primary))` }}
    >
      <Icon size={Math.round(size * 0.54)} />
    </span>
  );
}

const settleLabel = (item: DueItem) =>
  item.cycle === 'none' ? t('已处理') : item.category === 'loan' ? '已还' : item.category === 'bill' ? t('已缴') : t('已续费');

const buttonClass = 'px-btn flex h-7 shrink-0 items-center rounded-[var(--radius-btn)] px-2.5 text-xs font-medium';

/** 「已续费 / 已还 / 已处理」：金额固定的点了直接滚到下一期；金额不固定的先问这期多少 */
export function SettleButton({ item, className = '' }: { item: DueItem; className?: string }) {
  const settle = useSandglassStore((s) => s.settleDueItem);
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const label = settleLabel(item);
  const ask = item.amount === null;
  const amount = parseDueAmount(draft);
  const valid = amount === null || Number.isFinite(amount);
  const submit = () => {
    settle(item.id, amount);
    setOpen(false);
    setDraft('');
  };
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-expanded={ask ? open : undefined}
        onClick={() => (ask ? setOpen(!open) : settle(item.id))}
        className={`${buttonClass} ${className}`}
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--accent)', color: 'var(--accent-ink)' }}
      >
        {label}
      </button>
      {ask && (
        <AnchoredPopover anchor={anchor} open={open} onClose={() => setOpen(false)} width={240} label={t('「{0}」这期多少', [item.title])}>
          <form data-unsaved={!!draft.trim() || undefined}
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) submit();
            }}
          >
            <div className="mb-1.5 text-xs font-semibold">{t('这期')}{label === '已还' ? '还' : '付'}{t('了多少')}</div>
            <label className="flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--field-border)] bg-[var(--bg-field)] px-2.5 text-[13px] focus-within:border-[var(--accent)]">
              <span style={{ color: 'var(--ink-muted)' }}>{CURRENCIES[item.currency].symbol}</span>
              <input
                autoFocus
                inputMode="decimal"
                aria-label={t('金额')}
                value={draft}
                aria-invalid={!valid}
                onChange={(e) => setDraft(e.target.value)}
                className="font-mono-num min-w-0 flex-1 bg-transparent outline-none"
              />
            </label>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>{item.cycle === 'none' ? t('不填也行，只标为已处理') : t('不填也行，只滚到下一期')}</span>
              <button type="submit" disabled={!valid} className="disabled:opacity-50 px-btn-primary h-7 rounded-[var(--radius-btn)] px-2.5 text-xs font-semibold" style={{ background: 'var(--accent)' }}>
                {t('记下')}
              </button>
            </div>
          </form>
        </AnchoredPopover>
      )}
    </>
  );
}
