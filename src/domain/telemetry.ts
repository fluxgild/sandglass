import {
  daysFromToday,
  formatHoursShort,
  formatTimerMMSS,
  getWeekDates,
  isoDateOfTs,
  minutesUntilTime,
  shiftIso,
  todayIso,
} from '../utils/date';
import { gradeDay } from './grade';
import { countsForProgress, projectWork, type ProjectWork } from './workProgress';
import { MOTIFS } from './motifs';
import { archivedProjectIds, inArchivedProject, isArchived, isOverdue, isTodayTodo, onHomeTracks } from './projectStatus';
import type { TrayContext } from '../platform/timerService';
import type {
  AppSettings,
  DayGrade,
  TimerSnapshot,
  FocusSession,
  Project,
  Task,
} from './types';

/** 补记的专注（R4）：算进总时长，但起止时间是估的，不进 24 小时分布和专注深度 */
import { t as _t } from '../i18n';
export const isManualSession = (s: Pick<FocusSession, 'source'>) => s.source === 'manual';
const manualMinutesOf = (sessions: FocusSession[]) =>
  sessions.reduce((sum, s) => sum + (isManualSession(s) ? s.durationMinutes : 0), 0);

/** 一轮专注按实际跨越的小时拆开：按起止时间里每个小时所占的比例分配专注分钟 */
export function splitSessionByHour(s: Pick<FocusSession, 'startedAt' | 'endedAt' | 'durationMinutes'>): Array<{ hour: number; minutes: number }> {
  const span = s.endedAt - s.startedAt;
  // 起止异常（或跨了一周以上）时整轮算进开始的那个小时
  if (span <= 0 || span > 7 * 86_400_000) return [{ hour: new Date(s.startedAt).getHours(), minutes: s.durationMinutes }];
  const parts: Array<{ hour: number; minutes: number }> = [];
  let t = s.startedAt;
  while (t < s.endedAt) {
    const d = new Date(t);
    const end = Math.min(new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime(), s.endedAt);
    parts.push({ hour: d.getHours(), minutes: (s.durationMinutes * (end - t)) / span });
    t = end;
  }
  return parts;
}

export interface StrataSegment {
  projectId: string | null;
  label: string;
  color: string;
  minutes: number;
  percent: number;
}

export interface TodayStats {
  todayDate: string;
  doneCount: number;
  totalCount: number;
  completionRate: number;
  focusMinutes: number;
  /** focusMinutes 里补记的部分 */
  manualMinutes: number;
  /** 推进评级和怎么算的（含正在计时的这一轮） */
  grade: DayGrade;
  strata: StrataSegment[];
  nextEvent: { task: Task; minutesUntil: number } | null;
  completedToday: Task[];
}

/** 正在计时这一轮已过的整分钟（暂停中按已过的算，番茄钟不超过目标时长）；各处「今日专注」都加上它 */
export function runningFocusMinutes(timer: TimerSnapshot | null | undefined, now = Date.now()): number {
  if (!timer) return 0;
  const elapsed = elapsedOf(timer, now);
  return Math.floor((timer.mode === 'pomodoro' ? Math.min(elapsed, timer.targetSeconds) : elapsed) / 60);
}

