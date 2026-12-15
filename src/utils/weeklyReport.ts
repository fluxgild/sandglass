import {
  DELIVERABLE_STATUS_LABEL,
  type DailyReview,
  type DayGrade,
  type Deliverable,
  type GradeLetter,
  type FocusSession,
  type NoteItem,
  type Project,
  type Task,
} from '../domain/types';
import { phaseCode, phaseName } from '../domain/phase';
import { archivedProjectIds, inArchivedProject, isOverdue } from '../domain/projectStatus';
import { isManualSession, phaseTaskCounts } from '../domain/telemetry';
import { EMOTIONS, MOOD_LABELS, reviewWritten } from '../domain/dailyReview';
import { formatHoursShort, getWeekDates, isoDateOfTs, isoWeekNumber, parseIsoDate, shiftIso, todayIso } from './date';

/** 周报按自然周（周一到周日）统计 */
import { t as _t } from '../i18n';
export interface WeeklyReportInput {
  projects: Project[];
  tasks: Task[];
  focusSessions: FocusSession[];
  notes: NoteItem[];
  dailyReviews: DailyReview[];
  dayGrades: DayGrade[];
}

export interface WeeklyProjectSection {
  project: Project;
  minutes: number;
  completed: Task[];
  /** 本周有交集的阶段：编号、名称、完成情况与任务进度 */
  phases: Array<{ label: string; done: boolean | null; doneTasks: number; totalTasks: number }>;
  /** 本周有更新或状态变动，或目标日落在本周 / 下周的交付物 */
  deliverables: Array<Omit<Deliverable, 'status'> & { status: Deliverable['status'] | null }>;
  notes: NoteItem[];
  /** 阻塞原因：只在包含「今天」的这一周给出（状态是当前状态，不回写到过去的周） */
  blockedReason: string | null;
}

export interface WeeklyReport {
  weekStart: string;
  weekEnd: string;
  weekNumber: number;
  focusMinutes: number;
  /** focusMinutes 里补记的部分（R4） */
  manualMinutes: number;
  prevFocusMinutes: number;
  completedCount: number;
  /** 有截止日的已完成任务里按时完成的比例；没有可比的任务时为 null */
  onTimeRate: number | null;
  activeDays: number;
  reviewDays: number;
  /** 本周各档评级的天数（读日结，休息为 null）；没有日结的日子不算 */
  gradeDays: Array<{ grade: GradeLetter | null; days: number }>;
  /** 本周各档心情的天数，从高到低；没选心情的日子不算 */
  moodDays: Array<{ mood: number; days: number }>;
  /** 本周选得最多的情绪，最多 3 个 */
  emotions: string[];
  projects: WeeklyProjectSection[];
  /** 不属于任何项目的已完成事项（含计划外产出） */
  otherCompleted: Task[];
  upcomingDeliverables: Array<{ project: Project; deliverable: Deliverable }>;
  overdueTasks: Task[];
  reviews: DailyReview[];
  /** 生成时的「今天」 */
  today: string;
  /** 截止日早于此日期即为逾期 */
  asOf: string;
}

const inWeek = (day: string, start: string, end: string) => day >= start && day <= end;
const reviewHasText = (r: DailyReview) => [r.winNote, r.blockerNote, r.nextStepNote].some((s) => s.trim());

/** 给定日期所在周的周一 */
export const weekStartOf = (iso: string) => getWeekDates(iso)[0];

