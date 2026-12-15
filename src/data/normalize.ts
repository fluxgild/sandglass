// 快照的纯函数规范化：应用加载数据和 MCP 桥（Node，读数据库）共用，不依赖 Tauri
import { normalizeActivity } from '../domain/activity';
import type { AppSettings, FocusSession, Milestone, NoteItem, NoteRef, Project, SandglassSnapshot, Task } from '../domain/types';
import { isDeliverableLookaheadDays } from '../domain/types';
import { formatIsoDate, parseIsoDate, shiftIso, todayIso } from '../utils/date';
import { DEFAULT_SETTINGS } from './seed';
import { isLocale } from '../i18n/types';
import { MOTIF_LIST } from '../domain/motifs';
import { normalizeProjectColor } from '../domain/projectColors';
import { DEFAULT_PROJECT_TAGS, PROJECT_CATALOG_VERSION, normalizeTags, normalizeTemplates } from '../domain/projectTemplates';
import { sortPhases } from '../domain/phase';
import { normalizeNav } from '../domain/nav';
import { currentWaitFields } from '../domain/waiting';
import { archiveNoteTodos } from '../domain/noteLinks';
import { migrateDeliverables, type StoredDeliverable } from '../domain/deliverables';

import { t as _t } from '../i18n';
function followUpDate(value: unknown): string | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && formatIsoDate(parseIsoDate(value)) === value ? value : null;
}

function normalizeMilestone(m: Partial<Milestone>): Milestone {
  const endDate = m.date || todayIso();
  return {
    id: m.id || `ms-${Math.random().toString(36).slice(2, 8)}`,
    title: m.title || _t('未命名阶段'),
    startDate: m.startDate || shiftIso(endDate, -7),
    date: endDate,
    done: Boolean(m.done),
    goal: m.goal ?? '',
    summary: m.summary ?? '',
  };
}

