/** 补记成果的时长（选填，分钟）：不填就只记成果，不记专注（R4） */
import { t } from '../i18n';
export function QuickWinMinutes({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex shrink-0 items-center gap-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 3))}
        inputMode="numeric"
        placeholder={t('选填')}
        aria-label={t('补记时长（分钟）')}
        className="font-mono-num w-7 bg-transparent text-right text-xs outline-none"
        style={{ color: 'var(--ink-primary)' }}
      />
      {t('分钟')}
    </label>
  );
}
