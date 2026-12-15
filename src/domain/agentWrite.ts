/**
 * 本地 Agent 写操作的参数校验：只校验、换算成 store 能直接用的参数，不碰数据。
 * 真正落库由运行中的应用调用 store 完成（platform/agentService.ts）——外部直接写数据库会被内存快照覆盖。
 */
import type { DeliverableStatus, NoteRef, NoteTemplate, Project, ProjectStatus, SandglassSnapshot, Task, TaskBoardStatus } from './types';
import { waitCandidates } from './waiting';
import { isArchived, MAX_PINNED } from './projectStatus';
import { sortPhases } from './phase';
import { deadlineAfterSlip, planPhaseSlip } from './reschedule';
import { captureResumeLinks, EMPTY_RESUME_LINKS } from './resume';
import { AgentInputError, date, findPhase, findProject, findTask, int, str } from './agentApi';
import { todayIso } from '../utils/date';
import { EMOTIONS } from './dailyReview';
import { externalUrl, LINK_HINT, type DeliverableInput } from './deliverables';

import { t as _t } from '../i18n';
type Args = Record<string, unknown>;

/** 参数里给了这个字段（包括空串 / null，表示清空） */
const given = (a: Args, k: string) => k in a && a[k] !== undefined;
const cleared = (v: unknown) => v === null || v === '';
function bool(v: unknown, name: string): boolean | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== 'boolean') throw new AgentInputError(_t('{0} 要是 true 或 false', [name]));
  return v;
}
function oneOf<T extends string>(v: unknown, name: string, allowed: readonly T[]): T | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (!allowed.includes(String(v) as T)) throw new AgentInputError(_t('{0} 只能是 {1}', [name, allowed.join(' / ')]));
  return String(v) as T;
}

/** 写操作用：项目必须存在且没有归档 */
function writableProject(s: SandglassSnapshot, v: unknown, name = 'project_id'): Project {
  const p = findProject(s, str(v, name, { required: true, max: 200 })!);
  if (isArchived(p)) throw new AgentInputError(_t('项目「{0}」已完成归档，不能再往里写；需要的话先用 update_project 把 status 改回 active', [p.title]));
  return p;
}
function optionalProject(s: SandglassSnapshot, v: unknown): Project | null {
  return str(v, 'project_id', { max: 200 }) ? writableProject(s, v) : null;
}
/** 写操作用：任务必须存在，且不在已归档的项目里 */
function editableTask(s: SandglassSnapshot, a: Args): Task {
  const t = findTask(s, str(a.task_id, 'task_id', { required: true, max: 200 })!);
  const p = t.projectId ? s.projects.find((x) => x.id === t.projectId) : null;
  if (p && isArchived(p)) throw new AgentInputError(_t('任务所在的项目「{0}」已归档，不能再改', [p.title]));
  return t;
}

/* ---------------- 任务 ---------------- */

export function parseAddTask(s: SandglassSnapshot, a: Args) {
  const p = optionalProject(s, a.project_id);
  const phaseRef = str(a.phase_id, 'phase_id', { max: 200 });
  if (!p && phaseRef) throw new AgentInputError(_t('指定 phase_id 时也要给 project_id'));
  const milestoneId = p ? (phaseRef ? findPhase(p, phaseRef).id : p.milestones.find((m) => !m.done)?.id ?? null) : null;
  return {
    title: str(a.title, 'title', { required: true, max: 200 })!,
    notes: str(a.notes, 'notes', { max: 4000 }),
    projectId: p?.id ?? null,
    milestoneId,
    dueDate: date(a.due_date, 'due_date') ?? null,
    scheduledDate: date(a.scheduled_date, 'scheduled_date') ?? null,
    priority: oneOf(a.priority, 'priority', ['low', 'medium', 'high'] as const),
    estimatedMinutes: int(a.estimated_minutes, 'estimated_minutes', 0, 1440),
  };
}

export function parseCompleteTask(s: SandglassSnapshot, a: Args) {
  return editableTask(s, a);
}

