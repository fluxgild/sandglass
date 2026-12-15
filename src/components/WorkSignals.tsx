import type { MapSignal } from '../domain/panorama';
import type { WorkCounts } from '../domain/workProgress';
import { StatusMark } from './StatusMark';

import { t } from '../i18n';
const signals = [
  { key: 'blocked', label: t('受阻'), hint: t('受阻任务') },
  { key: 'rework', label: t('返工'), hint: t('需返工的交付物') },
  { key: 'review', label: '待验收', hint: t('待验收的交付物') },
] as const;

export function WorkSignals({ row, compact = false, onPick }: {
  row: WorkCounts; compact?: boolean; onPick?: (signal: MapSignal) => void;
}) {
  if (!row.blocked && !row.rework && !row.review) return null;
  return <span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-[11px]">
    {signals.map(({ key, label, hint }) => {
      if (!row[key]) return null;
      const title = hint + ' ' + row[key];
      const className = 'inline-flex items-center gap-0.5 ' + (key === 'review' ? 'text-[var(--warning)]' : 'text-[var(--danger)]');
      const content = <><StatusMark status={key} size={12} /><span className={compact ? 'sr-only' : undefined}>{label}</span> {row[key]}</>;
      return onPick ? <button key={key} type="button" data-signal={key} className={className} title={t('聚焦') + title}
        aria-label={t('聚焦') + label + ' ' + row[key]} onClick={() => onPick(key)}>{content}</button> :
        <span key={key} title={title} className={className}>{content}</span>;
    })}
  </span>;
}
