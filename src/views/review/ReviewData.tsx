import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { computeDataStats, type DataSpan } from '../../domain/dataStats';
import { computeHeatmap90, isManualSession, splitSessionByHour } from '../../domain/telemetry';
import { useSandglassStore } from '../../store/useSandglassStore';
import { formatHoursShort, isoDateOfTs } from '../../utils/date';
import { PixelMeter } from '../../components/PixelMeter';
import { ChartTooltip, TipRow } from '../../components/ChartTooltip';
import { PageStatus } from '../../components/PageHeaderSlots';
import { Segmented } from '../../components/Segmented';
import { useChartTip } from '../../hooks/useChartTip';
import { useToday } from '../../hooks/useToday';
import { DataCard, HowButton } from './DataCard';
import { ReviewDataOutput } from './ReviewDataOutput';

import { t } from '../../i18n';
const WEEKDAY = [t('周日'), t('周一'), t('周二'), t('周三'), t('周四'), t('周五'), t('周六')];
const dayTitle = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return t('{0}月{1}日 {2}', [m, d, WEEKDAY[new Date(y, m - 1, d).getDay()]]);
};
const SPANS: Array<{ key: DataSpan; label: string }> = [{ key: 'week', label: t('本周') }, { key: 'd30', label: t('近 30 天') }, { key: 'd90', label: t('近 90 天') }];
type HeatCell = { date: string; focusMinutes: number; manualMinutes: number; completedTasks: number; level: number };

/** 「投入」「产出」两段的小标题 */
function DataSection({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="flex items-baseline gap-2 pt-1">
      <h2 className="sg-section-title">{title}</h2>
      <span className="text-xs text-[var(--ink-muted)]">{sub}</span>
    </div>
  );
}