export function parseDeleteTask(s: SandglassSnapshot, a: Args) {
  return editableTask(s, a);
}

/** 改任务：只改给出的字段；截止日往后挪记一次顺延（与「整理逾期」同一规则）；空串 = 清空 */
export function parseUpdateTask(s: SandglassSnapshot, a: Args) {
  const t = editableTask(s, a);
  if (t.done) throw new AgentInputError(_t('任务「{0}」已经完成了', [t.title]));
  const patch: Partial<Task> = {};
  if (given(a, 'title')) patch.title = str(a.title, 'title', { required: true, max: 200 })!;
  if (given(a, 'notes')) patch.notes = cleared(a.notes) ? '' : str(a.notes, 'notes', { max: 4000 })!;
  if (given(a, 'waiting_for')) patch.waitingFor = str(a.waiting_for, 'waiting_for', { max: 300 }) || null;
  if (given(a, 'waiting_for') && t.waitingOn) patch.waitingOn = null;
  if (given(a, 'waiting_on')) {
    if (a.waiting_on === null) { patch.waitingOn = null; patch.waitingFor = null; patch.followUpDate = null; }
    else {
      const on = a.waiting_on;
      if (!on || typeof on !== 'object' || !('kind' in on) || !('id' in on))
        throw new AgentInputError(_t('waiting_on 需要 kind 和 id'));
      const matches = waitCandidates(s.tasks, s.projects, t.projectId, '', t.id).filter(c =>
        c.kind === on.kind && c.id === on.id && (!('project_id' in on) || c.projectId === on.project_id));
      if (matches.length > 1) throw new AgentInputError(_t('多个项目有同 ID 的等待对象，请在 waiting_on 中指定 project_id'));
      const [match] = matches;
      if (!match) throw new AgentInputError(_t('请选择可等待的任务或交付物'));
      patch.waitingOn = { kind: match.kind, id: match.id, projectId: match.projectId };
      patch.waitingFor = match.title;
    }
  }
  if (given(a, 'follow_up_date')) {
    patch.followUpDate = date(a.follow_up_date, 'follow_up_date') ?? null;
    if (patch.followUpDate && !(patch.waitingFor !== undefined ? patch.waitingFor : t.waitingFor))
      throw new AgentInputError(_t('填写 waiting_for 后才能设置 follow_up_date'));
  }
  if (given(a, 'due_date')) patch.dueDate = cleared(a.due_date) ? null : date(a.due_date, 'due_date');
  if (given(a, 'scheduled_date')) {
    patch.scheduledDate = cleared(a.scheduled_date) ? null : date(a.scheduled_date, 'scheduled_date')!;
    if (!patch.scheduledDate) {
      patch.scheduledStart = null;
      patch.scheduledEnd = null;
    }
  }
  if (given(a, 'priority')) patch.priority = oneOf(a.priority, 'priority', ['low', 'medium', 'high'] as const);
  if (given(a, 'estimated_minutes')) patch.estimatedMinutes = int(a.estimated_minutes, 'estimated_minutes', 0, 1440) ?? 0;
  if (given(a, 'board_status'))
    patch.boardStatus = oneOf<TaskBoardStatus>(a.board_status, 'board_status', ['todo', 'doing', 'review'] as const);
  if (given(a, 'phase_id')) {
    const p = t.projectId ? s.projects.find((x) => x.id === t.projectId) : undefined;
    if (cleared(a.phase_id)) patch.milestoneId = null;
    else if (!p) throw new AgentInputError(_t('这个任务不属于任何项目，不能指定阶段'));
    else patch.milestoneId = findPhase(p, str(a.phase_id, 'phase_id', { max: 200 })!).id;
  }
  for (const k of Object.keys(patch) as (keyof Task)[]) if (patch[k] === undefined) delete patch[k];
  if (Object.keys(patch).length === 0)
    throw new AgentInputError(_t('至少改一项：title / notes / due_date / scheduled_date / priority / estimated_minutes / board_status / phase_id / waiting_on / waiting_for / follow_up_date'));
  return { task: t, patch };
}