export function computeWeeklyReport(input: WeeklyReportInput, weekStart: string, today = todayIso()): WeeklyReport {
  const { projects, tasks, focusSessions, notes, dailyReviews, dayGrades } = input;
  const weekEnd = shiftIso(weekStart, 6);
  const prevStart = shiftIso(weekStart, -7);
  const prevEnd = shiftIso(weekStart, -1);
  const nextEnd = shiftIso(weekEnd, 7);

  const weekSessions = focusSessions.filter((s) => inWeek(isoDateOfTs(s.endedAt), weekStart, weekEnd));
  const prevFocusMinutes = focusSessions
    .filter((s) => inWeek(isoDateOfTs(s.endedAt), prevStart, prevEnd))
    .reduce((acc, s) => acc + s.durationMinutes, 0);
  const completed = tasks
    .filter((t) => !t.personalTodoLane && t.done && t.completedAt !== null && inWeek(isoDateOfTs(t.completedAt), weekStart, weekEnd))
    .sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0));

  const withDue = completed.filter((t) => t.dueDate);
  const onTimeRate =
    withDue.length === 0
      ? null
      : Math.round((withDue.filter((t) => isoDateOfTs(t.completedAt!) <= t.dueDate!).length / withDue.length) * 100);

  const activeDates = new Set<string>([
    ...weekSessions.filter((s) => s.durationMinutes > 0).map((s) => isoDateOfTs(s.endedAt)),
    ...completed.map((t) => isoDateOfTs(t.completedAt!)),
  ]);
  const weekReviews = dailyReviews.filter((r) => inWeek(r.date, weekStart, weekEnd));
  const reviews = weekReviews.filter(reviewHasText).sort((a, b) => a.date.localeCompare(b.date));
  const emotionDays = (e: string) => weekReviews.filter((r) => r.emotions.includes(e)).length;

  const weekStartTs = parseIsoDate(weekStart).getTime();
  const nextWeekStart = shiftIso(weekEnd, 1);
  const weekEndTs = parseIsoDate(nextWeekStart).getTime();
  const touchedThisWeek = (ts: number) => ts >= weekStartTs && ts < weekEndTs;
  const ended = weekEnd < today;
  const asOf = ended ? nextWeekStart : today;
  const reportTasks = ended
    ? tasks.filter((t) => t.createdAt < weekEndTs).map((t) => {
        const done = t.completedAt !== null && t.completedAt < weekEndTs;
        // 没有历史等待区间，不能用今天的等待决定上周是否逾期。
        return { ...t, done, completedAt: done ? t.completedAt : null, waitingFor: null, waitingOn: null, followUpDate: null };
      })
    : tasks;
  const archived = archivedProjectIds(
    ended ? projects.filter((p) => p.completedAt !== null && p.completedAt < weekEndTs) : projects,
  );
  const deliveryActivity = (d: Pick<Deliverable, 'updatedAt' | 'statusHistory'>) => touchedThisWeek(d.updatedAt)
    || d.statusHistory.some(change => inWeek(change.date, weekStart, weekEnd));
  // 已结束的周里，之后又改过的卡：状态取那周末前最后一条状态记录，没有就不写；
  // 目标日和成果说明不知道当时是什么，都不写（R8）。之后才建的卡因此也不会出现。
  const atWeekEnd = (d: Deliverable) => {
    if (!ended || d.updatedAt < weekEndTs) return d;
    const before = d.statusHistory.filter(change => change.date <= weekEnd);
    return { ...d, status: before.length ? before[before.length - 1].status : null, targetDate: null, outcomeNote: '' };
  };

  const sections: WeeklyProjectSection[] = [];
  const upcomingDeliverables: WeeklyReport['upcomingDeliverables'] = [];
  for (const project of projects) {
    const minutes = weekSessions.filter((s) => s.projectId === project.id).reduce((acc, s) => acc + s.durationMinutes, 0);
    const projCompleted = completed.filter((t) => t.projectId === project.id);
    const projTasks = reportTasks.filter((t) => t.projectId === project.id);
    const phases = project.milestones
      .map((m, idx) => ({ m, idx }))
      .filter(({ m }) => m.startDate <= weekEnd && m.date >= weekStart)
      .map(({ m, idx }) => {
        const counts = phaseTaskCounts(projTasks, m.id);
        return {
          label: `${phaseCode(idx)} · ${phaseName(m.title)}`,
          done: ended && m.done ? null : m.done,
          doneTasks: counts.done,
          totalTasks: counts.total,
        };
      });
    const weekEndCards = project.deliverables.map(atWeekEnd);
    const deliverables = weekEndCards.filter(d => deliveryActivity(d) || (d.targetDate && inWeek(d.targetDate, weekStart, nextEnd)));
    if (!archived.has(project.id)) {
      for (const d of weekEndCards) {
        if (d.status && d.status !== 'delivered' && d.targetDate && d.targetDate <= nextEnd) {
          upcomingDeliverables.push({ project, deliverable: { ...d, status: d.status } });
        }
      }
    }
    const projNotes = notes
      .filter((n) => n.projectId === project.id && touchedThisWeek(n.updatedAt))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    // 本周没有任何动静的项目不写进周报；阻塞中的项目和本周完成的项目例外
    const blocked =
      project.status === 'blocked' && inWeek(today, weekStart, weekEnd) && project.createdAt < weekEndTs;
    const finishedThisWeek = project.status === 'done' && !!project.completedAt && touchedThisWeek(project.completedAt);
    if (!blocked && !finishedThisWeek && minutes === 0 && projCompleted.length === 0 && projNotes.length === 0 && !project.deliverables.some(deliveryActivity)) {
      continue;
    }
    sections.push({
      project,
      minutes,
      completed: projCompleted,
      phases,
      deliverables,
      notes: projNotes,
      blockedReason: blocked ? project.blockedReason || _t('未写原因') : null,
    });
  }
  sections.sort((a, b) => b.minutes - a.minutes || b.completed.length - a.completed.length);

  upcomingDeliverables.sort((a, b) => a.deliverable.targetDate!.localeCompare(b.deliverable.targetDate!));

  return {
    weekStart,
    weekEnd,
    weekNumber: isoWeekNumber(parseIsoDate(weekStart)),
    focusMinutes: weekSessions.reduce((acc, s) => acc + s.durationMinutes, 0),
    manualMinutes: weekSessions.reduce((acc, s) => acc + (isManualSession(s) ? s.durationMinutes : 0), 0),
    prevFocusMinutes,
    completedCount: completed.length,
    onTimeRate,
    activeDays: activeDates.size,
    reviewDays: weekReviews.filter(reviewWritten).length,
    gradeDays: (['S', 'A', 'B', 'C', null] as const)
      .map((grade) => ({ grade, days: dayGrades.filter((g) => g.grade === grade && inWeek(g.date, weekStart, weekEnd)).length }))
      .filter((x) => x.days > 0),
    moodDays: [5, 4, 3, 2, 1]
      .map((mood) => ({ mood, days: weekReviews.filter((r) => r.mood === mood).length }))
      .filter((x) => x.days > 0),
    emotions: EMOTIONS.filter((e) => emotionDays(e) > 0)
      .sort((a, b) => emotionDays(b) - emotionDays(a))
      .slice(0, 3),
    projects: sections,
    otherCompleted: completed.filter((t) => !t.projectId || !projects.some((p) => p.id === t.projectId)),
    upcomingDeliverables,
    // 截止日没有修改历史，后来改期的任务只能按当前截止日判断。
    overdueTasks: reportTasks
      .filter((t) => !t.personalTodoLane && !inArchivedProject(t, archived) && isOverdue(t, asOf))
      .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!)),
    reviews,
    today,
    asOf,
  };
}

