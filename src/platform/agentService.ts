/**
 * 本地 Agent 接口（MCP）的应用内一端。
 *
 * Rust 在 127.0.0.1 上开一个带令牌的小接口，收到请求后发 `agent-request` 事件给主窗口；
 * 这里按方法名读快照或调用 store，再把结果用 `agent_respond` 交回 Rust。
 * 写操作只能走这里：应用把整份数据放在内存里，外部直接改数据库会被下一次保存覆盖。
 * 需要用户确认的操作（删除任务、项目标完成）只弹出确认框、立即返回，不等用户点——Rust 那头 15 秒就超时。
 */
import { invoke } from '@tauri-apps/api/core';
import { AgentInputError, deliverableResult, runAgentRead } from '../domain/agentApi';
import { AGENT_READ_METHODS, AGENT_WRITE_METHODS } from '../domain/agentTools';
import {
  parseAddDeliverable,
  parseAddPhase,
  parseAddSubtasks,
  parseAddTask,
  parseCompleteTask,
  parseCreateProject,
  parseDeleteTask,
  parseFocus,
  parseLogUnplanned,
  parseUpdateDeliverable,
  parseUpdatePhase,
  parseUpdateProject,
  parseUpdateTask,
  parseWriteNote,
  parseWriteReview,
} from '../domain/agentWrite';
import { waitersOf } from '../domain/waiting';
import { phaseName } from '../domain/phase';
import type { SandglassSnapshot } from '../domain/types';
import { useSandglassStore } from '../store/useSandglassStore';
import { isTauriRuntime } from '../data/repository';
import { activity, agentLabel } from '../domain/activity';
import { desktopBridge } from './desktop';
import { timerIsActive } from './timerService';

import { t as _t } from '../i18n';
function snapshot(): SandglassSnapshot {
  const s = useSandglassStore.getState();
  return {
    projects: s.projects,
    tasks: s.tasks,
    focusSessions: s.focusSessions,
    dailyReviews: s.dailyReviews,
    dayGrades: s.dayGrades,
    notes: s.notes,
    // 到期事项的金额不给本地 Agent
    dueItems: [],
    settings: s.settings,
  };
}

const store = () => useSandglassStore.getState();

function savedDeliverable(projectId: string, id: string) {
  const state = store();
  const project = state.projects.find(p => p.id === projectId);
  const item = project?.deliverables.find(d => d.id === id);
  if (!project || !item) throw new AgentInputError(_t('交付物已移除'));
  return deliverableResult(state, project, item);
}
const say = (msg: string) => store().showToast(_t('本地 Agent {0}', [msg]));
let agentWrites: Promise<void> = Promise.resolve();
type AgentRequestContext = { generation: number; expiresAt: number; client?: string };

/** 需要用户点确认的操作：把主窗口带到前面，弹出确认，不等结果 */
function askUser(run: () => Promise<boolean>) {
  if (store().confirmDialog) throw new AgentInputError(_t('流沙已有操作待确认，请先处理该弹窗'));
  void desktopBridge.showMainWindow().catch(() => {});
  void run().then((changed) => changed ? store().flushPersist() : undefined)
    .catch((err) => say(_t('未能完成确认操作：{0}', [err])));
}

function phaseResult(projectId: string, milestoneId: string) {
  const p = store().projects.find((x) => x.id === projectId)!;
  const m = p.milestones.find((x) => x.id === milestoneId)!;
  return { id: m.id, title: phaseName(m.title), start: m.startDate, end: m.date, done: m.done, projectDeadline: p.deadline };
}

export async function handleAgentRequest(method: string, args: Record<string, unknown>, context?: AgentRequestContext): Promise<unknown> {
  if (AGENT_READ_METHODS.includes(method)) {
    await agentWrites;
    assertAgentAccess(context);
    return runAgentRead(snapshot(), method, args, new Date(), { timer: store().timer });
  }
  if (!AGENT_WRITE_METHODS.includes(method)) throw new AgentInputError(_t('未知的操作：{0}', [method]));
  const request = agentWrites.then(async () => {
    assertAgentAccess(context);
    const result = await runAgentWrite(snapshot(), method, args, agentLabel(context?.client));
    if (!(result && 'pending' in result && result.pending)) {
      try {
        await store().flushPersist(true);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new AgentInputError(_t('{0}。修改还在流沙当前窗口，请先读取确认再重试。', [message]));
      }
    }
    return result;
  });
  agentWrites = request.then(() => {}, () => {});
  return request;
}