/** 给任务追加子步骤：1–8 条，跳过和已有子步骤重名的 */
export function parseAddSubtasks(s: SandglassSnapshot, a: Args) {
  const t = editableTask(s, a);
  if (t.done) throw new AgentInputError(_t('任务「{0}」已经完成了，不用再拆', [t.title]));
  if (!Array.isArray(a.steps) || a.steps.length === 0 || a.steps.length > 8)
    throw new AgentInputError(_t('steps 要是 1–8 条子步骤组成的数组'));
  const existing = new Set(t.subtasks.map((st) => st.title));
  const steps = a.steps
    .map((v, i) => str(v, `steps[${i}]`, { required: true, max: 120 })!)
    .filter((title, i, arr) => !existing.has(title) && arr.indexOf(title) === i);
  return { task: t, steps, skipped: a.steps.length - steps.length };
}

export function parseLogUnplanned(s: SandglassSnapshot, a: Args) {
  return {
    title: str(a.title, 'title', { required: true, max: 200 })!,
    projectId: optionalProject(s, a.project_id)?.id ?? null,
    // 省略或为 0 时只记成果，不记专注（R4）
    minutes: int(a.minutes, 'minutes', 0, 600) || null,
  };
}

export function parseWriteReview(a: Args, now = new Date()) {
  const patch: { winNote?: string; blockerNote?: string; nextStepNote?: string; mood?: number; emotions?: string[] } = {};
  const win = str(a.win, 'win', { max: 2000 });
  const blocker = str(a.blocker, 'blocker', { max: 2000 });
  const next = str(a.next_step, 'next_step', { max: 2000 });
  if (win !== undefined) patch.winNote = win;
  if (blocker !== undefined) patch.blockerNote = blocker;
  if (next !== undefined) patch.nextStepNote = next;
  const mood = int(a.mood, 'mood', 1, 5);
  if (mood !== undefined) patch.mood = mood;
  if (a.emotions !== undefined) {
    if (!Array.isArray(a.emotions) || a.emotions.some((e) => !(EMOTIONS as readonly unknown[]).includes(e))) {
      throw new AgentInputError(_t('emotions 只能从这些里选：{0}', [EMOTIONS.map((e) => _t(e)).join('、')]));
    }
    patch.emotions = EMOTIONS.filter((e) => (a.emotions as unknown[]).includes(e));
  }
  if (Object.keys(patch).length === 0) throw new AgentInputError(_t('至少写一项：win / blocker / next_step / mood / emotions'));
  return { date: date(a.date, 'date') ?? todayIso(now), patch };
}

/* ---------------- 项目 ---------------- */

export function parseCreateProject(s: SandglassSnapshot, a: Args, now = new Date()) {
  const title = str(a.title, 'title', { required: true, max: 120 })!;
  const tplRef = str(a.template, 'template', { max: 120 });
  const templates = s.settings.projectTemplates;
  const byId = templates.find((t) => t.id === tplRef);
  const byName = templates.filter((t) => t.name === tplRef);
  if (!byId && byName.length > 1)
    throw new AgentInputError(_t('有多个模板叫「{0}」，请指定模板 id：{1}', [tplRef, byName.map((t) => t.id).join('、')]));
  const template = byId ?? byName[0];
  if (tplRef && !template)
    throw new AgentInputError(_t('没有这个阶段模板：{0}。可用的有：{1}', [tplRef, templates.map((t) => t.name).join('、') || '（无）']));
  const startDate = date(a.start_date, 'start_date') ?? todayIso(now);
  const deadline = date(a.deadline, 'deadline') ?? null;
  if (deadline && deadline < startDate) throw new AgentInputError(_t('deadline 不能早于 start_date'));
  return {
    title,
    description: str(a.description, 'description', { max: 2000 }),
    stakeholder: str(a.stakeholder, 'stakeholder', { max: 120 }),
    tag: a.tag == null ? undefined : str(a.tag, 'tag', { max: 40 }) ?? '',
    startDate,
    deadline,
    status: oneOf<ProjectStatus>(a.status, 'status', ['planned', 'active'] as const) ?? 'active',
    templateId: template?.id ?? null,
  };
}