type RawProject = Partial<Omit<Project, 'deliverables'>> & { deliverables?: StoredDeliverable[] };
function normalizeProject(p: RawProject): Project {
  const milestones = Array.isArray(p.milestones) ? sortPhases(p.milestones.map(normalizeMilestone)) : [];
  const earliestStart = milestones[0]?.startDate ?? shiftIso(todayIso(), -7);
  return {
    id: p.id || `proj-${Math.random().toString(36).slice(2, 8)}`,
    title: p.title || _t('未命名项目'),
    description: p.description ?? '',
    stakeholder: p.stakeholder ?? '',
    tag: typeof p.tag === 'string' ? p.tag.trim().replace(/^#+/, '') : '',
    color: normalizeProjectColor(p.color),
    status: p.status || 'active',
    startDate: p.startDate || earliestStart,
    deadline: p.deadline ?? null,
    resumeNote: p.resumeNote ?? '',
    resumeTaskId: typeof p.resumeTaskId === 'string' ? p.resumeTaskId : null,
    resumeNoteId: typeof p.resumeNoteId === 'string' ? p.resumeNoteId : null,
    resumeDeliverableId: typeof p.resumeDeliverableId === 'string' ? p.resumeDeliverableId : null,
    blockedReason: p.blockedReason ?? '',
    blockedFollowUpDate: p.status === 'blocked' ? followUpDate(p.blockedFollowUpDate) : null,
    completedAt: p.completedAt ?? (p.status === 'done' ? (p.updatedAt ?? null) : null),
    pinned: p.status === 'done' ? false : Boolean(p.pinned),
    ...migrateDeliverables({
      links: Array.isArray(p.links) ? p.links : [],
      localPaths: Array.isArray(p.localPaths) ? p.localPaths : [],
    }, Array.isArray(p.deliverables) ? p.deliverables : []),
    milestones,
    createdAt: p.createdAt ?? Date.now(),
    updatedAt: p.updatedAt ?? Date.now(),
  };
}

function normalizeTask(t: Partial<Task>): Task {
  const done = Boolean(t.done);
  const lane: unknown = t.personalTodoLane;
  const waitingFor = typeof t.waitingFor === 'string' ? t.waitingFor.trim() || null : null;
  return {
    id: t.id || `task-${Math.random().toString(36).slice(2, 8)}`,
    title: t.title || _t('未命名任务'),
    notes: t.notes ?? '',
    projectId: t.projectId ?? null,
    milestoneId: t.milestoneId ?? null,
    deliverableId: t.deliverableId ?? null,
    // 旧版本还有「以后」一栏，界面上看不到，读取时并回「今天」
    ...(!t.projectId && (lane === 'today' || lane === 'later')
      ? { personalTodoLane: 'today' as const }
      : {}),
    boardStatus: t.boardStatus ?? (done ? 'done' : t.isFocus ? 'doing' : 'todo'),
    done,
    isFocus: Boolean(t.isFocus),
    waitingOn: waitingFor ? (t.waitingOn ?? null) : null,
    waitingFor,
    followUpDate: waitingFor ? followUpDate(t.followUpDate) : null,
    priority: t.priority ?? 'medium',
    dueDate: t.dueDate ?? null,
    scheduledDate: t.scheduledDate ?? null,
    scheduledStart: t.scheduledStart ?? null,
    scheduledEnd: t.scheduledEnd ?? null,
    estimatedMinutes: t.estimatedMinutes ?? 30,
    actualMinutes: t.actualMinutes ?? 0,
    deferCount: t.deferCount ?? 0,
    subtasks: Array.isArray(t.subtasks) ? t.subtasks : [],
    recurrence: t.recurrence ?? 'none',
    ...(t.spawnedNext ? { spawnedNext: true } : {}),
    isQuickWin: Boolean(t.isQuickWin),
    completedAt: t.completedAt ?? null,
    createdAt: t.createdAt ?? Date.now(),
    updatedAt: t.updatedAt ?? Date.now(),
  };
}

function normalizeSession(s: Partial<FocusSession>): FocusSession {
  return {
    id: s.id || `fs-${Math.random().toString(36).slice(2, 8)}`,
    taskId: s.taskId ?? null,
    projectId: s.projectId ?? null,
    taskTitle: s.taskTitle ?? _t('自由专注'),
    // v2 早期存在的 'sprint' 模式已移除，统一并入番茄
    mode: s.mode === 'stopwatch' ? 'stopwatch' : 'pomodoro',
    durationMinutes: s.durationMinutes ?? 0,
    distractions: s.distractions ?? 0,
    distractionReasons: Array.isArray(s.distractionReasons) ? s.distractionReasons : [],
    startedAt: s.startedAt ?? Date.now(),
    endedAt: s.endedAt ?? Date.now(),
    ...(s.source === 'manual' ? { source: 'manual' as const } : {}),
  };
}

export type RawSnapshot = Partial<Omit<SandglassSnapshot, 'settings' | 'projects'>> & {
  settings?: Partial<AppSettings>;
  projects?: RawProject[];
};

const NOTE_REF_KINDS: ReadonlySet<string> = new Set(['milestone', 'task', 'deliverable']);
function normalizeNote(n: Partial<NoteItem>): NoteItem {
  const refs = Array.isArray(n.refs)
    ? n.refs.filter((r): r is NoteRef => !!r && typeof r.id === 'string' && NOTE_REF_KINDS.has(r.kind))
    : [];
  return { ...(n as NoteItem), refs };
}

/** 完成的临时待办（没归入项目）保留 14 天，之后读取时清掉，不再无限累积 */
export const PERSONAL_TODO_KEEP_DAYS = 14;
function staleTodoIds(tasks: Task[], now = Date.now()) {
  const cutoff = now - PERSONAL_TODO_KEEP_DAYS * 86_400_000;
  return new Set(tasks.filter(t => t.personalTodoLane && !t.projectId && t.done && (t.completedAt ?? 0) < cutoff).map(t => t.id));
}

export function normalizeSnapshot(snapshot: RawSnapshot): SandglassSnapshot {
  const rawSettings: Partial<AppSettings> = snapshot.settings ?? {};
  const motif: string | undefined = rawSettings.motif;
  const migrateCatalog = (rawSettings.projectCatalogVersion ?? 0) < PROJECT_CATALOG_VERSION;
  const preferredSound =
    rawSettings.preferredSound ??
    (rawSettings.soundMode && rawSettings.soundMode !== 'off' ? rawSettings.soundMode : DEFAULT_SETTINGS.preferredSound);
  // 显式列出字段：旧版本遗留的 habits 等字段不会被继续带进快照
  const projects = Array.isArray(snapshot.projects) ? snapshot.projects.map(normalizeProject) : [];
  const tasks = Array.isArray(snapshot.tasks) ? snapshot.tasks.map(normalizeTask) : [];
  const expired = staleTodoIds(tasks);
  const notes = Array.isArray(snapshot.notes) ? snapshot.notes.map(normalizeNote) : [];
  // 以前补记计划外产出时按默认 20 / 15 分钟记的专注不是实测，标成补记（R4）
  const quickWinCreatedAt = new Map(tasks.filter((t) => t.isQuickWin).map((t) => [t.id, t.createdAt]));
  return {
    activity: normalizeActivity(snapshot.activity),
    projects,
    tasks: tasks.filter(t => !expired.has(t.id)).map(t => t.waitingOn ? { ...t, ...currentWaitFields(t.waitingOn, tasks, projects) } : t),
    focusSessions: Array.isArray(snapshot.focusSessions)
      ? snapshot.focusSessions.map((raw) => {
          const s = normalizeSession(raw);
          const createdAt = s.taskId ? quickWinCreatedAt.get(s.taskId) : undefined;
          return !s.source && createdAt !== undefined && Math.abs(s.endedAt - createdAt) < 60_000
            ? { ...s, source: 'manual' as const }
            : s;
        })
      : [],
    // 旧版默认心情是 4；其他分值是用户通过 Agent 明确填写的
    dailyReviews: Array.isArray(snapshot.dailyReviews)
      ? snapshot.dailyReviews.map((r) => (Array.isArray(r.emotions) ? r : { ...r, mood: r.mood === 4 ? null : r.mood ?? null, emotions: [] }))
      : [],
    dayGrades: Array.isArray(snapshot.dayGrades) ? snapshot.dayGrades : [],
    notes: expired.size ? notes.map(n => archiveNoteTodos(n, expired)) : notes,
    dueItems: Array.isArray(snapshot.dueItems)
      ? snapshot.dueItems.map((item) => ({
          ...(item.amount === 0 ? { ...item, amount: null } : item),
          // 确保 payments 始终是数组（旧备份可能缺字段），并清除零元记录
          payments: Array.isArray(item.payments)
            ? item.payments.filter((p: { amount?: number }) => p.amount !== 0)
            : [],
        }))
      : [],
    settings: {
      ...DEFAULT_SETTINGS,
      ...rawSettings,
      // 3.0 试用版的墨稿由松林替代。未知主题回到默认，避免旧快照导致启动失败。
      motif: motif === 'ink' ? 'forest' :
        MOTIF_LIST.find(m => m.key === motif)?.key ?? DEFAULT_SETTINGS.motif,
      deliverableLookaheadDays: isDeliverableLookaheadDays(rawSettings.deliverableLookaheadDays)
        ? rawSettings.deliverableLookaheadDays
        : DEFAULT_SETTINGS.deliverableLookaheadDays,
      preferredSound,
      // 已存在的快照没有该字段 = 旧版本老用户，不能再弹首启引导（其中「从空白开始」会清数据）
      onboarded: rawSettings.onboarded ?? true,
      statusBar: {
        ...DEFAULT_SETTINGS.statusBar,
        ...(rawSettings.statusBar ?? {}),
      },
      // 项目上已经在用、但列表里没有的分类补进来，设置页才管得到它们
      projectCatalogVersion: Math.max(rawSettings.projectCatalogVersion ?? 0, PROJECT_CATALOG_VERSION),
      projectTags: normalizeTags(rawSettings.projectTags, [
        ...projects.map((p) => p.tag), ...(migrateCatalog ? DEFAULT_PROJECT_TAGS : []),
      ]),
      projectTemplates: normalizeTemplates(rawSettings.projectTemplates, migrateCatalog),
      nav: normalizeNav(rawSettings.nav),
      locale: isLocale(rawSettings.locale) ? rawSettings.locale : DEFAULT_SETTINGS.locale,
    },
  };
}
