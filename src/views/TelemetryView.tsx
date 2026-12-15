import { useSandglassStore } from '../store/useSandglassStore';
import { ReviewArchive } from './review/ReviewArchive';
import { ReviewData } from './review/ReviewData';
import { ReviewPeriod } from './review/ReviewPeriod';

import { t } from '../i18n';
const tabs = [{ id: 'day', title: t('复盘') }, { id: 'data', title: t('数据') }, { id: 'archive', title: t('档案') }] as const;

export function TelemetryView() {
  const tab = useSandglassStore((s) => s.reviewTab);
  const setTab = useSandglassStore((s) => s.setReviewTab);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div role="tablist" aria-label={t('复盘视角')} className="flex gap-3 border-b border-[var(--hairline)]">
        {tabs.map(({ id, title }, i) => (
          <button key={id} type="button" role="tab" id={`review-tab-${id}`} aria-controls="review-panel" aria-selected={tab === id} tabIndex={tab === id ? 0 : -1}
            className={`border-b-2 px-2 pb-2 text-sm font-semibold ${tab === id ? 'border-[var(--accent)] text-[var(--accent-ink)]' : 'border-transparent text-[var(--ink-muted)]'}`}
            onClick={() => setTab(id)}
            onKeyDown={(e) => {
              const target = { ArrowLeft: (i + 2) % 3, ArrowRight: (i + 1) % 3, Home: 0, End: 2 }[e.key];
              if (target === undefined) return;
              e.preventDefault();
              setTab(tabs[target].id);
              document.getElementById(`review-tab-${tabs[target].id}`)?.focus();
            }}>{title}</button>
        ))}
      </div>
      <div role="tabpanel" id="review-panel" aria-labelledby={`review-tab-${tab}`} className="flex min-w-0 flex-col gap-4">
        {tab === 'day' ? <ReviewPeriod /> : tab === 'data' ? <ReviewData /> : <ReviewArchive />}
      </div>
    </div>
  );
}