function assertAgentAccess(context?: AgentRequestContext) {
  if (context && Date.now() >= context.expiresAt) throw new AgentInputError(_t('请求排队超时，请重试'));
  if (isTauriRuntime()) {
    const access = store().agentAccess;
    if (!access?.enabled || (context && access.info?.generation !== context.generation)) {
      throw new AgentInputError(_t('本地 Agent 的连接已失效，请重试'));
    }
  }
}

async function runAgentWrite(snap: SandglassSnapshot, method: string, args: Record<string, unknown>, agent: string) {
  const write = store().agentActions(agent);
  switch (method) {
    /* ---------- 任务 ---------- */
    case 'add_task': {
      const task = await write.addTask(parseAddTask(snap, args));
      say(_t('新建了任务「{0}」', [task.title]));
      return { id: task.id, title: task.title, projectId: task.projectId, phaseId: task.milestoneId };
    }
    case 'update_task': {
      const { task, patch } = parseUpdateTask(snap, args);
      await write.updateTask(task.id, patch);
      say(_t('调整了任务「{0}」', [task.title]));
      const t = store().tasks.find((x) => x.id === task.id)!;
      return { id: t.id, title: t.title, dueDate: t.dueDate, scheduledDate: t.scheduledDate, priority: t.priority, board: t.boardStatus, phaseId: t.milestoneId, deferCount: t.deferCount, waitingFor: t.waitingFor, followUpDate: t.followUpDate };
    }
    case 'complete_task': {
      const t = parseCompleteTask(snap, args);
      if (t.done) return { id: t.id, title: t.title, alreadyDone: true };
      await write.toggleTaskDone(t.id);
      return { id: t.id, title: t.title, done: true };
    }
    case 'delete_task': {
      const t = parseDeleteTask(snap, args);
      askUser(() => write.deleteTask(t.id));
      return { id: t.id, title: t.title, pending: true, message: _t('已在流沙里弹出确认框，用户点「删除」后才会删除。') };
    }
    case 'add_subtasks': {
      const { task, steps, skipped } = parseAddSubtasks(snap, args);
      if (steps.length) await write.addSubtask(task.id, steps);
      if (steps.length) say(_t('给「{0}」加了 {1} 个子步骤', [task.title, steps.length]));
      return { id: task.id, title: task.title, added: steps, skippedDuplicates: skipped };
    }
    case 'log_unplanned': {
      const { title, projectId, minutes } = parseLogUnplanned(snap, args);
      await write.logQuickWin(title, projectId, minutes);
      return { title, projectId, minutes };
    }
    case 'write_review': {
      const { date, patch } = parseWriteReview(args);
      await store().upsertDailyReview(date, patch, agent);
      say(_t('更新了 {0} 的复盘', [date]));
      return { date, ...patch };
    }

    /* ---------- 项目 ---------- */
    case 'create_project': {
      const input = parseCreateProject(snap, args);
      const p = await write.addProject(input);
      say(_t('新建了项目「{0}」', [p.title]));
      return {
        id: p.id, title: p.title, tag: p.tag,
        phases: p.milestones.map((m) => ({ id: m.id, title: phaseName(m.title), start: m.startDate, end: m.date })),
        deliverables: p.deliverables.map((d) => ({ id: d.id, title: d.title, phaseId: d.milestoneId, targetDate: d.targetDate })),
      };
    }
    case 'update_project': {
      const { project, patch, status, reason, pinned } = parseUpdateProject(snap, args);
      if (pinned !== undefined) patch.pinned = pinned;
      let pending: string | undefined;
      if (status === 'done') {
        askUser(() => write.setProjectStatus(project.id, 'done', undefined, patch));
        pending = _t('已在流沙里弹出确认框，用户确认后才会归档并保存本次项目改动。');
      } else if (status) {
        await write.setProjectStatus(project.id, status, reason, patch);
      } else if (Object.keys(patch).length) {
        await write.updateProject(project.id, patch);
      }
      if (!pending) say(_t('更新了项目「{0}」', [project.title]));
      const p = store().projects.find((x) => x.id === project.id)!;
      return { id: p.id, title: p.title, status: p.status, blockedReason: p.blockedReason || undefined, blockedFollowUpDate: p.blockedFollowUpDate, pinned: p.pinned, deadline: p.deadline, resumeNote: p.resumeNote || undefined, pending };
    }

    /* ---------- 阶段 ---------- */
    case 'add_phase': {
      const { project, title, start, end, goal, summary } = parseAddPhase(snap, args);
      const before = new Set(project.milestones.map((m) => m.id));
      await write.addMilestone(project.id, title, end, start, summary, goal);
      const added = store().projects.find((x) => x.id === project.id)!.milestones.find((m) => !before.has(m.id))!;
      say(_t('给「{0}」加了阶段「{1}」', [project.title, title]));
      return phaseResult(project.id, added.id);
    }
    case 'update_phase': {
      const { project, phase, milestones, deadline, wrapUp } = parseUpdatePhase(snap, args);
      const moved = await write.savePhasePlan(project.id, milestones, deadline, wrapUp);
      say(_t('调整了阶段「{0}」', [phaseName(phase.title)]));
      const after = store().projects.find((x) => x.id === project.id)!;
      return {
        ...phaseResult(project.id, phase.id),
        movedTasks: wrapUp ? moved : undefined,
        phases: after.milestones.map((m) => ({ id: m.id, title: phaseName(m.title), start: m.startDate, end: m.date, done: m.done })),
      };
    }

    /* ---------- 交付物 ---------- */
    case 'add_deliverable':
    case 'update_deliverable': {
      const parsed = method === 'add_deliverable' ? parseAddDeliverable(snap, args) : parseUpdateDeliverable(snap, args);
      const projectId = parsed.project.id;
      const change = 'deliverable' in parsed
        ? write.prepareDeliverableSave(projectId, parsed.deliverable.id, parsed.patch)
        : write.prepareDeliverableSave(projectId, null, parsed.input);
      if (change.needsConfirmation) {
        askUser(async () => { await change.save(); return true; });
        return { id: change.id, projectId, pending: true, message: _t('请在流沙确认共享资料的位置变更，不必重复提交。') };
      }
      const saved = await change.save();
      const released = 'deliverable' in parsed && parsed.deliverable.status !== 'delivered' && saved.status === 'delivered'
        && waitersOf('deliverable', saved.id, snap.tasks, projectId).length > 0;
      if (!released) say(_t('{0}了交付物「{1}」', [method === 'add_deliverable' ? '添加' : '更新', saved.title]));
      return savedDeliverable(projectId, saved.id);
    }

    /* ---------- 笔记 ---------- */
    case 'write_note': {
      const w = parseWriteNote(snap, args);
      if (w.kind === 'append') {
        const previous = w.note.content;
        const separator = !previous || /\r?\n\r?\n$/.test(previous) ? '' : previous.endsWith('\n') ? '\n' : '\n\n';
        await store().updateNote(w.note.id, {
          ...(w.content ? { content: previous + separator + w.content } : {}),
          ...(w.title ? { title: w.title } : {}),
        }, agent);
        say(_t('往笔记「{0}」里写了内容', [w.title ?? w.note.title]));
        return { id: w.note.id, title: w.title ?? w.note.title, appended: !!w.content };
      }
      const note = await store().addNote(w.template, { projectId: w.projectId, refs: w.refs, title: w.title, content: w.content }, agent);
      say(_t('新建了笔记「{0}」', [w.title]));
      return { id: note.id, title: w.title, projectId: w.projectId };
    }

    /* ---------- 专注 ---------- */
    case 'focus': {
      const f = parseFocus(snap, args);
      const timer = store().timer;
      if (f.action === 'start') {
        await store().startFocus(f.taskId, f.minutes ? 'pomodoro' : undefined, f.minutes);
      } else if (f.action === 'pause' || f.action === 'resume') {
        await store().setFocusRunning(f.action === 'resume');
      } else {
        if (!timerIsActive(timer)) throw new AgentInputError(_t('现在没有在计时'));
        await store().finishFocusSession(f.markDone, write.toggleTaskDone);
      }
      const t = store().timer;
      const label = (v: typeof t) => v.running ? _t('计时中') : timerIsActive(v) ? _t('已暂停') : _t('已结束');
      if (timer.revision !== t.revision) {
        const task = snap.tasks.find(x => x.id === (f.action === 'start' ? t.taskId : timer.taskId));
        const row = activity({ agent, object: 'focus', objectId: task?.id ?? 'focus', title: task?.title ?? _t('自由专注'),
          projectId: task?.projectId ?? null, phaseId: task?.milestoneId ?? null, action: 'edit',
          changes: [{ field: '专注', before: label(timer), after: label(t) }] });
        useSandglassStore.setState(s => ({ pendingActivity: [row, ...s.pendingActivity] }));
        await store().persist();
      }
      return { action: f.action, state: t.running ? 'running' : timerIsActive(t) ? 'paused' : 'idle', taskId: t.taskId };
    }
  }
  return null;
}