/** 今日统计。传入计时器时，「今日专注」、投入分层和评级都算上正在计时的这一轮 */
export function computeTodayStats(
  tasks: Task[],
  projects: Project[],
  sessions: FocusSession[],
  dailyGoalHours: number,
  now = new Date(),
  timer: TimerSnapshot | null = null,
): TodayStats {
  const today = todayIso(now);
  const projectMap = new Map(projects.map((p) => [p.id, p]));

  const completedToday = tasks
    .filter((t) => !t.personalTodoLane && t.done && t.completedAt !== null && isoDateOfTs(t.completedAt) === today)
    .sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0));

  const archived = archivedProjectIds(projects);
  const activeToday = tasks.filter((t) => isTodayTodo(t, today) && !inArchivedProject(t, archived));

  const doneCount = completedToday.length;
  const totalCount = Math.max(doneCount + activeToday.length, doneCount);
  const completionRate = totalCount === 0 ? 0 : Math.round((doneCount / totalCount) * 100);

  const todaySessions = sessions.filter((s) => isoDateOfTs(s.endedAt) === today);
  const liveMinutes = runningFocusMinutes(timer, now.getTime());
  const liveTask = timer?.taskAtStart ?? (timer?.taskId ? tasks.find(t => t.id === timer.taskId) : null);
  const focusMinutes = todaySessions.reduce((sum, s) => sum + s.durationMinutes, 0) + liveMinutes;

  // 今日投入分层：只看专注记录（含补记）和正在计时的这一轮，不拿预估用时凑
  const bucket = new Map<string, { projectId: string | null; label: string; color: string; minutes: number }>();
  const addMinutes = (projectId: string | null, mins: number) => {
    const key = projectId ?? '__general';
    const proj = projectId ? projectMap.get(projectId) : undefined;
    const prev = bucket.get(key) ?? {
      projectId,
      label: proj ? proj.title : _t('日常推进'),
      color: proj ? proj.color : 'var(--ink-muted)',
      minutes: 0,
    };
    prev.minutes += mins;
    bucket.set(key, prev);
  };

  for (const s of todaySessions) {
    addMinutes(s.projectId, s.durationMinutes);
  }
  if (liveMinutes > 0) addMinutes(liveTask?.projectId ?? null, liveMinutes);

  const totalStrataMinutes = [...bucket.values()].reduce((acc, x) => acc + x.minutes, 0) || 1;
  const strata: StrataSegment[] = [...bucket.values()]
    .sort((a, b) => b.minutes - a.minutes)
    .map((item) => ({
      ...item,
      percent: Math.round((item.minutes / totalStrataMinutes) * 100),
    }));

  // Next scheduled event today
  const upcomingScheduled = tasks
    .filter((t) => !t.personalTodoLane && !t.done && !inArchivedProject(t, archived) && t.scheduledDate === today && t.scheduledStart)
    .map((task) => ({ task, minutesUntil: minutesUntilTime(task.scheduledStart!, now) }))
    .filter((item) => item.minutesUntil >= -10)
    .sort((a, b) => a.minutesUntil - b.minutesUntil);

  const manualMinutes = manualMinutesOf(todaySessions);
  const grade = gradeDay({
    date: today,
    done: completedToday,
    open: activeToday,
    projects,
    focusMinutes,
    manualMinutes,
    goalMinutes: Math.max(60, dailyGoalHours * 60),
  });

  return {
    todayDate: today,
    doneCount,
    totalCount,
    completionRate,
    focusMinutes,
    manualMinutes,
    grade,
    strata,
    nextEvent: upcomingScheduled[0] ?? null,
    completedToday,
  };
}

export interface WeeklyTelemetry {
  thisWeekMinutes: number;
  /** thisWeekMinutes 里补记的部分 */
  manualThisWeekMinutes: number;
  lastWeekMinutes: number;
  weekDeltaMinutes: number;
  completedThisWeek: number;
  /** 本周完成、有截止日的任务里按时完成的比例；没有这样的任务时为 null */
  onTimeRate: number | null;
  currentOverdueCount: number;
  distractionsThisWeek: number;
  topDistractionReason: string;
  streakDays: number;
}

export function computeWeeklyTelemetry(
  tasks: Task[],
  sessions: FocusSession[],
  projects: Project[],
  now = new Date(),
): WeeklyTelemetry {
  const archived = archivedProjectIds(projects);
  const today = todayIso(now);
  // 「本周」= 周一到今天，和周报一致；「较上周」比上周一到上周的同一天
  const weekStart = getWeekDates(today)[0];
  const prevWeekStart = shiftIso(weekStart, -7);
  const prevSameDay = shiftIso(today, -7);

  let thisWeekMinutes = 0;
  let manualThisWeekMinutes = 0;
  let lastWeekMinutes = 0;
  let distractionsThisWeek = 0;
  const reasonCounts = new Map<string, number>();
  const activeDates = new Set<string>();

  for (const s of sessions) {
    const day = isoDateOfTs(s.endedAt);
    if (s.durationMinutes > 0) activeDates.add(day);
    if (day >= weekStart && day <= today) {
      thisWeekMinutes += s.durationMinutes;
      if (isManualSession(s)) manualThisWeekMinutes += s.durationMinutes;
      distractionsThisWeek += s.distractions;
      for (const reason of s.distractionReasons) {
        reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1);
      }
    } else if (day >= prevWeekStart && day <= prevSameDay) {
      lastWeekMinutes += s.durationMinutes;
    }
  }

  let completedThisWeek = 0;
  let onTimeNumerator = 0;
  let onTimeDenominator = 0;
  let currentOverdueCount = 0;

  for (const t of tasks) {
    // 逾期只看还在推进的：临时待办、已归档项目里的任务不算；单独显示，不算进按时完成率
    if (!t.personalTodoLane && !inArchivedProject(t, archived) && isOverdue(t, today)) {
      currentOverdueCount += 1;
    }
    if (!t.personalTodoLane && t.done && t.completedAt !== null) {
      const day = isoDateOfTs(t.completedAt);
      activeDates.add(day);
      if (day >= weekStart && day <= today) {
        completedThisWeek += 1;
        if (t.dueDate) {
          onTimeDenominator += 1;
          if (day <= t.dueDate) onTimeNumerator += 1;
        }
      }
    }
  }

  let streakDays = 0;
  for (let i = 0; i < 365; i += 1) {
    const d = shiftIso(today, -i);
    if (activeDates.has(d)) streakDays += 1;
    else if (i === 0) continue; // allow today not yet finished
    else break;
  }

  const topReason = [...reasonCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? _t('暂无明显干扰');
  const onTimeRate = onTimeDenominator === 0 ? null : Math.round((onTimeNumerator / onTimeDenominator) * 100);

  return {
    thisWeekMinutes,
    manualThisWeekMinutes,
    lastWeekMinutes,
    weekDeltaMinutes: thisWeekMinutes - lastWeekMinutes,
    completedThisWeek,
    onTimeRate,
    currentOverdueCount,
    distractionsThisWeek,
    topDistractionReason: topReason,
    streakDays,
  };
}

