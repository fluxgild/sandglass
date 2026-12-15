import { Fragment } from 'react';
import { ChevronRight } from 'lucide-react';
import type { DataStats } from '../../domain/dataStats';
import { formatHoursShort } from '../../utils/date';
import { ChartTooltip, TipRow } from '../../components/ChartTooltip';
import { useChartTip } from '../../hooks/useChartTip';
import { DataCard } from './DataCard';

import { t } from '../../i18n';
import { live } from '../../i18n/live';
const COMPLETION = {
  onTime: { label: t('按时'), color: 'var(--success)' },
  late: { label: t('过了截止'), color: 'var(--heat-2)' },
  noDue: { label: t('没有截止日'), color: 'var(--hairline-strong)' },
} as const;
const GOAL = {
  reached: { label: t('到目标'), color: 'var(--accent)' },
  half: { label: t('一半以上'), color: 'var(--heat-2)' },
  low: { label: t('不到一半'), color: 'var(--heat-0)' },
} as const;
const WEEKDAY_SHORT = live(() => ['一', '二', '三', '四', '五', '六', '日'].map((d) => t(d)));

function Legend({ items }: { items: Array<{ label: string; color: string; count: number }> }) {
  return (
    <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--ink-muted)]">
      {items.map((it) => (
        <span key={it.label} className="flex items-center gap-1.5">
          <i className="h-2 w-2 rounded-[var(--radius-dot)]" style={{ background: it.color }} />
          {it.label} <span className="font-mono-num text-[var(--ink-secondary)]">{it.count}</span>
        </span>
      ))}
    </div>
  );
}

