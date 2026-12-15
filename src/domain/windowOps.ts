/**
 * 菜单栏的写操作（F9 主窗口唯一写入）。
 *
 * 只有主窗口写快照。菜单栏把操作追加进数据库的操作队列（`sandglass_outbox`），
 * 主窗口套用后在保存快照的同一事务里删除；主窗口不在时，菜单栏读取时连同队列一起套用。
 * 同一条操作可能被套用多次（保存失败后重试、两个窗口各套一次），所以套两次和套一次结果必须相同：
 * 记目标状态而不是「切换」，新建的东西带固定 id、已存在就跳过。
 */
import type { AppSettings, CompletedFocus, FocusSession, Project, SoundMode, Task } from './types';
import { currentWaitFields } from './waiting';
import { applyTaskPatch, buildTask } from './taskPatch';

import { t as _t } from '../i18n';
export type WindowOpBody =
  | { kind: 'task.done'; taskId: string; done: boolean; nextTaskId?: string }
  | { kind: 'todo.add'; taskId: string; title: string; waitingOn?: Task['waitingOn']; waitingFor?: string | null }
  | { kind: 'todo.assign'; taskId: string; projectId: string; milestoneId: string | null; today: string }
  | { kind: 'win.log'; taskId: string; sessionId: string; title: string; projectId: string | null; minutes: number | null; today: string }
  | { kind: 'sound'; mode: SoundMode }
  | { kind: 'focus.record'; sessionId: string; focus: CompletedFocus };

export type WindowOp = WindowOpBody & { id: string; at: number };

export interface WindowOpData {
  projects: Project[];
  tasks: Task[];
  focusSessions: FocusSession[];
  settings: AppSettings;
}

type Changed = Pick<WindowOpData, 'tasks' | 'focusSessions' | 'settings'> & { newlyDone: boolean; released: Task[] };

/** 套用一条操作；没有变化的部分原样返回（引用不变），对象已不存在或已是目标状态时整条跳过 */
export function applyWindowOp(data: WindowOpData, op: WindowOp): Changed {
  const { tasks, focusSessions, settings } = data;
  const same: Changed = { tasks, focusSessions, settings, newlyDone: false, released: [] };
  switch (op.kind) {
    case 'task.done': {
      const task = tasks.find((t) => t.id === op.taskId);
      if (!task || task.done === op.done) return same;
      const r = applyTaskPatch(tasks, op.taskId, { done: op.done }, op.at, op.nextTaskId ?? `task-${op.id}`);
      return { ...same, ...r };
    }
    case 'todo.add': {
      if (tasks.some((t) => t.id === op.taskId)) return same;
      return { ...same, tasks: [buildTask({ title: op.title, waitingOn: op.waitingOn, waitingFor: op.waitingFor, ...currentWaitFields(op.waitingOn, tasks, data.projects), personalTodoLane: 'today' }, op.taskId, op.at), ...tasks] };
    }
    case 'todo.assign': {
      const task = tasks.find((t) => t.id === op.taskId);
      const project = data.projects.find((p) => p.id === op.projectId && p.status !== 'done');
      if (!task?.personalTodoLane || task.projectId || !project) return same;
      if (op.milestoneId && !project.milestones.some((m) => m.id === op.milestoneId)) return same;
      const patch: Partial<Task> = {
        projectId: project.id,
        milestoneId: op.milestoneId,
        personalTodoLane: null,
        // 归入后仍排在今天，不会从「今天要做」里突然消失
        scheduledDate: !task.done ? op.today : task.scheduledDate,
      };
      return { ...same, tasks: applyTaskPatch(tasks, task.id, patch, op.at).tasks };
    }
    case 'win.log': {
      if (tasks.some((t) => t.id === op.taskId)) return same;
      const project = op.projectId ? data.projects.find((p) => p.id === op.projectId) : null;
      const task: Task = {
        ...buildTask(
          {
            title: op.title,
            projectId: op.projectId,
            milestoneId: project?.milestones.find((m) => !m.done)?.id ?? null,
            boardStatus: 'done',
            dueDate: op.today,
            estimatedMinutes: op.minutes ?? 0,
          },
          op.taskId,
          op.at,
        ),
        actualMinutes: op.minutes ?? 0,
        isQuickWin: true,
      };
      // 没填时长只记成果；填了才记一条补记的专注（R4）
      if (!op.minutes) return { ...same, tasks: [task, ...tasks] };
      const session: FocusSession = {
        id: op.sessionId,
        taskId: task.id,
        projectId: op.projectId,
        taskTitle: task.title,
        mode: 'stopwatch',
        durationMinutes: op.minutes,
        distractions: 0,
        distractionReasons: [],
        startedAt: op.at - op.minutes * 60_000,
        endedAt: op.at,
        source: 'manual',
      };
      return { ...same, tasks: [task, ...tasks], focusSessions: [session, ...focusSessions] };
    }
    case 'sound': {
      if (settings.soundMode === op.mode) return same;
      return {
        ...same,
        settings: { ...settings, soundMode: op.mode, preferredSound: op.mode === 'off' ? settings.preferredSound : op.mode },
      };
    }
    case 'focus.record': {
      if (focusSessions.some((f) => f.id === op.sessionId)) return same;
      const { focus } = op;
      const minutes = Math.round(focus.elapsedSeconds / 60);
      const task = tasks.find(t => t.id === focus.taskId);
      const origin = focus.taskId ? focus.taskAtStart ?? task : undefined;
      const session: FocusSession = {
        id: op.sessionId,
        taskId: origin ? focus.taskId : null,
        projectId: origin?.projectId ?? null,
        taskTitle: task?.title ?? origin?.title ?? _t('自由专注'),
        mode: focus.mode,
        durationMinutes: minutes,
        distractions: focus.distractions,
        distractionReasons: focus.distractionReasons,
        startedAt: focus.startedAt,
        endedAt: focus.endedAt,
      };
      return {
        ...same,
        focusSessions: [session, ...focusSessions],
        tasks: task
          ? tasks.map((t) => (t.id === task.id ? { ...t, actualMinutes: t.actualMinutes + minutes, updatedAt: op.at } : t))
          : tasks,
      };
    }
  }
}

/** 依次套用一串操作（菜单栏读取时把队列套到快照上；主窗口补写时套到内存上） */
export function replayWindowOps<T extends WindowOpData>(
  data: T, ops: WindowOp[], onRelease?: (batch: { projectId: string; ids: string[] }) => void,
): T {
  return ops.reduce((acc, op) => {
    const { tasks, focusSessions, settings, released } = applyWindowOp(acc, op);
    if (onRelease && op.kind === 'task.done' && released.length) {
      const projectId = tasks.find(t => t.id === op.taskId)?.projectId;
      if (projectId) onRelease({ projectId, ids: released.map(t => t.id) });
    }
    return { ...acc, tasks, focusSessions, settings };
  }, data);
}
