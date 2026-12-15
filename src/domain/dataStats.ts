import { archivedProjectIds } from './projectStatus';
import { computeDailyTrend, computeDeepFlowDistribution, computePolarClock, computeWeeklyTelemetry, isManualSession } from './telemetry';
import type { Deliverable, FocusSession, SandglassSnapshot } from './types';
import { daysFromToday, formatHoursShort, getWeekDates, isoDateOfTs, isoWeekNumber, parseIsoDate, shiftIso } from '../utils/date';

import { t as _t } from '../i18n';
export type DataSpan = 'week' | 'd30' | 'd90';

/** 数据页的范围：本周 = 周一到今天，和上周同期比；近 30 / 90 天和前面同样长的一段比。chartEnd 是趋势图画到哪天 */
export function spanDates(span: DataSpan, today: string) {
  if (span === 'week') {
    const start = getWeekDates(today)[0];
    return { start, end: today, prevStart: shiftIso(start, -7), prevEnd: shiftIso(today, -7), chartEnd: shiftIso(start, 6), days: 7, label: _t('本周'), prev: _t('上周同期') };
  }
  const n = span === 'd30' ? 30 : 90;
  const start = shiftIso(today, 1 - n);
  return { start, end: today, prevStart: shiftIso(start, -n), prevEnd: shiftIso(start, -1), chartEnd: today, days: n, label: _t('近 {0} 天', [n]), prev: _t('前 {0} 天', [n]) };
}

type Input = Pick<SandglassSnapshot, 'tasks' | 'projects' | 'focusSessions' | 'dayGrades'>;

const minutesOf = (xs: FocusSession[]) => xs.reduce((sum, x) => sum + x.durationMinutes, 0);
const signed = (m: number) => `${m >= 0 ? '+' : '−'}${formatHoursShort(Math.abs(m))}`;
const weekdayOf = (iso: string) => (parseIsoDate(iso).getDay() + 6) % 7;
const WEEKDAYS = [_t('周一'), _t('周二'), _t('周三'), _t('周四'), _t('周五'), _t('周六'), _t('周日')];