export interface PolarHourBucket {
  hour: number; // 0..23
  minutes: number;
  ratio: number; // 0..1
}

export function computePolarClock(sessions: FocusSession[]): {
  buckets: PolarHourBucket[];
  peakHour: number;
  peakWindowLabel: string;
} {
  const mins = new Array<number>(24).fill(0);
  for (const s of sessions) {
    if (isManualSession(s)) continue;
    for (const part of splitSessionByHour(s)) mins[part.hour] += part.minutes;
  }
  const maxVal = Math.max(...mins, 1);
  let peakHour = 10;
  let bestSum = -1;
  for (let h = 0; h < 24; h += 1) {
    const windowSum = mins[h] + mins[(h + 1) % 24];
    if (windowSum > bestSum) {
      bestSum = windowSum;
      peakHour = h;
    }
  }
  const pad = (n: number) => `${String(n % 24).padStart(2, '0')}:00`;
  return {
    buckets: mins.map((m, hour) => ({ hour, minutes: m, ratio: m / maxVal })),
    peakHour,
    peakWindowLabel: bestSum > 0 ? `${pad(peakHour)}–${pad(peakHour + 2)}` : _t('待积累'),
  };
}

export interface DailyTrendPoint {
  date: string;
  label: string;
  focusMinutes: number;
  /** focusMinutes 里补记的部分 */
  manualMinutes: number;
  completedTasks: number;
}

export function computeDailyTrend(
  tasks: Task[],
  sessions: FocusSession[],
  days = 14,
  now = new Date(),
): DailyTrendPoint[] {
  const today = todayIso(now);
  const map = new Map<string, DailyTrendPoint>();
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = shiftIso(today, -i);
    map.set(date, {
      date,
      label: date.slice(5).replace('-', '/'),
      focusMinutes: 0,
      manualMinutes: 0,
      completedTasks: 0,
    });
  }
  for (const s of sessions) {
    const pt = map.get(isoDateOfTs(s.endedAt));
    if (!pt) continue;
    pt.focusMinutes += s.durationMinutes;
    if (isManualSession(s)) pt.manualMinutes += s.durationMinutes;
  }
  for (const t of tasks) {
    if (!t.personalTodoLane && t.done && t.completedAt !== null) {
      const pt = map.get(isoDateOfTs(t.completedAt));
      if (pt) pt.completedTasks += 1;
    }
  }
  return [...map.values()];
}

export interface DeepFlowDistribution {
  fragmentCount: number; // < 15m
  standardCount: number; // 15-29m
  deepCount: number; // >= 30m
  deepPercent: number;
  longestSessionMinutes: number;
  averageSessionMinutes: number;
}