/** 改项目：字段、状态（阻塞要原因；标完成要用户在应用里确认）、重点项目 */
export function parseUpdateProject(s: SandglassSnapshot, a: Args) {
  const p = findProject(s, str(a.project_id, 'project_id', { required: true, max: 200 })!);
  const requestedStatus = oneOf<ProjectStatus>(a.status, 'status', ['planned', 'active', 'blocked', 'done'] as const);
  const hasReason = given(a, 'blocked_reason');
  const status = requestedStatus ?? (hasReason && p.status === 'blocked' ? 'blocked' : undefined);
  const patch: Partial<Project> = {};
  if (given(a, 'title')) patch.title = str(a.title, 'title', { required: true, max: 120 })!;
  if (given(a, 'description')) patch.description = cleared(a.description) ? '' : str(a.description, 'description', { max: 2000 })!;
  if (given(a, 'stakeholder')) patch.stakeholder = cleared(a.stakeholder) ? '' : str(a.stakeholder, 'stakeholder', { max: 120 })!;
  if (given(a, 'resume_note')) {
    patch.resumeNote = str(a.resume_note, 'resume_note', { max: 500 }) ?? '';
    Object.assign(patch, patch.resumeNote ? captureResumeLinks(p, s, null) : EMPTY_RESUME_LINKS);
  }
  if (given(a, 'deadline')) {
    patch.deadline = cleared(a.deadline) ? null : date(a.deadline, 'deadline')!;
    if (patch.deadline && patch.deadline < p.startDate) throw new AgentInputError(_t('deadline 不能早于项目开始日 {0}', [p.startDate]));
  }
  if (given(a, 'blocked_follow_up_date')) {
    if ((status ?? p.status) !== 'blocked') throw new AgentInputError(_t('blocked_follow_up_date 仅适用于阻塞项目'));
    patch.blockedFollowUpDate = date(a.blocked_follow_up_date, 'blocked_follow_up_date') ?? null;
  }
  const pinned = bool(a.pinned, 'pinned');
  if (isArchived(p) && (Object.keys(patch).length || pinned) && (!status || status === 'done'))
    throw new AgentInputError(_t('项目「{0}」已归档；要改它先把 status 改回 active', [p.title]));
  if (pinned && status === 'done') throw new AgentInputError(_t('已完成的项目不能设为重点项目'));
  if (pinned && !p.pinned && s.projects.filter((x) => x.pinned).length >= MAX_PINNED)
    throw new AgentInputError(_t('重点项目最多 {0} 个，先取消一个再设', [MAX_PINNED]));
  if (hasReason && status !== 'blocked') throw new AgentInputError(_t('blocked_reason 仅适用于阻塞项目'));
  const reason = hasReason ? str(a.blocked_reason, 'blocked_reason', { max: 300 }) : p.status === 'blocked' ? p.blockedReason : undefined;
  if (status === 'blocked' && !reason)
    throw new AgentInputError(_t('切到阻塞（blocked）要写一句原因：blocked_reason'));
  if (!Object.keys(patch).length && status === undefined && pinned === undefined)
    throw new AgentInputError(_t('至少改一项：title / description / stakeholder / deadline / resume_note / status / pinned'));
  return { project: p, patch, status: status === p.status && !reason ? undefined : status, reason: reason ?? p.blockedReason, pinned: pinned === p.pinned ? undefined : pinned };
}

/* ---------------- 阶段 ---------------- */

export function parseAddPhase(s: SandglassSnapshot, a: Args) {
  const p = writableProject(s, a.project_id);
  const start = date(a.start_date, 'start_date');
  const end = date(a.end_date, 'end_date');
  if (!start || !end) throw new AgentInputError(_t('新阶段要给 start_date 和 end_date'));
  if (end < start) throw new AgentInputError(_t('end_date 不能早于 start_date'));
  return {
    project: p, title: str(a.title, 'title', { required: true, max: 120 })!, start, end,
    goal: str(a.goal, 'goal', { max: 4000 }) ?? '', summary: str(a.summary, 'summary', { max: 4000 }) ?? '',
  };
}