export function ReviewData() {
  const projects = useSandglassStore((s) => s.projects);
  const tasks = useSandglassStore((s) => s.tasks);
  const focusSessions = useSandglassStore((s) => s.focusSessions);
  const dayGrades = useSandglassStore((s) => s.dayGrades);
  const goalHours = useSandglassStore((s) => s.settings.dailyGoalHours);
  const today = useToday();
  const [span, setSpan] = useState<DataSpan>('week');
  const heatTip = useChartTip<HeatCell>();
  const trendTip = useChartTip<{ idx: number }>();
  /** hour = -1 表示悬停在中心「黄金窗」 */
  const polarTip = useChartTip<{ hour: number }>();
  const stats = useMemo(
    () => computeDataStats({ tasks, projects, focusSessions, dayGrades }, span, today, goalHours),
    [dayGrades, focusSessions, goalHours, projects, span, tasks, today],
  );
  const { range, polar, deep } = stats;
  /** 每天各项目的专注分钟（悬停热力图时显示当天投到了哪些项目） */
  const dayProjectMinutes = useMemo(() => {
    const map = new Map<string, Map<string | null, number>>();
    for (const s of focusSessions) {
      const d = isoDateOfTs(s.endedAt);
      const m = map.get(d) ?? new Map<string | null, number>();
      m.set(s.projectId, (m.get(s.projectId) ?? 0) + s.durationMinutes);
      map.set(d, m);
    }
    return map;
  }, [focusSessions]);
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  /** 24 小时分布的悬停明细：每个整点的专注轮数与各项目分钟（和分布图同口径：只看实测，跨小时的一轮拆开） */
  const hourStats = useMemo(() => {
    const out = Array.from({ length: 24 }, () => ({ sessions: 0, projects: new Map<string | null, number>() }));
    for (const s of stats.sessions) {
      if (isManualSession(s)) continue;
      for (const { hour, minutes } of splitSessionByHour(s)) {
        out[hour].sessions += 1;
        out[hour].projects.set(s.projectId, (out[hour].projects.get(s.projectId) ?? 0) + minutes);
      }
    }
    return out;
  }, [stats.sessions]);
  const polarTotal = polar.buckets.reduce((acc, b) => acc + b.minutes, 0);
  const trend = stats.trend;
  const maxTrendMins = Math.max(60, ...trend.map((d) => d.focusMinutes));
  const maxTrendTasks = Math.max(3, ...trend.map((d) => d.completedTasks));
  const col = 420 / trend.length;
  const barW = Math.min(col * 0.54, 16);
  const dotY = (n: number) => 142 - (n / maxTrendTasks) * 126;
  const heatmap91 = useMemo(() => computeHeatmap90(tasks, focusSessions, 91, new Date(today + 'T12:00:00')), [focusSessions, tasks, today]);
  const shareTotal = Math.max(1, stats.focusMinutes);
  const maxReason = Math.max(1, ...stats.reasons.map((r) => r.count));

  return (
    <div className="flex flex-col gap-4">
      <PageStatus>{t('截至 {0} 月 {1} 日', [Number(today.slice(5, 7)), Number(today.slice(8))])}</PageStatus>
      <div className="flex">
        <Segmented label={t('数据范围')} value={span} options={SPANS} onChange={setSpan} />
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[
          {
            label: t('{0}专注', [range.label]),
            val: formatHoursShort(stats.focusMinutes),
            sub: t('较{0} {1}{2}', [range.prev, stats.focusDelta, stats.manualMinutes > 0 ? ` · 含补记 ${formatHoursShort(stats.manualMinutes)}` : '']),
            how: t('{0}所有专注记录的时长，含补记，和{1}比。', [range.label, range.prev]),
          },
          {
            label: t('按时完成率'),
            val: stats.onTimeRate === null ? '—' : `${stats.onTimeRate}%`,
            sub: t('{0}完成 {1} 项 · 当前逾期 {2} 项', [range.label, stats.completed, stats.currentOverdueCount]),
            how: t('{0}完成、有截止日的任务里，在截止日当天或之前完成的比例。当前逾期是现在还没完成、已过截止日的任务，不算进比例。', [range.label]),
          },
          {
            label: t('高效时段'),
            val: polar.peakWindowLabel,
            sub: t('深度专注占 {0}% · 最长 {1}m', [deep.deepPercent, deep.longestSessionMinutes]),
            how: t('连续两小时里专注最多的时段，只看计时器实测的记录，补记不算。深度专注是 30 分钟以上的一轮。'),
          },
          {
            label: t('{0}分心', [range.label]),
            val: t('{0} 次', [stats.distractions]),
            sub: t('主要原因：{0}', [stats.reasons[0]?.reason ?? '暂无明显干扰']),
            how: t('专注时点「记一次分心」记下的次数；主要原因是写得最多的那个。'),
          },
        ].map((kpi, idx) => (
          <motion.div
            key={idx}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: idx * 0.03, duration: 0.16 }}
            className="sg-l1 min-w-0 px-4 py-3"
          >
            <div className="flex items-center gap-1">
              <span className="sg-label">{kpi.label}</span>
              <HowButton label={kpi.label} how={kpi.how} />
            </div>
            <div className="font-mono-num mt-0.5 text-[24px] tracking-tight text-[var(--ink-primary)]">{kpi.val}</div>
            <div className="font-mono-num mt-0.5 text-[11.5px] text-[var(--ink-muted)]">{kpi.sub}</div>
          </motion.div>
        ))}
      </div>

      <DataSection title={t('投入')} sub={t('时间花在了哪、什么时候最好用')} />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[260px_minmax(0,1fr)]">
        <DataCard title={t('24 小时专注分布')} sub={range.label} note={stats.notes.polar}
          how={t('每轮专注按实际跨过的时段分摊分钟，只看实测记录，补记不算。黄金窗是连续两小时里专注最多的时段。')}>
          <div ref={polarTip.ref} className="relative flex justify-center" onMouseLeave={polarTip.hide}>
          <svg width="186" height="186" viewBox="0 0 186 186" className="my-1">
            <circle cx="93" cy="93" r="70" fill="none" stroke="var(--hairline)" strokeWidth="1" />
            <circle cx="93" cy="93" r="46" fill="none" stroke="var(--hairline)" strokeWidth="1" strokeDasharray="3 3" />
            {polar.buckets.map((b) => {
              if (b.ratio <= 0.02) return null;
              const a0 = ((b.hour / 24) * 360 - 90) * (Math.PI / 180);
              const a1 = (((b.hour + 1) / 24) * 360 - 90) * (Math.PI / 180);
              const r = 26 + b.ratio * 44;
              const x1 = 93 + Math.cos(a0) * r;
              const y1 = 93 + Math.sin(a0) * r;
              const x2 = 93 + Math.cos(a1) * r;
              const y2 = 93 + Math.sin(a1) * r;
              return (
                <path
                  key={b.hour}
                  d={`M93 93 L${x1.toFixed(1)} ${y1.toFixed(1)} A${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`}
                  fill="var(--accent)"
                  fillOpacity={0.22 + b.ratio * 0.68}
                />
              );
            })}
            {/* 悬停热区：每个整点一整片扇形（含没有记录的时段），比可见扇形更好指 */}
            {Array.from({ length: 24 }, (_, hour) => {
              const a0 = ((hour / 24) * 360 - 90) * (Math.PI / 180);
              const a1 = (((hour + 1) / 24) * 360 - 90) * (Math.PI / 180);
              const on = polarTip.tip?.data.hour === hour;
              return (
                <path
                  key={`hit-${hour}`}
                  d={`M93 93 L${(93 + Math.cos(a0) * 72).toFixed(1)} ${(93 + Math.sin(a0) * 72).toFixed(1)} A72 72 0 0 1 ${(93 + Math.cos(a1) * 72).toFixed(1)} ${(93 + Math.sin(a1) * 72).toFixed(1)} Z`}
                  fill={on ? 'var(--ink-primary)' : 'transparent'}
                  fillOpacity={on ? 0.08 : 0}
                  stroke={on ? 'var(--ink-primary)' : 'none'}
                  strokeOpacity={0.35}
                  onMouseMove={(e) => polarTip.show(e, { hour })}
                />
              );
            })}
            <circle
              cx="93"
              cy="93"
              r="24"
              fill="var(--bg-surface)"
              stroke={polarTip.tip?.data.hour === -1 ? 'var(--accent)' : 'none'}
              onMouseMove={(e) => polarTip.show(e, { hour: -1 })}
              style={{ cursor: 'default' }}
            />
            <text x="93" y="90" textAnchor="middle" fontSize="12" fontWeight="700" fill="var(--ink-primary)" pointerEvents="none">
              {t('黄金窗')}
            </text>
            <text x="93" y="105" textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--accent-ink)" pointerEvents="none">
              {String(polar.peakHour).padStart(2, '0')}h
            </text>
            <text x="93" y="14" textAnchor="middle" fontSize="11" fill="var(--ink-muted)">00</text>
            <text x="174" y="97" textAnchor="middle" fontSize="11" fill="var(--ink-muted)">06</text>
            <text x="93" y="180" textAnchor="middle" fontSize="11" fill="var(--ink-muted)">12</text>
            <text x="12" y="97" textAnchor="middle" fontSize="11" fill="var(--ink-muted)">18</text>
          </svg>
          {polarTip.tip && (() => {
            const hh = (n: number) => `${String(n % 24).padStart(2, '0')}:00`;
            if (polarTip.tip.data.hour === -1) {
              const win = polar.buckets[polar.peakHour].minutes + polar.buckets[(polar.peakHour + 1) % 24].minutes;
              return (
                <ChartTooltip x={polarTip.tip.x} y={polarTip.tip.y} containerWidth={polarTip.tip.w} title={t('黄金窗 {0}', [polar.peakWindowLabel])}>
                  {win === 0 ? (
                    <span style={{ color: 'var(--ink-muted)' }}>{t('专注记录还不够，多积累几天就会出现')}</span>
                  ) : (
                    <>
                      <TipRow label={t('累计专注')} value={formatHoursShort(win)} />
                      <TipRow label={t('占这段专注')} value={`${Math.round((win / Math.max(1, polarTotal)) * 100)}%`} />
                      <span className="pt-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                        {t('连续两小时里专注最多的时段，适合安排最难的任务')}
                      </span>
                    </>
                  )}
                </ChartTooltip>
              );
            }
            const hour = polarTip.tip.data.hour;
            const b = polar.buckets[hour];
            const st = hourStats[hour];
            return (
              <ChartTooltip x={polarTip.tip.x} y={polarTip.tip.y} containerWidth={polarTip.tip.w} title={`${hh(hour)}–${hh(hour + 1)}`}>
                {b.minutes === 0 ? (
                  <span style={{ color: 'var(--ink-muted)' }}>{t('这个时段还没有专注记录')}</span>
                ) : (
                  <>
                    <TipRow label={t('累计专注')} value={formatHoursShort(b.minutes)} />
                    <TipRow label={t('专注轮数')} value={t('{0} 轮', [st.sessions])} />
                    <TipRow label={t('占这段专注')} value={`${Math.round((b.minutes / Math.max(1, polarTotal)) * 100)}%`} />
                    {[...st.projects.entries()]
                      .sort((x, y) => y[1] - x[1])
                      .slice(0, 3)
                      .map(([pid, mins]) => {
                        const proj = pid ? projectById.get(pid) : undefined;
                        return (
                          <TipRow
                            key={pid ?? 'free'}
                            label={proj?.title ?? t('自由专注')}
                            value={formatHoursShort(mins)}
                            color={proj?.color ?? 'var(--hairline-strong)'}
                          />
                        );
                      })}
                  </>
                )}
              </ChartTooltip>
            );
          })()}
          </div>
        </DataCard>

        <DataCard title={t('{0}投入与产出', [range.label])} sub={t('柱 = 专注分钟 · {0} = 完成任务', [trend.length <= 31 ? '点' : '折线'])} note={stats.notes.trend}
          how={t('柱是每天的专注分钟（含补记），{0}是当天完成的任务数。结论比较最近 3 天和这段时间其他日子的日均专注，差三成以上算明显；日子不够时和前一段比。', [trend.length <= 31 ? '点' : '折线'])}>
          <div className="grid grid-cols-[34px_minmax(0,1fr)] items-end gap-2">
            <div className="num flex h-[172px] flex-col justify-between pb-5 text-right text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              <span>{maxTrendMins}m</span>
              <span>{Math.round(maxTrendMins / 2)}m</span>
              <span>0m</span>
            </div>
            <div ref={trendTip.ref} className="relative h-[172px]" onMouseLeave={trendTip.hide}>
              <svg viewBox="0 0 420 150" preserveAspectRatio="none" className="h-[150px] w-full overflow-visible">
                {trendTip.tip && <rect x={trendTip.tip.data.idx * col} y="0" width={col} height="150" fill="var(--badge-bg)" />}
                <line x1="0" y1="0" x2="420" y2="0" stroke="var(--hairline)" strokeDasharray="3 3" />
                <line x1="0" y1="75" x2="420" y2="75" stroke="var(--hairline)" strokeDasharray="3 3" />
                <line x1="0" y1="150" x2="420" y2="150" stroke="var(--hairline)" />
                {trend.map((pt, idx) => {
                  if (pt.date > today || !pt.focusMinutes) return null;
                  const h = Math.max(4, (pt.focusMinutes / maxTrendMins) * 140);
                  return (
                    <rect
                      key={pt.date}
                      x={idx * col + (col - barW) / 2}
                      y={150 - h}
                      width={barW}
                      height={h}
                      rx={Math.min(4, barW / 3)}
                      fill={pt.date === today || trendTip.tip?.data.idx === idx ? 'var(--accent)' : 'var(--heat-2)'}
                    />
                  );
                })}
                <polyline
                  fill="none"
                  stroke="var(--ink-primary)"
                  strokeWidth="1.8"
                  strokeOpacity="0.65"
                  vectorEffect="non-scaling-stroke"
                  points={trend
                    .filter((pt) => pt.date <= today)
                    .map((pt, idx) => `${idx * col + col / 2},${dotY(pt.completedTasks).toFixed(1)}`)
                    .join(' ')}
                />
                {/* 悬停热区：整列都能触发，不必精确指到柱子或圆点 */}
                {trend.map((pt, idx) => pt.date <= today && (
                  <rect key={`hit-${pt.date}`} x={idx * col} y="0" width={col} height="150" fill="transparent" onMouseMove={(e) => trendTip.show(e, { idx })} />
                ))}
              </svg>
              {/* 圆点放在 SVG 外面，图被横向拉伸时也保持圆形 */}
              {trend.length <= 31 && trend.map((pt, idx) => pt.date <= today && (
                <span
                  key={`dot-${pt.date}`}
                  aria-hidden="true"
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-[var(--ink-primary)]"
                  style={{
                    left: `${((idx + 0.5) / trend.length) * 100}%`,
                    top: dotY(pt.completedTasks),
                    width: pt.completedTasks > 0 ? 8 : 5,
                    height: pt.completedTasks > 0 ? 8 : 5,
                    background: pt.completedTasks > 0 ? 'var(--ink-primary)' : 'var(--bg-surface)',
                  }}
                />
              ))}
              {trendTip.tip && trend[trendTip.tip.data.idx] && (
                <ChartTooltip x={trendTip.tip.x} y={trendTip.tip.y} containerWidth={trendTip.tip.w} title={dayTitle(trend[trendTip.tip.data.idx].date)}>
                  <TipRow label="专注" value={formatHoursShort(trend[trendTip.tip.data.idx].focusMinutes)} color="var(--heat-2)" />
                  {trend[trendTip.tip.data.idx].manualMinutes > 0 && (
                    <TipRow label={t('其中补记')} value={formatHoursShort(trend[trendTip.tip.data.idx].manualMinutes)} />
                  )}
                  <TipRow label={t('完成任务')} value={t('{0} 项', [trend[trendTip.tip.data.idx].completedTasks])} color="var(--ink-primary)" />
                </ChartTooltip>
              )}
              <div className="num mt-1.5 flex justify-between text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {[0, 1, 2, 3].map((i) => <span key={i}>{trend[Math.round((i * (trend.length - 1)) / 3)]?.label}</span>)}
              </div>
            </div>
          </div>
        </DataCard>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <DataCard title={t('项目投入占比')} sub={`${range.label} · ${formatHoursShort(stats.focusMinutes)}`} note={stats.notes.projects}
          how={t('按专注记录的项目汇总时长，含补记；没有项目的算「自由专注」。后面的数和{0}比。', [range.prev])}>
          {stats.projects.length > 0 && (
            <>
              <div aria-hidden="true" className="mb-3 flex h-2.5 gap-0.5 overflow-hidden rounded-[var(--radius-bar)]">
                {stats.projects.map((p) => <span key={p.projectId ?? 'free'} style={{ width: `${(p.minutes / shareTotal) * 100}%`, background: p.color }} />)}
              </div>
              <div className="grid gap-2 text-xs">
                {stats.projects.slice(0, 6).map((p) => (
                  <div key={p.projectId ?? 'free'} className="grid grid-cols-[minmax(0,9em)_minmax(0,1fr)_auto_auto] items-center gap-2.5">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <i className="h-2 w-2 shrink-0 rounded-[var(--radius-dot)]" style={{ background: p.color }} />
                      <span className="truncate text-[var(--ink-primary)]">{p.label}</span>
                    </span>
                    <span className="h-1.5 overflow-hidden rounded-[var(--radius-bar)] bg-[var(--badge-bg)]">
                      <i className="block h-full opacity-60" style={{ width: `${(p.minutes / stats.projects[0].minutes) * 100}%`, background: p.color }} />
                    </span>
                    <span className="font-mono-num w-12 text-right font-semibold text-[var(--ink-primary)]">{formatHoursShort(p.minutes)}</span>
                    <span className="font-mono-num w-12 text-right text-[11px] text-[var(--ink-muted)]">{p.delta === 0 ? '—' : `${p.delta > 0 ? '+' : '−'}${formatHoursShort(Math.abs(p.delta))}`}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </DataCard>
        <DataCard title={t('分心原因')} sub={t('{0} {1} 次 · 专注时「记一次分心」记下的', [range.label, stats.distractions])} note={stats.notes.distraction}
          how={t('专注时「记一次分心」写下的原因，按次数排。')}>
          <div className="grid gap-2 text-xs">
            {stats.reasons.slice(0, 6).map((r) => (
              <div key={r.reason} className="grid grid-cols-[minmax(0,9em)_minmax(0,1fr)_auto] items-center gap-2.5">
                <span className="truncate text-[var(--ink-primary)]">{r.reason}</span>
                <span className="h-1.5 overflow-hidden rounded-[var(--radius-bar)] bg-[var(--badge-bg)]">
                  <i className="block h-full bg-[var(--heat-2)]" style={{ width: `${(r.count / maxReason) * 100}%` }} />
                </span>
                <span className="font-mono-num w-6 text-right text-[var(--ink-secondary)]">{r.count}</span>
              </div>
            ))}
          </div>
        </DataCard>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <DataCard title={t('近 13 周专注热力图')} sub={t('91 天 · 连续记录 {0} 天', [stats.streakDays])} note={stats.notes.heat}
          how={t('近 13 周每天的专注分钟加完成任务（每项算 20 分钟）定颜色深浅，不跟着上面的范围变。连续记录是有专注或完成任务的日子，从今天往前连着数，今天还没有也不算断。')}>
          <div ref={heatTip.ref} className="relative grid max-w-[26rem] grid-cols-[18px_minmax(0,1fr)] gap-1.5" onMouseLeave={heatTip.hide}>
            <div className="flex flex-col justify-between py-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              <span>{t('周一')}</span>
              <span>{t('周四')}</span>
              <span>{t('周日')}</span>
            </div>
            <div className="grid grid-flow-col grid-rows-7 gap-1">
              {heatmap91.map((cell) => (
                <button
                  key={cell.date}
                  type="button"
                  onMouseMove={(e) => heatTip.show(e, cell)}
                  onFocus={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    heatTip.show({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 } as React.MouseEvent, cell);
                  }}
                  onBlur={heatTip.hide}
                  className="aspect-square rounded-[var(--radius-sm)] transition-transform hover:scale-125"
                  style={{
                    background: `var(--heat-${cell.level})`,
                    outline: heatTip.tip?.data.date === cell.date ? '1.5px solid var(--ink-primary)' : undefined,
                    outlineOffset: 1,
                  }}
                  aria-label={t('{0} 专注 {1} 分钟', [cell.date, cell.focusMinutes])}
                />
              ))}
            </div>
            {heatTip.tip && (
              <ChartTooltip x={heatTip.tip.x} y={heatTip.tip.y} containerWidth={heatTip.tip.w} title={dayTitle(heatTip.tip.data.date)}>
                {heatTip.tip.data.focusMinutes === 0 && heatTip.tip.data.completedTasks === 0 ? (
                  <span style={{ color: 'var(--ink-muted)' }}>{t('这天没有记录')}</span>
                ) : (
                  <>
                    <TipRow label="专注" value={formatHoursShort(heatTip.tip.data.focusMinutes)} />
                    {heatTip.tip.data.manualMinutes > 0 && (
                      <TipRow label={t('其中补记')} value={formatHoursShort(heatTip.tip.data.manualMinutes)} />
                    )}
                    <TipRow label={t('完成任务')} value={t('{0} 项', [heatTip.tip.data.completedTasks])} />
                    {[...(dayProjectMinutes.get(heatTip.tip.data.date)?.entries() ?? [])]
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 4)
                      .map(([pid, mins]) => {
                        const proj = pid ? projectById.get(pid) : undefined;
                        return (
                          <TipRow
                            key={pid ?? 'free'}
                            label={proj?.title ?? t('自由专注')}
                            value={formatHoursShort(mins)}
                            color={proj?.color ?? 'var(--hairline-strong)'}
                          />
                        );
                      })}
                  </>
                )}
              </ChartTooltip>
            )}
          </div>
          <div className="mt-2.5 flex max-w-[26rem] items-center justify-end gap-1.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            <span>{t('少')}</span>
            {[0, 1, 2, 3, 4].map((lvl) => (
              <span key={lvl} className="h-2.5 w-2.5 rounded-[var(--radius-dot)]" style={{ background: `var(--heat-${lvl})` }} />
            ))}
            <span>{t('多')}</span>
          </div>
        </DataCard>

        <DataCard title={t('专注深度分布')} sub={t('{0} · 均值 {1}m · 最长 {2}m', [range.label, deep.averageSessionMinutes, deep.longestSessionMinutes])} note={stats.notes.deep}
          how={t('实测的每一轮按时长分三档：30 分钟以上、15–29 分钟、15 分钟以内。补记不算。')}>
          <div className="flex flex-col gap-3 text-xs">
            {[
              { label: t('深度专注 (≥30m)'), count: deep.deepCount, color: 'var(--accent)' },
              { label: t('标准番茄 (15-29m)'), count: deep.standardCount, color: 'var(--heat-2)' },
              { label: t('短时段 (<15m)'), count: deep.fragmentCount, color: 'var(--heat-1)' },
            ].map((row) => {
              // 和三档计数同口径：只算实测的轮数，补记不在里面
              const total = Math.max(1, deep.deepCount + deep.standardCount + deep.fragmentCount);
              const pct = Math.round((row.count / total) * 100);
              return (
                <div key={row.label}>
                  <div className="mb-1.5 flex justify-between font-medium">
                    <span>{row.label}</span>
                    <span className="font-mono-num" style={{ color: 'var(--ink-muted)' }}>
                      {row.count} ({pct}%)
                    </span>
                  </div>
                  <PixelMeter blocks={16} height={7} value={pct} color={row.color} />
                </div>
              );
            })}
          </div>
        </DataCard>
      </div>

      <DataSection title={t('产出')} sub={t('做完了多少、交付走到哪')} />
      <ReviewDataOutput stats={stats} goalHours={goalHours} />
    </div>
  );
}