/** 数据页「产出」：完成情况、交付物流转、计划完成率、每日目标 */
export function ReviewDataOutput({ stats, goalHours }: { stats: DataStats; goalHours: number }) {
  const { range, flow } = stats;
  const goalTip = useChartTip<{ idx: number }>();
  const plan = stats.planWeeks;
  const px = (i: number) => 16 + i * (388 / 7);
  const py = (rate: number) => 96 - (rate / 100) * 76;
  // 空着的周把线断开
  const lines: Array<typeof plan> = [];
  plan.forEach((w, i) => {
    if (w.rate === null) return;
    if (i > 0 && plan[i - 1].rate !== null) lines[lines.length - 1].push(w);
    else lines.push([w]);
  });
  const worst = stats.weekdays.reduce<number | null>((w, v, i) => (v !== null && (w === null || v < stats.weekdays[w]!) ? i : w), null);

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <DataCard title={t('完成情况')} sub={t('{0}完成 {1} 项', [range.label, stats.completed])} note={stats.notes.completion}
        how={t('{0}完成的任务按完成先后排，一格一项：截止日当天或之前完成算按时，之后算过了截止。临时待办不算。', [range.label])}>
        <div className="flex flex-wrap gap-[3px]" role="img" aria-label={t('按时 {0} 项，过了截止 {1} 项，没有截止日 {2} 项', [stats.completionCounts.onTime, stats.completionCounts.late, stats.completionCounts.noDue])}>
          {stats.completion.map((c, i) => (
            <i key={i} className="h-3 w-3 rounded-[var(--radius-sm)]" style={{ background: COMPLETION[c].color }} />
          ))}
        </div>
        <Legend items={(['onTime', 'late', 'noDue'] as const).map((k) => ({ ...COMPLETION[k], count: stats.completionCounts[k] }))} />
      </DataCard>

      <DataCard title={t('交付物流转')} sub={t('进行中的项目 · 现在')} note={stats.notes.flow}
        how={t('进行中的项目里，每个交付物现在在哪一步；需返工的算在推进中。待验收的天数从最近一次送验收那天算起。不跟着上面的范围变。')}>
        <div className="flex items-stretch gap-1">
          {[
            { label: t('未启动'), value: flow.notStarted },
            { label: t('推进中'), value: flow.inProgress, extra: flow.rework ? t('含返工 {0}', [flow.rework]) : '' },
            { label: '待验收', value: flow.review },
            { label: t('已交付'), value: flow.delivered },
          ].map((box, i) => (
            <Fragment key={box.label}>
              {i > 0 && <ChevronRight size={14} aria-hidden="true" className="shrink-0 self-center text-[var(--ink-muted)]" />}
              <div className="min-w-0 flex-1 rounded-[var(--radius-md)] bg-[var(--badge-bg)] px-2 py-2 text-center">
                <div className="font-mono-num text-lg font-semibold text-[var(--ink-primary)]">{box.value}</div>
                <div className="text-[11px] text-[var(--ink-muted)]">{box.label}</div>
                {box.extra && <div className="text-[10.5px] text-[var(--ink-muted)]">{box.extra}</div>}
              </div>
            </Fragment>
          ))}
        </div>
        {stats.waiting.length > 0 && (
          <ul className="mt-3 grid gap-1.5 text-xs">
            {stats.waiting.slice(0, 5).map((w) => (
              <li key={w.deliverable.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-[var(--ink-secondary)]">
                  {w.project.title} · <span className="text-[var(--ink-primary)]">{w.deliverable.title}</span>
                </span>
                <span
                  className="font-mono-num shrink-0 rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[11px]"
                  style={w.days > 3 ? { background: 'var(--warning-soft)', color: 'var(--warning)' } : { color: 'var(--ink-muted)' }}
                >
                  {w.days ? t('待验收 {0} 天', [w.days]) : t('今天送验收')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DataCard>

      <DataCard title={t('计划完成率')} sub={t('近 8 周')} note={stats.notes.plan}
        how={t('每天保存时记下「今天要做」几项、完成了几项（日结），按周合计完成的比例。2.10.0 以前没有日结的周是空的。不跟着上面的范围变。')}>
        <div className="relative h-[104px]" role="img" aria-label={t('近 8 周计划完成率：{0}', [plan.map((w) => `W${w.week} ${w.rate === null ? '无记录' : `${w.rate}%`}`).join('，')])}>
          <svg viewBox="0 0 420 104" preserveAspectRatio="none" className="h-full w-full overflow-visible">
            <line x1="0" y1={py(100)} x2="420" y2={py(100)} stroke="var(--hairline)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
            <line x1="0" y1={py(50)} x2="420" y2={py(50)} stroke="var(--hairline)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
            <line x1="0" y1={py(0)} x2="420" y2={py(0)} stroke="var(--hairline)" vectorEffect="non-scaling-stroke" />
            {lines.map((seg) => (
              <polyline key={seg[0].start} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke"
                points={seg.map((w) => `${px(plan.indexOf(w))},${py(w.rate!)}`).join(' ')} />
            ))}
          </svg>
          {/* 点和数字放在 SVG 外面，图被横向拉伸时不变形 */}
          {plan.map((w, i) => w.rate !== null && (
            <Fragment key={w.start}>
              <span className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-[var(--accent)]"
                style={{ left: `${(px(i) / 420) * 100}%`, top: py(w.rate), width: i === 7 ? 9 : 7, height: i === 7 ? 9 : 7, background: i === 7 ? 'var(--accent)' : 'var(--bg-surface)' }} />
              <span className="font-mono-num absolute -translate-x-1/2 text-[10.5px] text-[var(--ink-secondary)]" style={{ left: `${(px(i) / 420) * 100}%`, top: py(w.rate) - 20 }}>{w.rate}%</span>
            </Fragment>
          ))}
        </div>
        <div className="relative mt-1 h-4">
          {plan.map((w, i) => (
            <span key={w.start} className="font-mono-num absolute -translate-x-1/2 text-[10.5px] text-[var(--ink-muted)]" style={{ left: `${(px(i) / 420) * 100}%` }}>W{w.week}</span>
          ))}
        </div>
      </DataCard>

      <DataCard title={t('每日目标')} sub={t('{0} · 目标 {1}/天', [range.label, formatHoursShort(stats.goal)])} note={stats.notes.goal}
        how={t('每天的专注（含补记）和设置里的每日目标 {0} 小时比：到目标、一半以上、不到一半。按星期几看是这段时间里每个星期几到目标的比例。', [goalHours])}>
        <div ref={goalTip.ref} className="relative" onMouseLeave={goalTip.hide}>
          <div className="grid h-6 gap-[2px]" style={{ gridTemplateColumns: `repeat(${range.days === 7 ? 7 : stats.goalDays.length}, minmax(0, 1fr))` }}>
            {stats.goalDays.map((d, idx) => (
              <span key={d.date} onMouseMove={(e) => goalTip.show(e, { idx })} className="rounded-[var(--radius-sm)]"
                style={{ background: GOAL[d.level].color, outline: goalTip.tip?.data.idx === idx ? '1.5px solid var(--ink-primary)' : undefined }} />
            ))}
          </div>
          {goalTip.tip && stats.goalDays[goalTip.tip.data.idx] && (
            <ChartTooltip x={goalTip.tip.x} y={goalTip.tip.y} title={stats.goalDays[goalTip.tip.data.idx].date.slice(5).replace('-', '/')}>
              <TipRow label="专注" value={formatHoursShort(stats.goalDays[goalTip.tip.data.idx].minutes)} color={GOAL[stats.goalDays[goalTip.tip.data.idx].level].color} />
              <TipRow label={t('目标')} value={formatHoursShort(stats.goal)} />
            </ChartTooltip>
          )}
        </div>
        {range.days === 7 ? (
          <div className="mt-1 grid grid-cols-7 gap-[2px] text-center text-[11px] text-[var(--ink-muted)]">
            {WEEKDAY_SHORT.map((w) => <span key={w}>{w}</span>)}
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-7 gap-2" role="img" aria-label={t('按星期几到目标的比例：{0}', [stats.weekdays.map((v, i) => `周${WEEKDAY_SHORT[i]} ${v ?? 0}%`).join('，')])}>
            {stats.weekdays.map((v, i) => (
              <div key={i} className="flex flex-col items-center gap-1">
                <div className="flex h-12 w-full items-end rounded-[var(--radius-sm)] bg-[var(--badge-bg)]">
                  <i className="block w-full rounded-[var(--radius-sm)]" style={{ height: `${v ?? 0}%`, background: i === worst ? 'var(--accent)' : 'var(--heat-2)' }} />
                </div>
                <span className="font-mono-num text-[10.5px] text-[var(--ink-muted)]">{WEEKDAY_SHORT[i]} {v ?? 0}%</span>
              </div>
            ))}
          </div>
        )}
        <Legend items={(['reached', 'half', 'low'] as const).map((k) => ({ ...GOAL[k], count: stats.goalDays.filter((d) => d.level === k).length }))} />
      </DataCard>
    </div>
  );
}
