/**
 * 给本地 Agent（MCP）用的读接口：纯函数，输入一份快照，输出精简过的 JSON。
 * 应用内（运行时）和 MCP 桥（应用没开时读数据库）共用这一份代码。
 *
 * 能算好的结论（逾期天数、阶段超期、顺延次数、子步骤进度）都在这里算好再给，
 * 助手不用自己推算，也不容易算错。写操作的参数校验在 agentWrite.ts。
 */
import { PROJECT_STATUS_LABEL, type Deliverable, type NoteItem, type Project, type SandglassSnapshot, type Task, type TimerSnapshot } from './types';
import { computeProjectHealth, phaseTaskCounts, runningFocusMinutes } from './telemetry';
import { isOverdue, isTodayTodo, liveTasks, personalTodos } from './projectStatus';
import { phaseCode, phaseName, phaseOverdueDays } from './phase';
import { resolveNoteRef } from './noteRefs';
import { deliverableMaterials, deliverableNotes, isNoteEvidence } from './deliverables';
import { daysFromToday, isoDateOfTs, shiftIso, todayIso } from '../utils/date';
import { computeWeeklyReport, weekStartOf, weeklyReportMarkdown } from '../utils/weeklyReport';
import { buildProjectPhaseReportMarkdown } from '../utils/artifactExport';

import { t as _t } from '../i18n';
export class AgentInputError extends Error {}

/** 应用内读时可以多给的东西（应用没开时没有） */
export interface AgentReadExtras {
  timer?: TimerSnapshot;
}