export function computeDeepFlowDistribution(allSessions: FocusSession[]): DeepFlowDistribution {
  const sessions = allSessions.filter((s) => !isManualSession(s));
  if (sessions.length === 0) {
    return {
      fragmentCount: 0,
      standardCount: 0,
      deepCount: 0,
      deepPercent: 0,
      longestSessionMinutes: 0,
      averageSessionMinutes: 0,
    };
  }
  let fragmentCount = 0;
  let standardCount = 0;
  let deepCount = 0;
  let longest = 0;
  let sum = 0;
  for (const s of sessions) {
    sum += s.durationMinutes;
    if (s.durationMinutes > longest) longest = s.durationMinutes;
    if (s.durationMinutes < 15) fragmentCount += 1;
    else if (s.durationMinutes < 30) standardCount += 1;
    else deepCount += 1;
  }
  return {
    fragmentCount,
    standardCount,
    deepCount,
    deepPercent: Math.round((deepCount / sessions.length) * 100),
    longestSessionMinutes: longest,
    averageSessionMinutes: Math.round(sum / sessions.length),
  };
}

export interface HeatmapDay {
  date: string;
  focusMinutes: number;
  /** focusMinutes 里补记的部分 */
  manualMinutes: number;
  completedTasks: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export function computeHeatmap90(
  tasks: Task[],
  sessions: FocusSession[],
  days = 90,
  now = new Date(),
): HeatmapDay[] {
  const today = todayIso(now);
  const map = new Map<string, { focusMinutes: number; manualMinutes: number; completedTasks: number }>();
  for (let i = days - 1; i >= 0; i -= 1) {
    map.set(shiftIso(today, -i), { focusMinutes: 0, manualMinutes: 0, completedTasks: 0 });
  }
  for (const s of sessions) {
    const d = map.get(isoDateOfTs(s.endedAt));
    if (!d) continue;
    d.focusMinutes += s.durationMinutes;
    if (isManualSession(s)) d.manualMinutes += s.durationMinutes;
  }
  for (const t of tasks) {
    if (!t.personalTodoLane && t.done && t.completedAt !== null) {
      const d = map.get(isoDateOfTs(t.completedAt));
      if (d) d.completedTasks += 1;
    }
  }
  return [...map.entries()].map(([date, info]) => {
    const score = info.focusMinutes + info.completedTasks * 20;
    const level: 0 | 1 | 2 | 3 | 4 =
      score === 0 ? 0 : score < 60 ? 1 : score < 140 ? 2 : score < 240 ? 3 : 4;
    return { date, ...info, level };
  });
}

export interface ProjectProgress {
  /** 0–100：已完成阶段 + 当前阶段任务完成比例（按阶段平均折算）；没有阶段时按任务算 */
  percent: number;
  /** 当前阶段序号（从 1 开始）；没有阶段时为 0 */
  phaseIndex: number;
  phaseCount: number;
  /** 当前阶段（没有阶段时为整个项目）里非重复任务的完成数 / 总数 */
  phaseTasksDone: number;
  phaseTasksTotal: number;
  /** 例如「阶段 2/3 · 任务 6/9」 */
  label: string;
}

export { countsForProgress };

/** 某个阶段里计入进度的任务：完成数 / 总数（重复任务不算） */
export function phaseTaskCounts(tasks: Task[], milestoneId: string): { done: number; total: number } {
  const list = tasks.filter((t) => t.milestoneId === milestoneId && countsForProgress(t));
  return { done: list.filter((t) => t.done).length, total: list.length };
}

export function computeProjectProgress(project: Project, tasks: Task[]): ProjectProgress {
  return progressFromWork(project, projectWork(project, tasks, []));
}

function progressFromWork(project: Project, work: ProjectWork): ProjectProgress {
  // 阶段在存储时已按 sortPhases 排好，这里直接按数组顺序，和界面编号一致
  const phases = project.milestones;
  const ratio = (done: number, total: number) => total ? done / total : 0;

  if (phases.length === 0) {
    const { done, total } = work;
    const percent = project.status === 'done' ? 100 : Math.round(ratio(done, total) * 100);
    return {
      percent,
      phaseIndex: 0,
      phaseCount: 0,
      phaseTasksDone: done,
      phaseTasksTotal: total,
      label: project.status === 'done' ? _t('已完成') : total > 0 ? _t('任务 {0}/{1}', [done, total]) : _t('还没有任务'),
    };
  }

  const current = phases.find((ph) => !ph.done);
  const row = current && work.phases.get(current.id);
  const currentDone = row?.done ?? 0;
  const currentTotal = row?.total ?? 0;
  const raw = project.status === 'done' ? 1 : (work.closed + ratio(currentDone, currentTotal)) / phases.length;
  const percent = Math.min(100, Math.round(raw * 100));
  const phaseIndex = current ? phases.indexOf(current) + 1 : phases.length;
  const label =
    project.status === 'done'
      ? _t('已完成')
      : current
        ? _t('阶段 {0}/{1}', [phaseIndex, phases.length]) + (currentTotal > 0 ? _t(' · 任务 {0}/{1}', [currentDone, currentTotal]) : '')
        : _t('{0} 个阶段全部完成', [phases.length]);
  return {
    percent,
    phaseIndex,
    phaseCount: phases.length,
    phaseTasksDone: currentDone,
    phaseTasksTotal: currentTotal,
    label,
  };
}

export interface ProjectHealthItem {
  project: Project;
  work: ProjectWork;
  /** 非重复任务的总数 / 完成数 */
  totalTasks: number;
  doneTasks: number;
  progressPercent: number;
  progress: ProjectProgress;
  totalFocusMinutes: number;
  daysLeft: number | null;
  daysSinceActivity: number;
  /** 只对「推进中」的项目判断：5 天以上没有任何动静 */
  stagnant: boolean;
  atRisk: boolean;
  nextTask: Task | null;
}

export function computeProjectHealth(
  projects: Project[],
  tasks: Task[],
  sessions: FocusSession[],
  now = new Date(),
): ProjectHealthItem[] {
  const today = todayIso(now);
  const nowTs = now.getTime();

  const byProject = new Map(projects.map(p => [p.id, [] as Task[]]));
  for (const task of tasks) if (task.projectId) byProject.get(task.projectId)?.push(task);
  return projects.map((project) => {
    const projTasks = byProject.get(project.id)!;
    const work = projectWork(project, projTasks, projects);
    const progress = progressFromWork(project, work);
    const progressPercent = progress.percent;

    const projSessions = sessions.filter((s) => s.projectId === project.id);
    const totalFocusMinutes = projSessions.reduce((acc, s) => acc + s.durationMinutes, 0);

    const lastActivityTs = Math.max(
      project.updatedAt,
      ...projTasks.map((t) => t.updatedAt),
      ...projSessions.map((s) => s.endedAt),
    );
    const daysSinceActivity = Math.max(0, Math.floor((nowTs - lastActivityTs) / 86_400_000));
    const daysLeft = project.deadline ? daysFromToday(project.deadline, today) : null;
    const stagnant = project.status === 'active' && daysSinceActivity >= 5;
    const atRisk =
      onHomeTracks(project.status) &&
      daysLeft !== null &&
      daysLeft <= 7 &&
      progressPercent < 85;

    const nextTask =
      projTasks
        .filter((t) => !t.done && !t.waitingFor)
        .sort((a, b) => Number(b.isFocus) - Number(a.isFocus) || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))[0] ??
      null;

    return {
      project,
      work,
      totalTasks: work.total,
      doneTasks: work.done,
      progressPercent,
      progress,
      totalFocusMinutes,
      daysLeft,
      daysSinceActivity,
      stagnant,
      atRisk,
      nextTask,
    };
  });
}