/**
 * 改阶段：名称 / 开始日 / 阶段目标 / 阶段结论；改截止日（默认后面没完成的阶段一起顺延，超出项目截止日时一并顺延）；
 * done=true 收尾（没做完的任务默认移到下一个没完成的阶段，move_open_tasks_to="stay" 留在原地）；done=false 重新打开。
 */
export function parseUpdatePhase(s: SandglassSnapshot, a: Args) {
  const p = writableProject(s, a.project_id);
  const ms = findPhase(p, str(a.phase_id, 'phase_id', { required: true, max: 200 })!);
  const patch: { title?: string; startDate?: string; goal?: string; summary?: string } = {};
  if (given(a, 'title')) patch.title = str(a.title, 'title', { required: true, max: 120 })!;
  if (given(a, 'goal')) patch.goal = cleared(a.goal) ? '' : str(a.goal, 'goal', { max: 4000 })!;
  if (given(a, 'summary')) patch.summary = cleared(a.summary) ? '' : str(a.summary, 'summary', { max: 4000 })!;
  if (given(a, 'start_date')) {
    const start = date(a.start_date, 'start_date');
    if (!start) throw new AgentInputError(_t('start_date 不能为空'));
    patch.startDate = start;
  }
  const end = date(a.end_date, 'end_date');
  if ((patch.startDate ?? ms.startDate) > (end ?? ms.date)) throw new AgentInputError(_t('开始日不能晚于截止日'));
  const done = bool(a.done, 'done');
  if (!Object.keys(patch).length && !end && done === undefined)
    throw new AgentInputError(_t('至少改一项：title / start_date / end_date / goal / summary / done'));
  const later = !!end && end > ms.date;
  const shiftLater = bool(a.shift_later, 'shift_later') ?? later;
  const extendDeadline = bool(a.extend_deadline, 'extend_deadline') ?? later;
  // 保留原有顺序到级联计算完成，收尾再用最终排好的顺序找下一段。
  const draft = { ...p, milestones: p.milestones.map((m) => m.id === ms.id ? { ...m, ...patch, done: done === false ? false : m.done } : m) };
  const slip = end && end !== ms.date ? planPhaseSlip(draft, ms.id, end, shiftLater) : null;
  const milestones = slip?.milestones ?? sortPhases(draft.milestones);
  const deadline = deadlineAfterSlip(p.deadline, slip?.lastEnd ?? null, extendDeadline);
  let wrapUp: { milestoneId: string; moveTo: string | null } | undefined;
  if (done === true && !ms.done) {
    const ref = str(a.move_open_tasks_to, 'move_open_tasks_to', { max: 200 });
    let moveTo: string | null = null;
    if (ref && ref !== 'stay') {
      const target = findPhase(p, ref);
      if (target.id === ms.id) throw new AgentInputError(_t('move_open_tasks_to 不能是这个阶段自己'));
      if (target.done) throw new AgentInputError(_t('move_open_tasks_to 不能是已完成的阶段'));
      moveTo = target.id;
    } else if (!ref) {
      const idx = milestones.findIndex((m) => m.id === ms.id);
      moveTo = milestones.slice(idx + 1).find((m) => !m.done)?.id ?? null;
    }
    wrapUp = { milestoneId: ms.id, moveTo };
  }
  return { project: p, phase: ms, milestones, deadline, wrapUp };
}

/* ---------------- 交付物 ---------------- */

const DELIVERABLE_STATUSES = ['not_started', 'in_progress', 'review', 'delivered', 'rework'] as const;