/** 主窗口启动后挂上监听；返回取消函数 */
export async function attachAgentBridge(): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen<AgentRequestContext & { id: number; body: string }>('agent-request', async (event) => {
    const { id, body, generation, expiresAt } = event.payload;
    let reply: { ok: boolean; data?: unknown; error?: string };
    try {
      const req = JSON.parse(body) as { method?: unknown; args?: unknown; client?: unknown };
      if (typeof req.method !== 'string') throw new AgentInputError(_t('缺少 method'));
      const args = req.args && typeof req.args === 'object' ? (req.args as Record<string, unknown>) : {};
      reply = { ok: true, data: await handleAgentRequest(req.method, args, { generation, expiresAt, client: agentLabel(req.client) }) };
    } catch (err) {
      reply = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    await invoke('agent_respond', { id, body: JSON.stringify(reply) }).catch(() => {});
  });
  return () => unlisten();
}

export type AgentSetupAction = 'connect' | 'disconnect';

export interface AgentClientInfo {
  id: 'claude-code' | 'codex' | 'opencode' | 'gemini' | 'claude-desktop' | 'cursor' | 'antigravity' | 'workbuddy' | 'pi';
  name: string;
  installed: boolean;
  commandPath: string | null;
  setupBlocker: string | null;
  setupAction?: AgentSetupAction | null;
  setupNote?: string | null;
  setupResult?: { ok: boolean; message: string; backupName?: string | null } | null;
  configPath: string;
  registered: boolean;
  stale: boolean;
  localOnly: string[];
  registrations: {
    name: string;
    configPath: string;
    project: string | null;
    section: string;
    enablementConfigPath?: string | null;
    enabled: boolean;
    stale: boolean;
    otherWorkspace?: boolean;
  }[];
}
export interface AgentEnv {
  node: { path: string | null; version: string | null; ok: boolean };
  bridgePath: string;
  dataDir: string;
  clients: AgentClientInfo[];
}
export interface AgentSelfTest {
  ok: boolean;
  toolCount: number;
  todoCount: number | null;
  millis: number;
  error: string | null;
}

/** 检测本机：Node、装了哪些助手、有没有接入流沙（只读它们的配置） */
export async function checkAgentEnv(): Promise<AgentEnv | null> {
  if (!isTauriRuntime()) return null;
  return invoke<AgentEnv>('agent_env_check');
}

export function setupAgentClients(clients: AgentClientInfo['id'][], action: AgentSetupAction): Promise<AgentEnv> {
  return invoke<AgentEnv>('agent_setup', { clients, action });
}

/** 真的启动一次 MCP 桥，走一遍 initialize → tools/list → get_today */
export async function selfTestAgent(): Promise<AgentSelfTest | null> {
  if (!isTauriRuntime()) return null;
  return invoke<AgentSelfTest>('agent_selftest');
}