export function computeProcrastinationTraps(tasks: Task[]): Task[] {
  return tasks
    .filter((t) => !t.done && t.deferCount >= 3)
    .sort((a, b) => b.deferCount - a.deferCount);
}

export interface ProjectDayPulse {
  date: string;
  minutes: number;
  completed: number;
  level: 0 | 1 | 2 | 3 | 4;
}

/**
 * Computes daily real effort per project for the Dual-Layer Gantt & Project Tracks
 * so planned schedules can be contrasted directly against real daily execution.
 */
export function computeProjectDailyPulse(
  projectId: string,
  tasks: Task[],
  sessions: FocusSession[],
  dates: string[],
): ProjectDayPulse[] {
  const map = new Map<string, { minutes: number; completed: number }>();
  for (const d of dates) {
    map.set(d, { minutes: 0, completed: 0 });
  }
  for (const s of sessions) {
    if (s.projectId !== projectId) continue;
    const cell = map.get(isoDateOfTs(s.endedAt));
    if (cell) cell.minutes += s.durationMinutes;
  }
  for (const t of tasks) {
    if (t.projectId !== projectId || !t.done || t.completedAt === null) continue;
    const cell = map.get(isoDateOfTs(t.completedAt));
    if (cell) cell.completed += 1;
  }
  return dates.map((date) => {
    const info = map.get(date) ?? { minutes: 0, completed: 0 };
    const score = info.minutes + info.completed * 20;
    const level: 0 | 1 | 2 | 3 | 4 =
      score === 0 ? 0 : score < 35 ? 1 : score < 80 ? 2 : score < 140 ? 3 : 4;
    return { date, ...info, level };
  });
}

