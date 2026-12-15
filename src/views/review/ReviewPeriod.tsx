import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PageStatus } from '../../components/PageHeaderSlots';
import { Segmented } from '../../components/Segmented';
import { useToday } from '../../hooks/useToday';
import { useSandglassStore } from '../../store/useSandglassStore';
import { formatFriendlyDate, parseIsoDate, shiftIso, shiftMonthIso } from '../../utils/date';
import { weekStartOf } from '../../utils/weeklyReport';
import { ReviewDay } from './ReviewDay';
import { ReviewMonth } from './ReviewMonth';
import { ReviewWeek } from './ReviewWeek';

import { t } from '../../i18n';
type Scope = 'day' | 'week' | 'month';
const SCOPES: Array<{ key: Scope; label: string }> = [{ key: 'day', label: '日' }, { key: 'week', label: '周' }, { key: 'month', label: '月' }];
const STEP = { day: [t('前一天'), t('后一天')], week: [t('上一周'), t('下一周')], month: [t('上个月'), t('下个月')] } as const;

const md = (iso: string) => { const d = parseIsoDate(iso); return t('{0} 月 {1} 日', [d.getMonth() + 1, d.getDate()]); };
const weekText = (start: string) => {
  const end = shiftIso(start, 6);
  return start.slice(5, 7) === end.slice(5, 7) ? t('{0} – {1} 日', [md(start), Number(end.slice(8))]) : `${md(start)} – ${md(end)}`;
};

/** 翻页：往前不限，往后到今天为止；翻到的日子比今天晚时停在今天 */
function period(scope: Scope, date: string, today: string) {
  const min = (iso: string) => (iso > today ? today : iso);
  if (scope === 'day') {
    const tag = date === today ? t(' · 今天') : date === shiftIso(today, -1) ? t(' · 昨天') : '';
    return { status: formatFriendlyDate(date), label: formatFriendlyDate(date) + tag, prev: shiftIso(date, -1), next: date < today ? shiftIso(date, 1) : null };
  }
  if (scope === 'week') {
    const start = weekStartOf(date);
    const thisWeek = weekStartOf(today);
    const tag = start === thisWeek ? t(' · 本周') : start === shiftIso(thisWeek, -7) ? t(' · 上周') : '';
    return { status: weekText(start), label: weekText(start) + tag, prev: shiftIso(date, -7), next: start < thisWeek ? min(shiftIso(date, 7)) : null };
  }
  const text = t('{0} 年 {1} 月', [date.slice(0, 4), Number(date.slice(5, 7))]);
  return { status: text, label: text, prev: shiftMonthIso(date, -1), next: date.slice(0, 7) < today.slice(0, 7) ? min(shiftMonthIso(date, 1)) : null };
}

/** 复盘页签：日 / 周 / 月切换和翻页，可以回看、补写过去任意一天 */
export function ReviewPeriod() {
  const today = useToday();
  const scope = useSandglassStore((s) => s.reviewScope);
  const date = useSandglassStore((s) => s.reviewDate) ?? today;
  const openReview = useSandglassStore((s) => s.openReview);
  const p = period(scope, date, today);
  const nav = 'grid h-7 w-7 place-items-center rounded-[var(--radius-sm)] border border-[var(--hairline-strong)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:hover:bg-transparent';
  return (
    <>
      <PageStatus>{p.status}</PageStatus>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Segmented label={t('复盘范围')} value={scope} options={SCOPES} onChange={(s) => openReview(s, date)} />
        <div className="flex items-center gap-2">
          <button type="button" aria-label={STEP[scope][0]} className={nav} onClick={() => openReview(scope, p.prev)}><ChevronLeft size={14} /></button>
          <b className="num min-w-[9em] text-center text-[13.5px] font-semibold text-[var(--ink-primary)]">{p.label}</b>
          <button type="button" aria-label={STEP[scope][1]} className={nav} disabled={!p.next} onClick={() => p.next && openReview(scope, p.next)}><ChevronRight size={14} /></button>
        </div>
      </div>
      {scope === 'day' ? <ReviewDay key={date} date={date} isToday={date === today} />
        : scope === 'week' ? <ReviewWeek start={weekStartOf(date)} today={today} />
        : <ReviewMonth first={`${date.slice(0, 8)}01`} today={today} />}
    </>
  );
}