function items(value: unknown, name: string): unknown[] {
  if (!Array.isArray(value)) throw new AgentInputError(name + _t(' 必须是数组'));
  return value;
}
function object(value: unknown, name: string): Args {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AgentInputError(name + _t(' 的每一项都要是对象'));
  return value as Args;
}
function acceptanceFields(a: Args): DeliverableInput {
  const fields: DeliverableInput = {};
  if (given(a, 'materials')) fields.materials = items(a.materials, 'materials').map(item => {
    const m = object(item, 'materials');
    const id = str(m.id, 'id', { max: 200 });
    const evidence = bool(m.evidence, 'evidence');
    if (id && !given(m, 'kind') && !given(m, 'name') && !given(m, 'value')) return { id, evidence };
    const kind = oneOf(m.kind, 'kind', ['link', 'file', 'folder', 'path'] as const);
    if (!kind) throw new AgentInputError(_t('材料需要 kind'));
    const value = str(m.value, 'value', { required: true, max: 8192 })!;
    if (kind === 'link' && !externalUrl(value)) throw new AgentInputError(LINK_HINT);
    return { id, name: str(m.name, 'name', { required: true, max: 500 })!, kind, value, evidence };
  });
  if (given(a, 'criteria')) fields.criteria = items(a.criteria, 'criteria').map(item => {
    const c = object(item, 'criteria');
    return { id: str(c.id, 'id', { max: 200 }), title: str(c.title, 'title', { required: true, max: 500 })!,
      checked: bool(c.checked, 'checked') };
  });
  if (given(a, 'evidence_note_ids')) fields.evidenceNoteIds = items(a.evidence_note_ids, 'evidence_note_ids')
    .map(id => str(id, 'note_id', { required: true, max: 200 })!);
  if (given(a, 'confirm_incomplete')) fields.confirmIncomplete = bool(a.confirm_incomplete, 'confirm_incomplete');
  return fields;
}

export function parseAddDeliverable(s: SandglassSnapshot, a: Args) {
  const p = writableProject(s, a.project_id);
  const phaseRef = str(a.phase_id, 'phase_id', { max: 200 });
  return {
    project: p,
    input: {
      ...acceptanceFields(a),
      title: str(a.title, 'title', { required: true, max: 200 })!,
      milestoneId: phaseRef ? findPhase(p, phaseRef).id : p.milestones.find((m) => !m.done)?.id ?? null,
      status: oneOf<DeliverableStatus>(a.status, 'status', DELIVERABLE_STATUSES),
      targetDate: date(a.target_date, 'target_date') ?? null,
      outcomeNote: str(a.outcome_note, 'outcome_note', { max: 2000 }),
    },
  };
}

export function parseUpdateDeliverable(s: SandglassSnapshot, a: Args) {
  const p = writableProject(s, a.project_id);
  const id = str(a.deliverable_id, 'deliverable_id', { required: true, max: 200 })!;
  let d = p.deliverables.find(x => x.id === id);
  if (!d) {
    const matches = p.deliverables.filter(x => x.title === id);
    if (matches.length > 1) {
      const choices = matches.map(x => (p.milestones.find(m => m.id === x.milestoneId)?.title ?? _t('未分阶段')) + ' · ' + x.id);
      throw new AgentInputError(_t('交付物「{0}」重名，请使用 deliverable_id 指定其中一项：{1}', [id, choices.join('、')]));
    }
    d = matches[0];
  }
  if (!d) throw new AgentInputError(_t('项目「{0}」里没有交付物：{1}（用 get_project 查 id）', [p.title, id]));
  const patch: DeliverableInput = acceptanceFields(a);
  if (given(a, 'title')) patch.title = str(a.title, 'title', { required: true, max: 200 })!;
  if (given(a, 'status')) patch.status = oneOf<DeliverableStatus>(a.status, 'status', DELIVERABLE_STATUSES);
  if (given(a, 'target_date')) patch.targetDate = cleared(a.target_date) ? null : date(a.target_date, 'target_date')!;
  if (given(a, 'outcome_note')) patch.outcomeNote = cleared(a.outcome_note) ? '' : str(a.outcome_note, 'outcome_note', { max: 2000 })!;
  if (given(a, 'phase_id')) patch.milestoneId = cleared(a.phase_id) ? null : findPhase(p, str(a.phase_id, 'phase_id', { max: 200 })!).id;
  for (const k of Object.keys(patch) as (keyof typeof patch)[]) if (patch[k] === undefined) delete patch[k];
  if (!Object.keys(patch).some(k => k !== 'confirmIncomplete')) throw new AgentInputError(_t('至少改一项交付信息、材料、条件或证据'));
  return { project: p, deliverable: d, patch };
}