/** 数据页一次算完：4 个数、各图的数据、每张图下面那句结论 */
export function computeDataStats(s: Input, span: DataSpan, today: string, goalHours: number) {
  const r = spanDates(span, today);
  const inSpan = (d: string) => d >= r.start && d <= r.end;
  const sessions = s.focusSessions.filter((x) => inSpan(isoDateOfTs(x.endedAt)));
  const prevSessions = s.focusSessions.filter((x) => { const d = isoDateOfTs(x.endedAt); return d >= r.prevStart && d <= r.prevEnd; });
  const focusMinutes = minutesOf(sessions);
  const prevFocusMinutes = minutesOf(prevSessions);
  const weekly = computeWeeklyTelemetry(s.tasks, s.focusSessions, s.projects, new Date(`${today}T12:00:00`));

  // 完成：按时 / 过了截止才完成 / 没有截止日
  const done = s.tasks.filter((t) => !t.personalTodoLane && t.done && t.completedAt !== null && inSpan(isoDateOfTs(t.completedAt)))
    .sort((a, b) => a.completedAt! - b.completedAt!);
  const late = (t: (typeof done)[number]) => !!t.dueDate && isoDateOfTs(t.completedAt!) > t.dueDate;
  const completion = done.map((t) => (!t.dueDate ? 'noDue' : late(t) ? 'late' : 'onTime') as 'onTime' | 'late' | 'noDue');
  const count = (k: string) => completion.filter((c) => c === k).length;
  const onTime = count('onTime');
  const lateCount = count('late');

  // 分心：各原因的次数
  const reasonMap = new Map<string, number>();
  for (const x of sessions) for (const reason of x.distractionReasons) reasonMap.set(reason, (reasonMap.get(reason) ?? 0) + 1);
  const reasons = [...reasonMap].map(([reason, n]) => ({ reason, count: n })).sort((a, b) => b.count - a.count);
  const distractions = sessions.reduce((sum, x) => sum + x.distractions, 0);

  // 项目投入：没有项目或项目已删的算「自由专注」
  const projectMap = new Map(s.projects.map((p) => [p.id, p]));
  const byProject = (xs: FocusSession[]) => {
    const m = new Map<string | null, number>();
    for (const x of xs) {
      const key = x.projectId && projectMap.has(x.projectId) ? x.projectId : null;
      m.set(key, (m.get(key) ?? 0) + x.durationMinutes);
    }
    return m;
  };
  const prevByProject = byProject(prevSessions);
  const projects = [...byProject(sessions)].filter(([, m]) => m > 0).map(([id, minutes]) => {
    const p = id ? projectMap.get(id) : undefined;
    return { projectId: id, label: p ? p.title : _t('自由专注'), color: p ? p.color : 'var(--ink-muted)', minutes, delta: minutes - (prevByProject.get(id) ?? 0) };
  }).sort((a, b) => b.minutes - a.minutes);

  const polar = computePolarClock(sessions);
  const deep = computeDeepFlowDistribution(sessions);
  const trend = computeDailyTrend(s.tasks, s.focusSessions, r.days, new Date(`${r.chartEnd}T12:00:00`));

  // 每日目标：到目标 / 一半以上 / 不到一半，再按星期几看到目标的比例
  const goal = Math.max(60, Math.round(goalHours * 60));
  const goalDays = trend.filter((d) => d.date <= today).map((d) => ({
    date: d.date,
    minutes: d.focusMinutes,
    level: (d.focusMinutes >= goal ? 'reached' : d.focusMinutes >= goal / 2 ? 'half' : 'low') as 'reached' | 'half' | 'low',
  }));
  const weekdays = WEEKDAYS.map((_, i) => {
    const ds = goalDays.filter((d) => weekdayOf(d.date) === i);
    return ds.length ? Math.round((ds.filter((d) => d.level === 'reached').length / ds.length) * 100) : null;
  });
  const reached = goalDays.filter((d) => d.level === 'reached').length;

  // 交付物流转：进行中项目的交付物现在在哪一步；待验收的从状态记录算等了几天
  const archived = archivedProjectIds(s.projects);
  const cards = s.projects.filter((p) => !archived.has(p.id)).flatMap((p) => p.deliverables.map((d) => ({ project: p, deliverable: d })));
  const status = (k: Deliverable['status']) => cards.filter((c) => c.deliverable.status === k).length;
  const waiting = cards.filter((c) => c.deliverable.status === 'review').map((c) => {
    const since = [...c.deliverable.statusHistory].reverse().find((h) => h.status === 'review')?.date ?? isoDateOfTs(c.deliverable.updatedAt);
    return { ...c, days: -daysFromToday(since, today) };
  }).sort((a, b) => b.days - a.days);
  const flow = { notStarted: status('not_started'), inProgress: status('in_progress') + status('rework'), rework: status('rework'), review: status('review'), delivered: status('delivered') };
  const overdueWaits = waiting.filter((w) => w.days > 3).length;

  // 计划完成率（近 8 周）：日结里每天要做几项、完成几项，按周合计；没有日结的周留空
  const thisWeek = getWeekDates(today)[0];
  const planWeeks = Array.from({ length: 8 }, (_, i) => {
    const start = shiftIso(thisWeek, -7 * (7 - i));
    const end = shiftIso(start, 6);
    const gs = s.dayGrades.filter((g) => g.date >= start && g.date <= end && g.planned > 0);
    const planned = gs.reduce((sum, g) => sum + g.planned, 0);
    return { start, week: isoWeekNumber(parseIsoDate(start)), rate: planned ? Math.round((gs.reduce((sum, g) => sum + g.done, 0) / planned) * 100) : null };
  });
  const rates = planWeeks.flatMap((w) => (w.rate === null ? [] : [w.rate]));
  const now = planWeeks[7].rate;

  // 结论
  const elapsed = trend.filter((d) => d.date <= today);
  const last3 = elapsed.slice(-3);
  const before = elapsed.slice(0, -3);
  const avg = (xs: typeof elapsed) => xs.reduce((sum, d) => sum + d.focusMinutes, 0) / Math.max(1, xs.length);
  const change = before.length >= 3 && avg(before) > 0 ? avg(last3) / avg(before) - 1 : null;
  const top = projects[0];
  // 到目标比例最低的星期几（并列取靠前的）
  const worst = weekdays.reduce<number | null>((w, v, i) => (v !== null && (w === null || v < weekdays[w]!) ? i : w), null);
  const filled = weekdays.filter((v) => v !== null);
  // 专注深度：轮数最多的那一档
  const tiers: Array<[string, number]> = [[_t('30 分钟以上的长段'), deep.deepCount], [_t('15–29 分钟的标准番茄'), deep.standardCount], [_t('15 分钟以内的短段'), deep.fragmentCount]];
  const rounds = deep.deepCount + deep.standardCount + deep.fragmentCount;
  const [tierLabel, tierCount] = tiers.reduce((a, b) => (b[1] > a[1] ? b : a));
  const notes = {
    polar: polar.peakWindowLabel === '待积累' ? _t('{0}没有实测专注记录', [r.label]) : _t('{0} 专注最多，是黄金窗', [polar.peakWindowLabel]),
    trend: !focusMinutes ? _t('{0}没有专注记录', [r.label])
      : change === null ? _t('比{0}{1} {2}', [r.prev, focusMinutes >= prevFocusMinutes ? '多' : '少', formatHoursShort(Math.abs(focusMinutes - prevFocusMinutes))])
      : change >= 0.3 ? _t('最近 3 天投入明显上升') : change <= -0.3 ? _t('最近 3 天投入明显下降') : _t('投入比较平稳'),
    projects: !top ? _t('{0}没有专注记录', [r.label])
      : _t('「{0}」占了 {1}%，{2}', [top.label, Math.round((top.minutes / focusMinutes) * 100), top.delta === 0 ? `和${r.prev}一样` : `比${r.prev}${top.delta > 0 ? '多' : '少'} ${formatHoursShort(Math.abs(top.delta))}`]),
    distraction: reasons.length ? _t('「{0}」最多，{1} 次', [reasons[0].reason, reasons[0].count]) : distractions ? _t('记了 {0} 次分心，没写原因', [distractions]) : _t('{0}没有记分心', [r.label]),
    heat: weekly.streakDays ? _t('连续记录 {0} 天', [weekly.streakDays]) : _t('最近没有连续记录'),
    deep: !rounds ? _t('{0}没有实测专注记录', [r.label])
      : tierCount === rounds ? _t('都是 {0}', [tierLabel])
      : tierCount * 5 >= rounds * 4 ? _t('几乎都是 {0}', [tierLabel])
      : tierCount * 2 > rounds ? _t('多数是 {0}', [tierLabel]) : _t('长短段都有'),
    completion: !done.length ? _t('{0}没有完成任务', [r.label])
      : !onTime && !lateCount ? _t('完成的都没有截止日')
      : lateCount > onTime ? _t('有截止日的多数是过了截止才完成的，截止日可能定得太紧')
      : lateCount === onTime ? _t('有截止日的按时和过了截止各一半') : _t('有截止日的多数按时完成'),
    flow: overdueWaits ? _t('{0} 项等验收超过 3 天，可以去催一下', [overdueWaits]) : waiting.length ? _t('{0} 项在等验收', [waiting.length]) : _t('没有卡在待验收的交付物'),
    plan: !rates.length ? (s.dayGrades.some((g) => g.date >= planWeeks[0].start) ? _t('近 8 周的日结里，「今天要做」都是空的') : _t('还没有日结记录'))
      : now === null ? _t('近 8 周平均 {0}%', [Math.round(rates.reduce((a, b) => a + b, 0) / rates.length)])
      : rates.length > 1 && now === Math.max(...rates) ? _t('本周 {0}%，近 8 周最高', [now])
      : rates.length > 1 && now === Math.min(...rates) ? _t('本周 {0}%，近 8 周最低', [now])
      : _t('本周 {0}%', [now]),
    goal: span === 'week' || worst === null || Math.min(...filled) === Math.max(...filled) ? _t('到目标 {0} / {1} 天', [reached, goalDays.length])
      : _t('{0}最常没到目标', [WEEKDAYS[worst]]),
  };

  return {
    range: r,
    goal,
    focusMinutes,
    manualMinutes: minutesOf(sessions.filter(isManualSession)),
    focusDelta: signed(focusMinutes - prevFocusMinutes),
    completed: done.length,
    onTimeRate: onTime + lateCount ? Math.round((onTime / (onTime + lateCount)) * 100) : null,
    currentOverdueCount: weekly.currentOverdueCount,
    streakDays: weekly.streakDays,
    /** 范围内的专注记录（24 小时分布的悬停明细用） */
    sessions,
    distractions,
    reasons,
    projects,
    polar,
    deep,
    trend,
    completion,
    completionCounts: { onTime, late: lateCount, noDue: count('noDue') },
    goalDays,
    weekdays,
    flow,
    waiting,
    planWeeks,
    notes,
  };
}

export type DataStats = ReturnType<typeof computeDataStats>;
