import { deliverableTouched, deliveredWithin } from './deliverables';
import { isManualSession, type TodayStats } from './telemetry';
import type { DayGrade, GradeLetter, SandglassSnapshot } from './types';
import { isoDateOfTs, shiftIso } from '../utils/date';

import { t as _t } from '../i18n';
export interface RangeStratum {
  projectId: string | null;
  label: string;
  color: string;
  minutes: number;
}

export interface RangeDay {
  date: string;
  minutes: number;
  /** 按项目分的专注分钟，多的在前 */
  strata: RangeStratum[];
  /** 日结（今天是实时评级）；没有日结为 null */
  grade: DayGrade | null;
  mood: number | null;
}

type Input = Pick<SandglassSnapshot, 'projects' | 'tasks' | 'focusSessions' | 'dailyReviews' | 'dayGrades'>;

const inRange = (d: string, start: string, end: string) => d >= start && d <= end;

/**
 * 复盘的周 / 月：每天一格（时长、项目分色、评级、心情）和右侧沙层卡的合计，
 * 和上一段（上一周 / 上一月）比。今天那格用带计时的实时统计。
 */
export function reviewRange(s: Input, start: string, end: string, prev: { start: string; end: string }, live: TodayStats) {
  const projectMap = new Map(s.projects.map((p) => [p.id, p]));
  const stratum = (projectId: string | null): RangeStratum => {
    const p = projectId ? projectMap.get(projectId) : undefined;
    return { projectId, label: p ? p.title : _t('日常推进'), color: p ? p.color : 'var(--ink-muted)', minutes: 0 };
  };
  const group = (pairs: Array<[string | null, number]>) => {
    const out = new Map<string | null, RangeStratum>();
    for (const [id, minutes] of pairs) {
      const key = id && projectMap.has(id) ? id : null;
      const it = out.get(key) ?? stratum(key);
      it.minutes += minutes;
      out.set(key, it);
    }
    return [...out.values()].filter((x) => x.minutes > 0).sort((a, b) => b.minutes - a.minutes);
  };

  const days: RangeDay[] = [];
  for (let date = start; date <= end; date = shiftIso(date, 1)) {
    const today = date === live.todayDate;
    const sessions = s.focusSessions.filter((x) => isoDateOfTs(x.endedAt) === date);
    const strata = today ? group(live.strata.map((x) => [x.projectId, x.minutes])) : group(sessions.map((x) => [x.projectId, x.durationMinutes]));
    days.push({
      date,
      minutes: strata.reduce((sum, x) => sum + x.minutes, 0),
      strata,
      grade: today ? live.grade : s.dayGrades.find((g) => g.date === date) ?? null,
      mood: s.dailyReviews.find((r) => r.date === date)?.mood ?? null,
    });
  }

  const focus = (a: string, b: string) => s.focusSessions.filter((x) => inRange(isoDateOfTs(x.endedAt), a, b));
  const completed = (a: string, b: string) =>
    s.tasks.filter((t) => !t.personalTodoLane && t.done && t.completedAt !== null && inRange(isoDateOfTs(t.completedAt), a, b));
  const delivered = (a: string, b: string) =>
    s.projects.flatMap((p) => p.deliverables).filter((d) => deliveredWithin(d, a, b)).length;

  const done = completed(start, end);
  const projects = group(days.flatMap((d) => d.strata.map((x): [string | null, number] => [x.projectId, x.minutes])));
  const touched = new Set([
    ...projects.map((x) => x.projectId),
    ...done.map((t) => t.projectId),
    ...s.projects.filter((p) => p.deliverables.some((d) => deliverableTouched(d, start, end))).map((p) => p.id),
  ]);

  return {
    days,
    focusMinutes: days.reduce((sum, d) => sum + d.minutes, 0),
    manualMinutes: focus(start, end).filter(isManualSession).reduce((sum, x) => sum + x.durationMinutes, 0),
    prevFocusMinutes: focus(prev.start, prev.end).reduce((sum, x) => sum + x.durationMinutes, 0),
    completed: done.length,
    prevCompleted: completed(prev.start, prev.end).length,
    delivered: delivered(start, end),
    prevDelivered: delivered(prev.start, prev.end),
    projects,
    projectCount: s.projects.filter((p) => touched.has(p.id)).length,
    gradeDays: (['S', 'A', 'B', 'C', null] as Array<GradeLetter | null>)
      .map((grade) => ({ grade, days: days.filter((d) => d.grade && d.grade.grade === grade).length }))
      .filter((x) => x.days > 0),
    /** 下标 0 是心情 1 */
    moodDays: [1, 2, 3, 4, 5].map((mood) => days.filter((d) => d.mood === mood).length),
  };
}

export type ReviewRange = ReturnType<typeof reviewRange>;