/* ---------------- 笔记 ---------------- */

/** 写笔记：给 note_id 就在末尾追加（也可改标题）；不给就新建 */
export function parseWriteNote(s: SandglassSnapshot, a: Args) {
  const noteId = str(a.note_id, 'note_id', { max: 200 });
  const rawContent = str(a.content, 'content', { max: 20000, trim: false });
  const content = rawContent?.trim() ? rawContent : undefined;
  const title = str(a.title, 'title', { max: 200 });
  if (noteId) {
    const n = s.notes.find((x) => x.id === noteId);
    if (!n) throw new AgentInputError(_t('找不到笔记：{0}（先用 search_notes 查 id）', [noteId]));
    const p = s.projects.find((x) => x.id === n.projectId);
    if (p && isArchived(p)) throw new AgentInputError(_t('笔记所在的项目「{0}」已归档，不能再改', [p.title]));
    if (!content && !title) throw new AgentInputError(_t('追加笔记要给 content（或者只改 title）'));
    return { kind: 'append' as const, note: n, content, title };
  }
  if (!content) throw new AgentInputError(_t('新建笔记要给 content'));
  const p = optionalProject(s, a.project_id);
  const refs: NoteRef[] = [];
  if (a.refs !== undefined) {
    if (!p) throw new AgentInputError(_t('要关联阶段 / 任务 / 交付物，先给 project_id'));
    if (!Array.isArray(a.refs) || a.refs.length > 10) throw new AgentInputError(_t('refs 要是最多 10 个 { kind, id } 组成的数组'));
    for (const r of a.refs as Args[]) {
      const kind = oneOf(r?.kind, 'refs.kind', ['milestone', 'task', 'deliverable'] as const);
      const id = str(r?.id, 'refs.id', { required: true, max: 200 })!;
      const ok =
        kind === 'milestone' ? p.milestones.some((m) => m.id === id)
        : kind === 'deliverable' ? p.deliverables.some((d) => d.id === id)
        : s.tasks.some((t) => t.id === id && t.projectId === p.id);
      if (!kind || !ok) throw new AgentInputError(_t('关联对象不在项目「{0}」里：{1} {2}', [p.title, String(r?.kind), id]));
      refs.push({ kind, id });
    }
  }
  return {
    kind: 'create' as const,
    title: title ?? content.trimStart().split('\n')[0].replace(/^#+\s*/, '').slice(0, 60),
    content,
    projectId: p?.id ?? null,
    template: oneOf<NoteTemplate>(a.template, 'template', ['quick', 'meeting', 'experiment', 'literature'] as const) ?? 'quick',
    refs,
  };
}

/* ---------------- 专注 ---------------- */

export function parseFocus(s: SandglassSnapshot, a: Args) {
  const action = oneOf(a.action, 'action', ['start', 'pause', 'resume', 'finish'] as const);
  if (!action) throw new AgentInputError(_t('缺少参数 action：start / pause / resume / finish'));
  if (action === 'start') {
    const t = str(a.task_id, 'task_id', { max: 200 }) ? editableTask(s, a) : null;
    if (t?.done) throw new AgentInputError(_t('任务「{0}」已经完成了', [t.title]));
    return { action, taskId: t?.id ?? null, minutes: int(a.minutes, 'minutes', 1, 240) };
  }
  if (action === 'finish') return { action, markDone: bool(a.mark_task_done, 'mark_task_done') ?? false };
  return { action };
}
