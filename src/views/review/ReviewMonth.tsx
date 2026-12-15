import { useMemo } from 'react';
import { GradeBadge } from '../../components/Grade';
import { MoodIcon } from '../../components/Mood';
import { layerTitle, MOTIFS } from '../../domain/motifs';
import { reviewRange } from '../../domain/reviewRange';
import { dueSpend } from '../../domain/dueItems';
import { useTodayStats } from '../../hooks/useTodayStats';
import { useSandglassStore } from '../../store/useSandglassStore';
import { formatHoursShort, getMonthGrid, shiftIso, shiftMonthIso } from '../../utils/date';
import { RangeLayerCard } from './RangeLayerCard';

import { t } from '../../i18n';
import { live } from '../../i18n/live';
const WEEKDAYS = live(() => ['一', '二', '三', '四', '五', '六', '日'].map((d) => t(d)));
/** 热力 4 档：到每日目标是最深一档 */
const HEAT = [22, 42, 64, 88];
const heat = (level: number) => `color-mix(in srgb, var(--heat-2) ${HEAT[level - 1]}%, var(--bg-surface))`;

/** 复盘 · 月：月历格子按专注时长上热力色，写时长、评级、心情；点一格进「日」 */
export function ReviewMonth({ first, today }: { first: string; today: string }) {
  const live = useTodayStats();
  const projects = useSandglassStore((s) => s.projects);
  const tasks = useSandglassStore((s) => s.tasks);
  const focusSessions = useSandglassStore((s) => s.focusSessions);
  const dailyReviews = useSandglassStore((s) => s.dailyReviews);
  const dayGrades = useSandglassStore((s) => s.dayGrades);
  const settings = useSandglassStore((s) => s.settings);
  const dueItems = useSandglassStore((s) => s.dueItems);
  const openReview = useSandglassStore((s) => s.openReview);
  const goal = Math.max(60, Math.round(settings.dailyGoalHours * 60));
  const end = shiftIso(shiftMonthIso(first, 1), -1);

  const range = useMemo(
    () => reviewRange({ projects, tasks, focusSessions, dailyReviews, dayGrades }, first, end, { start: shiftMonthIso(first, -1), end: shiftIso(first, -1) }, live),
    [dailyReviews, dayGrades, end, first, focusSessions, live, projects, tasks],
  );
  const days = new Map(range.days.map((d) => [d.date, d]));

  return (
    <div className="@container">
      <div className="grid items-start gap-4 @min-[640px]:grid-cols-[minmax(0,1fr)_minmax(270px,32%)]">
        <section className="min-w-0" aria-label={t('这个月')}>
          <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-[11px] text-[var(--ink-muted)]">
            {WEEKDAYS.map((w) => <span key={w} className="px-1.5">{w}</span>)}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {getMonthGrid(first).map(({ date, inMonth }) => {
              const d = inMonth ? days.get(date) : undefined;
              const day = Number(date.slice(8));
              if (!d || date > today) {
                return (
                  <div key={date} className={`min-h-[74px] rounded-[var(--radius-md)] border border-dashed border-[var(--hairline)] p-1.5 ${inMonth ? 'bg-[var(--bg-surface)] opacity-60' : ''}`}>
                    <span className="num text-[11.5px] text-[var(--ink-muted)]">{day}</span>
                  </div>
                );
              }
              const level = d.minutes <= 0 ? 0 : d.minutes >= goal ? 4 : 1 + Math.floor((d.minutes / goal) * 3);
              return (
                <button key={date} type="button" onClick={() => openReview('day', date)}
                  className="grid min-h-[74px] min-w-0 grid-rows-[auto_1fr_auto] rounded-[var(--radius-md)] border border-[var(--hairline)] p-1.5 text-left transition-[border-color,transform] duration-150 hover:border-[var(--accent)] active:scale-[0.97]"
                  style={{ background: level ? heat(level) : 'var(--bg-surface)', ...(date === today ? { boxShadow: 'inset 0 0 0 1px var(--accent)' } : {}) }}>
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="num text-[11.5px] font-semibold text-[var(--ink-secondary)]">{day}</span>
                    {d.grade && <GradeBadge g={d.grade} size="sm" />}
                    {d.mood && <span className="ml-auto grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--bg-surface)]"><MoodIcon mood={d.mood} size={14} /></span>}
                  </span>
                  <span />
                  {d.minutes > 0 && <span className="font-mono-num text-sm font-semibold text-[var(--ink-primary)]">{formatHoursShort(d.minutes)}</span>}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex items-center gap-1 text-[11px] text-[var(--ink-muted)]" aria-hidden="true">
            {t('少')}
            {HEAT.map((_, i) => <i key={i} className="h-2.5 w-2.5 rounded-[2px] border border-[var(--hairline)]" style={{ background: heat(i + 1) }} />)}
            {t('到每日目标')}
          </div>
        </section>
        <RangeLayerCard title={layerTitle(MOTIFS[settings.motif], t('本月'))} code={first.slice(0, 7)} range={range} unit="月" spend={dueSpend(dueItems, first, end)} />
      </div>
    </div>
  );
}