function elapsedOf(timer: TimerSnapshot, now: number): number {
  const live = timer.running && timer.resumedAt !== null ? Math.max(0, now - timer.resumedAt) : 0;
  return Math.floor((timer.accumulatedMs + live) / 1000);
}

/**
 * 状态栏上下文：除计时以外的部分由前端按业务数据算好，
 * 计时部分（含暂停标记）由 Rust 端每秒拼接，见 src-tauri/src/timer.rs#compose_tray_title。
 */
export function buildStatusBarContext(
  settings: AppSettings,
  timer: TimerSnapshot,
  todayStats: TodayStats,
  projects: Project[],
  tasks: Task[],
  now = Date.now(),
): TrayContext {
  const cfg = settings.statusBar;
  if (cfg.density === 'icon') return { showTimer: false, timerLabel: '', rest: '', fallback: '' };
  const motif = MOTIFS[settings.motif];
  const timerActive = timer.running || elapsedOf(timer, now) > 0;
  const showTimer = cfg.showFocusTimer && timerActive;
  const focusTask = timer.taskId ? tasks.find((t) => t.id === timer.taskId) : null;
  const timerLabel = focusTask ? focusTask.title.slice(0, cfg.density === 'compact' ? 6 : 10) : '专注';

  const parts: string[] = [];
  if (cfg.showTodayProgress) {
    parts.push(
      cfg.density === 'compact'
        ? `${todayStats.doneCount}/${todayStats.totalCount}`
        : `${motif.statusVerb} ${todayStats.doneCount}/${todayStats.totalCount}`,
    );
  }
  if (cfg.showNextEvent && todayStats.nextEvent && cfg.density === 'standard') {
    const { task, minutesUntil } = todayStats.nextEvent;
    const shortName = task.title.length > 6 ? `${task.title.slice(0, 6)}` : task.title;
    const timeBadge =
      minutesUntil <= 0 ? _t('进行中') : minutesUntil < 60 ? _t('{0}m后', [minutesUntil]) : task.scheduledStart ?? '';
    parts.push(`${timeBadge} ${shortName}`.trim());
  }
  if (cfg.showPinnedDdl) {
    const ddlProj =
      (cfg.pinnedDdlProjectId
        ? projects.find((p) => p.id === cfg.pinnedDdlProjectId && p.deadline && !isArchived(p))
        : null) ??
      projects
        .filter((p) => !isArchived(p) && p.deadline)
        .sort((a, b) => a.deadline!.localeCompare(b.deadline!))[0];
    if (ddlProj && ddlProj.deadline) {
      const left = daysFromToday(ddlProj.deadline, todayStats.todayDate);
      const shortProj = ddlProj.title.split(/\s+/)[0]?.slice(0, 6) || ddlProj.title.slice(0, 5);
      parts.push(`${shortProj} ${left >= 0 ? `${left}d` : _t('超{0}d', [-left])}`);
    }
  }
  if (cfg.showTodayHours) {
    parts.push(formatHoursShort(todayStats.focusMinutes));
  }
  const maxParts = (cfg.density === 'compact' ? 2 : 3) - (showTimer ? 1 : 0);
  return { showTimer, timerLabel, rest: parts.slice(0, maxParts).join(' · '), fallback: '' };
}

/** 与 Rust compose_tray_title 同构，用于窗口内的状态栏预览 */
export function composeStatusBarText(ctx: TrayContext, timer: TimerSnapshot, now = Date.now()): string {
  const parts: string[] = [];
  if (ctx.showTimer && (timer.running || elapsedOf(timer, now) > 0)) {
    const elapsed = elapsedOf(timer, now);
    const display = timer.mode === 'stopwatch' ? elapsed : Math.max(0, timer.targetSeconds - elapsed);
    const marker = timer.running ? '' : '⏸ ';
    parts.push(`${marker}${formatTimerMMSS(display)} ${ctx.timerLabel}`.trim());
  }
  if (ctx.rest.trim()) parts.push(ctx.rest.trim());
  return parts.length ? parts.join(' · ') : ctx.fallback;
}

export function buildElasticStatusBarText(
  settings: AppSettings,
  timer: TimerSnapshot,
  todayStats: TodayStats,
  projects: Project[],
  tasks: Task[],
  now = Date.now(),
): string {
  return composeStatusBarText(buildStatusBarContext(settings, timer, todayStats, projects, tasks, now), timer, now);
}