/** 例如「S 1 天 · A 3 天 · 休息 1 天」 */
export const gradeDaysText = (r: Pick<WeeklyReport, 'gradeDays'>) => r.gradeDays.map(({ grade, days }) => _t('{0} {1} 天', [grade ?? '休息', days])).join(' · ');

const md = (s: string) => s.replace(/\s+/g, ' ').trim();
/** 拼接成一句时去掉每段末尾的句号，避免「。；」 */
const clause = (s: string) => md(s).replace(/[。．.；;，,]+$/, '');
const mmdd = (iso: string) => iso.slice(5);

/** 例如「很好 2 天 · 不错 3 天；常见情绪：专注、疲惫」；没有心情和情绪时为空 */
export const moodDaysText = (r: Pick<WeeklyReport, 'moodDays' | 'emotions'>) =>
  [
    r.moodDays.map(({ mood, days }) => _t('{0} {1} 天', [MOOD_LABELS[mood - 1], days])).join(' · '),
    r.emotions.length ? _t('常见情绪：{0}', [r.emotions.map((e) => _t(e)).join('、')]) : '',
  ].filter(Boolean).join('；');

/** mood：要不要写心情概况（设置里的 weeklyReportMood） */
export function weeklyReportMarkdown(r: WeeklyReport, { mood = true }: { mood?: boolean } = {}): string {
  const delta = r.focusMinutes - r.prevFocusMinutes;
  const deltaText =
    r.prevFocusMinutes === 0 ? '' : _t('（上周 {0}，{1}{2}）', [formatHoursShort(r.prevFocusMinutes), delta >= 0 ? '+' : '−', formatHoursShort(Math.abs(delta))]);
  const lines: string[] = [
    _t('# 周报 · 第 {0} 周（{1} ~ {2}）', [r.weekNumber, r.weekStart, r.weekEnd]),
    '',
    _t('- **专注投入**：{0}{1}{2}', [formatHoursShort(r.focusMinutes), r.manualMinutes > 0 ? `（含补记 ${formatHoursShort(r.manualMinutes)}）` : '', deltaText]),
    _t('- **完成任务**：{0} 项{1}', [r.completedCount, r.onTimeRate === null ? '' : `，按时 ${r.onTimeRate}%`]),
    _t('- **活跃天数**：{0} / 7 天 · 写复盘 {1} 天', [r.activeDays, r.reviewDays]),
  ];
  if (r.gradeDays.length) lines.push(_t('- **推进评级**：{0}', [gradeDaysText(r)]));
  if (mood && moodDaysText(r)) lines.push(_t('- **心情**：{0}', [moodDaysText(r)]));

  if (r.projects.length > 0) {
    lines.push('', _t('## 各项目进展'));
    for (const s of r.projects) {
      lines.push('', `### ${s.project.title} · ${formatHoursShort(s.minutes)}`);
      if (s.blockedReason) lines.push(_t('- **阻塞**：{0}', [md(s.blockedReason)]));
      // 回看已结束的周时，周末之后才归档的项目不写「已完成」
      if (s.project.status === 'done' && s.project.completedAt && s.project.completedAt < parseIsoDate(shiftIso(r.weekEnd, 1)).getTime()) lines.push(_t('- **项目已完成**（{0}）', [mmdd(isoDateOfTs(s.project.completedAt))]));
      for (const ph of s.phases) {
        const details = [];
        if (ph.done !== null) details.push(ph.done ? _t('已完成') : _t('推进中'));
        if (ph.totalTasks > 0 || ph.done === null) details.push(_t('任务 {0}/{1}', [ph.doneTasks, ph.totalTasks]));
        lines.push(`- **${ph.label}**（${details.join('，')}）`);
      }
      if (s.completed.length > 0) {
        lines.push(_t('- 本周完成：'));
        for (const t of s.completed) lines.push(`  - ${md(t.title)}`);
      }
      for (const d of s.deliverables) {
        const status = d.status === null ? '' : `— ${DELIVERABLE_STATUS_LABEL[d.status]}`;
        const due = d.targetDate ? _t(' · 目标 {0}', [mmdd(d.targetDate)]) : '';
        const note = d.outcomeNote.trim() ? `：${md(d.outcomeNote)}` : '';
        lines.push(_t('- 交付物「{0}」{1}{2}{3}', [md(d.title), status, due, note]));
      }
      if (s.notes.length > 0) {
        lines.push(_t('- 笔记：{0}', [s.notes.map((n) => `${md(n.title || '未命名笔记')}（${mmdd(isoDateOfTs(n.updatedAt))}）`).join('；')]));
      }
    }
  }

  if (r.otherCompleted.length > 0) {
    lines.push('', _t('## 其他完成 / 计划外产出'));
    for (const t of r.otherCompleted) lines.push(`- ${md(t.title)}${t.isQuickWin ? _t('（计划外）') : ''}`);
  }

  if (r.upcomingDeliverables.length > 0 || r.overdueTasks.length > 0) {
    lines.push('', _t('## 下周关注'));
    for (const { project, deliverable: d } of r.upcomingDeliverables) {
      const overdue = d.targetDate! < r.asOf ? _t('（已逾期）') : '';
      lines.push(_t('- {0} 交付「{1}」{2} — {3} · {4}', [mmdd(d.targetDate!), md(d.title), overdue, project.title, DELIVERABLE_STATUS_LABEL[d.status]]));
    }
    if (r.overdueTasks.length > 0) {
      if (r.asOf > r.weekEnd) lines.push(_t('以下任务按现有截止日和完成时间回算，未还原当时的等待状态。'));
      const names = r.overdueTasks.slice(0, 5).map((t) => md(t.title)).join('、');
      lines.push(_t('- 已逾期未完成的任务 {0} 项：{1}{2}', [r.overdueTasks.length, names, r.overdueTasks.length > 5 ? ' 等' : '']));
    }
  }

  if (r.reviews.length > 0) {
    lines.push('', _t('## 每日复盘摘录'));
    for (const rv of r.reviews) {
      const parts = [
        rv.winNote.trim() && _t('进展：{0}', [clause(rv.winNote)]),
        rv.blockerNote.trim() && _t('卡点：{0}', [clause(rv.blockerNote)]),
        rv.nextStepNote.trim() && _t('下一步：{0}', [clause(rv.nextStepNote)]),
      ].filter(Boolean);
      lines.push(`- **${mmdd(rv.date)}** ${parts.join('；')}`);
    }
  }

  return lines.join('\n');
}