/* ---------------- 共用的小工具 ---------------- */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
export function str(v: unknown, name: string, { required = false, max = 500, trim = true } = {}): string | undefined {
  if (v === undefined || v === null || v === '') {
    if (required) throw new AgentInputError(_t('缺少参数 {0}', [name]));
    return undefined;
  }
  if (typeof v !== 'string') throw new AgentInputError(_t('{0} 必须是字符串', [name]));
  const t = trim ? v.trim() : v;
  if (required && !t.trim()) throw new AgentInputError(_t('缺少参数 {0}', [name]));
  if (t.length > max) throw new AgentInputError(_t('{0} 太长（最多 {1} 字）', [name, max]));
  return t;
}
export function date(v: unknown, name: string): string | undefined {
  const t = str(v, name, { max: 10 });
  if (t === undefined) return t;
  // 格式对、而且是真实存在的日期（拒绝 2026-02-30 这类会被 Date 顺延的值）
  const d = ISO.test(t) ? new Date(`${t}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t)
    throw new AgentInputError(_t('{0} 要用 YYYY-MM-DD 格式，并且是存在的日期', [name]));
  return t;
}
/** 可选的整数参数：给了就必须是 min–max 之间的数 */
export function int(v: unknown, name: string, min: number, max: number): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < min || n > max) throw new AgentInputError(_t('{0} 要是 {1}–{2} 之间的数', [name, min, max]));
  return Math.round(n);
}
/** 按 id 或完整名称找项目；名称撞车时要求改用 id */
export function findProject(s: SandglassSnapshot, ref: string): Project {
  const byId = s.projects.find((x) => x.id === ref);
  if (byId) return byId;
  const byTitle = s.projects.filter((x) => x.title === ref);
  if (byTitle.length > 1)
    throw new AgentInputError(_t('有 {0} 个项目都叫「{1}」，请改用 id：{2}', [byTitle.length, ref, byTitle.map((p) => p.id).join('、')]));
  if (!byTitle[0]) throw new AgentInputError(_t('找不到项目：{0}（先用 list_projects 查 id）', [ref]));
  return byTitle[0];
}
/** 在项目里按 id 或阶段名称找阶段 */
export function findPhase(p: Project, ref: string) {
  const byId = p.milestones.find((m) => m.id === ref);
  if (byId) return byId;
  const matches = p.milestones.filter((m) => phaseName(m.title) === ref || m.title === ref);
  if (matches.length > 1) throw new AgentInputError(_t('「{0}」对应多个阶段，请用阶段 id：{1}', [ref, matches.map((m) => m.id).join('、')]));
  if (!matches[0]) throw new AgentInputError(_t('项目「{0}」里没有阶段：{1}（用 get_project 查阶段 id）', [p.title, ref]));
  return matches[0];
}
export function findTask(s: SandglassSnapshot, id: string): Task {
  const t = s.tasks.find((x) => x.id === id);
  if (!t) throw new AgentInputError(_t('找不到任务：{0}（先用 get_today 或 get_project 查 id）', [id]));
  return t;
}

const phaseLabel = (p: Project | undefined, milestoneId: string | null) => {
  if (!p || !milestoneId) return null;
  const idx = p.milestones.findIndex((m) => m.id === milestoneId);
  return idx < 0 ? null : `${phaseCode(idx)} ${phaseName(p.milestones[idx].title)}`;
};

/** 任务的摘要：列表里用 */
function taskBrief(t: Task, projects: Map<string, Project>, today: string) {
  const p = t.projectId ? projects.get(t.projectId) : undefined;
  return {
    id: t.id,
    title: t.title,
    project: p?.title ?? null,
    projectId: t.projectId,
    projectStatus: p ? p.status : undefined,
    pinnedProject: p?.pinned || undefined,
    phase: phaseLabel(p, t.milestoneId),
    phaseId: t.milestoneId,
    board: t.boardStatus,
    done: t.done,
    priority: t.priority,
    dueDate: t.dueDate,
    overdueDays: isOverdue(t, today) ? -daysFromToday(t.dueDate!, today) : undefined,
    todayPick: t.isFocus || undefined,
    waiting_on: t.waitingOn ? { kind: t.waitingOn.kind, id: t.waitingOn.id, project_id: t.waitingOn.projectId } : null,
    waitingFor: t.waitingFor || undefined,
    followUpDate: t.waitingFor ? t.followUpDate || undefined : undefined,
    scheduledDate: t.scheduledDate,
    scheduledTime: t.scheduledStart ? `${t.scheduledStart}${t.scheduledEnd ? `-${t.scheduledEnd}` : ''}` : null,
    estimatedMinutes: t.estimatedMinutes || undefined,
    deferCount: t.deferCount || undefined,
    subtasks: t.subtasks.length ? `${t.subtasks.filter((x) => x.done).length}/${t.subtasks.length}` : undefined,
    recurring: t.recurrence !== 'none' ? t.recurrence : undefined,
  };
}

const projectMap = (s: SandglassSnapshot) => new Map(s.projects.map((p) => [p.id, p]));

interface PageOptions { limit?: number; offset?: number }

function pageOptions(args: Record<string, unknown>): PageOptions {
  return { limit: int(args.limit, 'limit', 1, 100), offset: int(args.offset, 'offset', 0, Number.MAX_SAFE_INTEGER) };
}

function page<T>(rows: T[], { limit = 50, offset = 0 }: PageOptions) {
  const items = rows.slice(offset, offset + limit);
  const next = offset + items.length;
  return { items, meta: { total: rows.length, nextOffset: next < rows.length ? next : null } };
}

function phaseInfo(p: Project, tasks: Task[], today: string, phases: Project['milestones'], offset: number) {
  const current = p.milestones.find((m) => !m.done);
  return phases.map((m, i) => {
    const c = phaseTaskCounts(tasks, m.id);
    return {
      id: m.id,
      code: phaseCode(offset + i),
      title: phaseName(m.title),
      start: m.startDate,
      end: m.date,
      done: m.done,
      current: m === current || undefined,
      overdueDays: phaseOverdueDays(m, today) || undefined,
      tasks: `${c.done}/${c.total}`,
      goal: m.goal || undefined,
      summary: m.summary || undefined,
    };
  });
}

/* ---------------- 读 ---------------- */

export function listProjects(s: SandglassSnapshot, opts: { includeArchived?: boolean } = {}, now = new Date()) {
  const today = todayIso(now);
  return computeProjectHealth(s.projects, s.tasks, s.focusSessions, now)
    .filter((h) => opts.includeArchived || h.project.status !== 'done')
    .map((h) => {
      const p = h.project;
      const tasks = s.tasks.filter((t) => t.projectId === p.id && !t.done);
      const idx = p.milestones.findIndex((m) => !m.done);
      const current = idx >= 0 ? p.milestones[idx] : null;
      const late = p.status === 'done' ? [] : p.milestones.filter((m) => phaseOverdueDays(m, today) > 0);
      return {
        id: p.id,
        title: p.title,
        status: p.status,
        statusLabel: PROJECT_STATUS_LABEL[p.status],
        blockedReason: p.status === 'blocked' ? p.blockedReason : undefined,
        blockedFollowUpDate: p.status === 'blocked' ? p.blockedFollowUpDate || undefined : undefined,
        pinned: p.pinned || undefined,
        completedAt: p.completedAt ? isoDateOfTs(p.completedAt) : undefined,
        tag: p.tag || null,
        stakeholder: p.stakeholder || null,
        start: p.startDate,
        deadline: p.deadline,
        daysLeft: h.daysLeft,
        progress: `${h.progress.label} · ${h.progressPercent}%`,
        currentPhase: current
          ? { id: current.id, code: phaseCode(idx), title: phaseName(current.title), start: current.startDate, end: current.date, overdueDays: phaseOverdueDays(current, today) || undefined }
          : null,
        overduePhases: late.length ? late.map((m) => ({ id: m.id, title: phaseName(m.title), overdueDays: phaseOverdueDays(m, today) })) : undefined,
        openTasks: tasks.length,
        overdueTasks: tasks.filter((t) => isOverdue(t, today)).length || undefined,
        stagnantDays: h.stagnant ? h.daysSinceActivity : undefined,
        focusHours: Math.round((h.totalFocusMinutes / 60) * 10) / 10,
        resumeNote: p.resumeNote || null,
      };
    });
}

export function getProject(s: SandglassSnapshot, projectId: string, now = new Date(), options: PageOptions = {}) {
  const today = todayIso(now);
  const p = findProject(s, projectId);
  const summary = listProjects({ ...s, projects: [p] }, { includeArchived: true }, now)[0];
  const projects = projectMap(s);
  const tasks = s.tasks.filter((t) => t.projectId === p.id);
  const since = now.getTime() - 7 * 86_400_000;
  const phases = page(p.milestones, options);
  const late = page(summary.overduePhases ?? [], options);
  const deliverables = page(p.deliverables, options);
  const open = page(tasks.filter((t) => !t.done), options);
  const done = page(tasks.filter((t) => t.done && t.completedAt && t.completedAt >= since)
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)), options);
  const notes = page(s.notes.filter((n) => n.projectId === p.id).sort((a, b) => b.updatedAt - a.updatedAt), options);
  const links = page(p.links, options);
  const localPaths = page(p.localPaths, options);
  return {
    ...summary,
    overduePhases: late.items.length ? late.items : undefined,
    description: p.description || null,
    phases: phaseInfo(p, tasks, today, phases.items, options.offset ?? 0),
    deliverables: deliverables.items.map((d) => ({
      ...deliverableResult(s, p, d),
      overdue: d.status !== 'delivered' && !!d.targetDate && d.targetDate < today ? true : undefined,
    })),
    openTasks: open.items.map((t) => taskBrief(t, projects, today)),
    doneLast7Days: done.items.map((t) => ({ id: t.id, title: t.title, completedOn: isoDateOfTs(t.completedAt!) })),
    notes: notes.items.map((n) => ({ id: n.id, title: n.title || _t('无标题'), updatedOn: isoDateOfTs(n.updatedAt) })),
    links: links.items.map((l) => ({ label: l.label, url: l.url })),
    localPaths: localPaths.items.map((l) => ({ label: l.label, path: l.path })),
    paging: {
      phases: phases.meta, overduePhases: late.meta, deliverables: deliverables.meta, openTasks: open.meta,
      doneLast7Days: done.meta, notes: notes.meta, links: links.meta, localPaths: localPaths.meta,
    },
  };
}

export function getTask(s: SandglassSnapshot, taskId: string, now = new Date()) {
  const today = todayIso(now);
  const t = findTask(s, taskId);
  const projects = projectMap(s);
  const p = t.projectId ? projects.get(t.projectId) : undefined;
  const ms = p?.milestones.find((m) => m.id === t.milestoneId);
  const deliverable = p?.deliverables.find((d) => d.id === t.deliverableId);
  return {
    ...taskBrief(t, projects, today),
    notes: t.notes || null,
    subtaskList: t.subtasks.map((x) => ({ title: x.title, done: x.done })),
    phaseDates: ms ? { start: ms.startDate, end: ms.date, overdueDays: phaseOverdueDays(ms, today) || undefined } : undefined,
    deliverable: deliverable ? { id: deliverable.id, title: deliverable.title, status: deliverable.status } : null,
    actualMinutes: t.actualMinutes || undefined,
    createdOn: isoDateOfTs(t.createdAt),
    completedOn: t.completedAt ? isoDateOfTs(t.completedAt) : undefined,
    relatedNotes: s.notes
      .filter((n) => n.refs.some((r) => r.kind === 'task' && r.id === t.id))
      .map((n) => ({ id: n.id, title: n.title || _t('无标题') })),
  };
}

export function getToday(s: SandglassSnapshot, now = new Date(), extras: AgentReadExtras = {}, options: PageOptions = {}) {
  const today = todayIso(now);
  const projects = projectMap(s);
  const live = liveTasks(s.tasks, s.projects);
  const eligible = live
    .filter((t) => isTodayTodo(t, today))
    .map((t) => taskBrief(t, projects, today))
    .sort((a, b) => (b.overdueDays ?? 0) - (a.overdueDays ?? 0) || (a.scheduledTime ?? '99').localeCompare(b.scheduledTime ?? '99'));
  const todo = page(eligible, options);
  const doneToday = page(s.tasks.filter((t) => !t.personalTodoLane && t.done && t.completedAt && isoDateOfTs(t.completedAt) === today), options);
  // 和界面上的「今日专注」同一口径：加上正在计时这一轮已过的整分钟
  const focusMinutes =
    s.focusSessions.filter((f) => isoDateOfTs(f.endedAt) === today).reduce((acc, f) => acc + f.durationMinutes, 0) +
    runningFocusMinutes(extras.timer, now.getTime());
  const mine = personalTodos(s.tasks, today).pending;
  const review = s.dailyReviews.find((r) => r.date === today) ?? null;
  const lateStages = page(s.projects
    .filter((p) => p.status === 'active' || p.status === 'blocked')
    .flatMap((p) => p.milestones.filter((m) => phaseOverdueDays(m, today) > 0).map((m) => ({ project: p.title, projectId: p.id, phaseId: m.id, title: phaseName(m.title), end: m.date, overdueDays: phaseOverdueDays(m, today) }))), options);
  const blocked = page(s.projects.filter((p) => p.status === 'blocked'), options);
  const timer = extras.timer;
  const timerTask = timer?.taskId ? s.tasks.find((t) => t.id === timer.taskId) : undefined;
  return {
    date: today,
    now: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    focusMinutes,
    dailyGoalHours: s.settings.dailyGoalHours,
    pinnedProjects: s.projects.filter((p) => p.pinned && p.status !== 'done').map((p) => p.title),
    blockedProjects: blocked.items.map((p) => ({ title: p.title, reason: p.blockedReason, followUpDate: p.blockedFollowUpDate || undefined })),
    todo: todo.items,
    personalTodos: mine.length ? mine.map((t) => ({ id: t.id, title: t.title })) : undefined,
    overdueCount: eligible.filter((t) => t.overdueDays).length,
    lateStages: lateStages.items,
    doneToday: doneToday.items.map((t) => ({ id: t.id, title: t.title, project: projects.get(t.projectId ?? '')?.title ?? null, unplanned: t.isQuickWin || undefined })),
    paging: { todo: todo.meta, doneToday: doneToday.meta, lateStages: lateStages.meta, blockedProjects: blocked.meta },
    timer: timer
      ? {
          state: timer.running ? 'running' : timer.startedAt !== null || timer.accumulatedMs > 0 ? 'paused' : 'idle',
          mode: timer.mode,
          task: timerTask ? { id: timerTask.id, title: timerTask.title } : null,
          elapsedMinutes: Math.floor((timer.accumulatedMs + (timer.running && timer.resumedAt ? now.getTime() - timer.resumedAt : 0)) / 60000),
          targetMinutes: timer.mode === 'pomodoro' ? Math.round(timer.targetSeconds / 60) : undefined,
        }
      : undefined,
    review: review ? { win: review.winNote, blocker: review.blockerNote, next: review.nextStepNote, mood: review.mood, emotions: review.emotions } : null,
  };
}

export function deliverableResult(s: Pick<SandglassSnapshot, 'notes' | 'tasks'>, project: Project, d: Deliverable) {
  const relatedNotes = deliverableNotes(s.notes, project.id, d.id);
  return {
    id: d.id, title: d.title, status: d.status, phaseId: d.milestoneId, targetDate: d.targetDate,
    outcomeNote: d.outcomeNote || null,
    materials: deliverableMaterials(project, d),
    criteria: d.criteria,
    relatedTaskIds: s.tasks.filter(t => t.projectId === project.id && t.deliverableId === d.id).map(t => t.id),
    relatedNoteIds: relatedNotes.map(n => n.id),
    evidenceNoteIds: relatedNotes.filter(n => isNoteEvidence(n, d.id)).map(n => n.id),
    statusHistory: d.statusHistory,
  };
}

export function listDeliverables(s: SandglassSnapshot, opts: { withinDays?: number } = {}, now = new Date()) {
  const today = todayIso(now);
  const horizon = opts.withinDays !== undefined ? shiftIso(today, opts.withinDays) : null;
  return s.projects
    .filter((p) => p.status !== 'done')
    .flatMap((p) =>
      p.deliverables
        .filter((d) => d.status !== 'delivered' && (!horizon || (!!d.targetDate && d.targetDate <= horizon)))
        .map((d) => ({
          ...deliverableResult(s, p, d),
          project: p.title,
          projectId: p.id,
          phase: phaseLabel(p, d.milestoneId),
          overdue: !!d.targetDate && d.targetDate < today,
        })),
    )
    .sort((a, b) => (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999'));
}

export function focusStats(s: SandglassSnapshot, opts: { days?: number } = {}, now = new Date()) {
  const days = Math.min(90, Math.max(1, Math.round(opts.days ?? 7)));
  const today = todayIso(now);
  const start = shiftIso(today, -(days - 1));
  const titles = new Map(s.projects.map((p) => [p.id, p.title]));
  const byDay = new Map<string, number>();
  const byProject = new Map<string, number>();
  for (const f of s.focusSessions) {
    const day = isoDateOfTs(f.endedAt);
    if (day < start || day > today) continue;
    byDay.set(day, (byDay.get(day) ?? 0) + f.durationMinutes);
    const key = titles.get(f.projectId ?? '') ?? _t('（无项目）');
    byProject.set(key, (byProject.get(key) ?? 0) + f.durationMinutes);
  }
  const daily = Array.from({ length: days }, (_, i) => {
    const d = shiftIso(start, i);
    return { date: d, minutes: byDay.get(d) ?? 0 };
  });
  const completed = s.tasks.filter((t) => !t.personalTodoLane && t.done && t.completedAt && isoDateOfTs(t.completedAt) >= start).length;
  return {
    from: start,
    to: today,
    totalMinutes: daily.reduce((a, d) => a + d.minutes, 0),
    activeDays: daily.filter((d) => d.minutes > 0).length,
    completedTasks: completed,
    daily,
    byProject: [...byProject.entries()].map(([project, minutes]) => ({ project, minutes })).sort((a, b) => b.minutes - a.minutes),
  };
}

function noteRefs(s: SandglassSnapshot, n: NoteItem) {
  const p = n.projectId ? s.projects.find((x) => x.id === n.projectId) : undefined;
  return n.refs.map(r => resolveNoteRef(r, p, s.tasks)).filter(r => r !== null)
    .map(({ ref, label }) => ({ kind: ref.kind, id: ref.id, label, ...(ref.kind === 'deliverable' && ref.evidence && { evidence: true }) }));
}

export function searchNotes(s: SandglassSnapshot, opts: { query?: string; projectId?: string; limit?: number }) {
  const q = opts.query?.toLowerCase();
  const pid = opts.projectId ? findProject(s, opts.projectId).id : undefined;
  const titles = new Map(s.projects.map((p) => [p.id, p.title]));
  return s.notes
    .filter((n) => (!pid || n.projectId === pid) && (!q || n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, opts.limit ?? 20)
    .map((n) => {
      const body = n.content.replace(/\s+/g, ' ').trim();
      const at = q ? Math.max(0, body.toLowerCase().indexOf(q) - 40) : 0;
      return {
        id: n.id,
        title: n.title || _t('无标题'),
        project: titles.get(n.projectId ?? '') ?? null,
        template: n.template,
        updatedOn: isoDateOfTs(n.updatedAt),
        snippet: (at > 0 ? '…' : '') + body.slice(at, at + 160) + (body.length > at + 160 ? '…' : ''),
      };
    });
}

export function getNote(s: SandglassSnapshot, noteId: string) {
  const n = s.notes.find((x) => x.id === noteId);
  if (!n) throw new AgentInputError(_t('找不到笔记：{0}（先用 search_notes 查 id）', [noteId]));
  return {
    id: n.id,
    title: n.title || _t('无标题'),
    project: s.projects.find((p) => p.id === n.projectId)?.title ?? null,
    projectId: n.projectId,
    template: n.template,
    refs: noteRefs(s, n),
    createdOn: isoDateOfTs(n.createdAt),
    updatedOn: isoDateOfTs(n.updatedAt),
    content: n.content,
  };
}

export function getReport(s: SandglassSnapshot, a: Record<string, unknown>, now = new Date()) {
  const today = todayIso(now);
  if (a.kind === 'week') {
    const start = weekStartOf(date(a.week_start, 'week_start') ?? today);
    const r = computeWeeklyReport(s, start, today);
    return { kind: 'week', weekStart: r.weekStart, markdown: weeklyReportMarkdown(r, { mood: s.settings.weeklyReportMood }) };
  }
  if (a.kind === 'project') {
    const p = findProject(s, str(a.project_id, 'project_id', { required: true, max: 200 })!);
    const phaseRef = str(a.phase_id, 'phase_id', { max: 200 });
    const ms = phaseRef ? findPhase(p, phaseRef) : null;
    if (a.include_links !== undefined && typeof a.include_links !== 'boolean') throw new AgentInputError(_t('include_links 必须是布尔值'));
    return { kind: 'project', project: p.title, phase: ms ? phaseName(ms.title) : null, markdown: buildProjectPhaseReportMarkdown(p, s.tasks, s.focusSessions, ms?.id ?? null, s.notes, a.include_links === true) };
  }
  throw new AgentInputError(_t('kind 只能是 week（周报）或 project（项目 / 阶段汇报）'));
}

/** 读操作的统一入口（应用内和 MCP 桥共用） */
export function runAgentRead(s: SandglassSnapshot, method: string, a: Record<string, unknown>, now = new Date(), extras: AgentReadExtras = {}): unknown {
  switch (method) {
    case 'list_projects':
      return listProjects(s, { includeArchived: a.include_archived === true }, now);
    case 'get_project':
      return getProject(s, str(a.project_id, 'project_id', { required: true, max: 200 })!, now, pageOptions(a));
    case 'get_task':
      return getTask(s, str(a.task_id, 'task_id', { required: true, max: 200 })!, now);
    case 'get_today':
      return getToday(s, now, extras, pageOptions(a));
    case 'list_deliverables':
      return listDeliverables(s, { withinDays: int(a.within_days, 'within_days', 0, 3650) }, now);
    case 'focus_stats':
      return focusStats(s, { days: int(a.days, 'days', 1, 90) }, now);
    case 'search_notes':
      return searchNotes(s, { query: str(a.query, 'query', { max: 200 }), projectId: str(a.project_id, 'project_id', { max: 200 }), limit: int(a.limit, 'limit', 1, 100) });
    case 'get_note':
      return getNote(s, str(a.note_id, 'note_id', { required: true, max: 200 })!);
    case 'get_report':
      return getReport(s, a, now);
    default:
      throw new AgentInputError(_t('未知的读操作：{0}', [method]));
  }
}
