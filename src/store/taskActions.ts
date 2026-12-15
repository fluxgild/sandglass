import { blockedWaitTargets, currentWaitFields, orphanWaiters, patchWaiters, releasedMessage } from '../domain/waiting';
import { arrangeEndOfDay, deferCountAfter, rescheduleTaskList } from '../domain/reschedule';
import { applyTaskPatch, buildTask, uid } from '../domain/taskPatch';
import { noteLink, removeNoteRef, todoLine, todoTitle } from '../domain/noteLinks';
import type { WindowOpBody } from '../domain/windowOps';
import { timerIsActive, timerService } from '../platform/timerService';
import { shiftIso, todayIso } from '../utils/date';
import type { TaskActions, GetStore, SetStore } from './types';
import type { Persistence } from './persistence';

import { t as _t } from '../i18n';
export function createTaskActions(set: SetStore, get: GetStore, commitOp: Persistence['commitOp']): TaskActions {
  function requireOpenProject(id: string) {
    const project = get().projects.find(p => p.id === id);
    if (!project) throw new Error(_t('项目已删除，请重新选择'));
    if (project.status === 'done') throw new Error(_t('项目已归档，请重新启用或选择其他项目'));
  }
  return {
    convertNoteTodo: (note, offset) => {
      // 位置只对本次渲染的原文有效。同步写入两边，再统一保存，连点也只会建一次。
      const { notes, projects, tasks } = get();
      if (!notes.includes(note)) return null;
      const row = todoLine(note.content, offset);
      if (!row || row.checked || row.taskId) return null;
      const title = todoTitle(row.text);
      const project = projects.find((p) => p.id === note.projectId);
      if (!title || project?.status === 'done' || (note.projectId && !project)) return null;
      const phases = project?.milestones.filter((m) => note.refs.some((r) => r.kind === 'milestone' && r.id === m.id));
      const now = Date.now();
      const task = buildTask({
        title, notes: title === row.text ? '' : row.text,
        projectId: note.projectId, milestoneId: phases?.length === 1 ? phases[0].id : null,
        personalTodoLane: project ? undefined : 'today',
      }, uid('task'), now);
      const ref = { kind: 'task' as const, id: task.id };
      // 链接标签保留原始 Markdown，任务改名、删除或清理临时待办时仍能还原。
      const converted = '- [ ] ' + noteLink(ref, row.text, true);
      const content = note.content.slice(0, offset) + converted + note.content.slice(offset + row.line.length);
      set({
        tasks: project ? [...tasks, task] : [task, ...tasks],
        notes: notes.map((n) => n === note ? { ...n, content, refs: [...n.refs, ref], updatedAt: now } : n),
      });
      void get().persist();
      return { task, noteId: note.id, original: row.line, converted, offset };
    },

    undoNoteConversion: ({ task, noteId, original, converted, offset }) => {
      const { notes, tasks, timer, focusSessions, projects } = get();
      const note = notes.find((n) => n.id === noteId);
      const target = '#sg/task/' + task.id;
      // 只回退原来那一行。任务一旦被编辑、计时或被其他内容使用，就不能悄悄删除。
      if (!note || !tasks.includes(task) || note.projectId !== task.projectId ||
        todoLine(note.content, offset)?.line !== converted || timer.taskId === task.id ||
        focusSessions.some((f) => f.taskId === task.id) || projects.some((p) => p.resumeTaskId === task.id) ||
        tasks.some((t) => t.waitingOn?.kind === 'task' && t.waitingOn.id === task.id) ||
        notes.some((n) => n !== note && (n.content.includes(target) || n.refs.some((r) => r.kind === 'task' && r.id === task.id)))) return false;
      const content = note.content.slice(0, offset) + original + note.content.slice(offset + converted.length);
      if (content.includes(target)) return false;
      const refs = note.refs.filter((r) => r.kind !== 'task' || r.id !== task.id);
      set({ tasks: tasks.filter((t) => t !== task), notes: notes.map((n) =>
        n === note ? { ...n, content, refs, updatedAt: Date.now() } : n) });
      void get().persist();
      return true;
    },

    addTask: async (input) => {
      if (input.projectId) requireOpenProject(input.projectId);
      const fields = currentWaitFields(input.waitingOn, get().tasks, get().projects);
      const complete = input.boardStatus === 'done' && input.recurrence && input.recurrence !== 'none';
      const task = buildTask({ ...input, ...fields, boardStatus: complete ? 'todo' : input.boardStatus }, uid('task'), Date.now());
      // 和先新建再完成共用下一期生成规则，同一批保存，重试不会再次生成。
      const created = complete ? applyTaskPatch([task], task.id, { done: true }, task.createdAt).tasks : [task];
      set((s) => ({ tasks: [...s.tasks, ...created] }));
      await get().persist();
      return created.find(t => t.id === task.id)!;
    },

    applyPersonalTodoAction: async (action) => {
      if (action.kind === 'add') {
        const title = action.title.trim();
        if (!title) throw new Error(_t('请填写待办标题'));
        if (!(await commitOp({ kind: 'todo.add', taskId: uid('task'), title }))) throw new Error(_t('没记上，请重试'));
        return;
      }

      const { tasks, projects } = get();
      const task = tasks.find((item) => item.id === action.taskId);
      if (!task?.personalTodoLane || task.projectId) throw new Error(_t('这条记录已不在临时待办中'));

      let body: WindowOpBody;
      if (action.kind === 'assign') {
        const project = projects.find((item) => item.id === action.projectId && item.status !== 'done');
        if (!project) throw new Error(_t('请选择可用的项目'));
        if (action.milestoneId && !project.milestones.some((stage) => stage.id === action.milestoneId)) {
          throw new Error(_t('所选阶段已变更，请重新选择'));
        }
        body = { kind: 'todo.assign', taskId: task.id, projectId: project.id, milestoneId: action.milestoneId, today: todayIso() };
      } else {
        body = { kind: 'task.done', taskId: task.id, done: true, nextTaskId: uid('task') };
      }
      if (!(await commitOp(body))) throw new Error(_t('没记上，请重试'));
    },

    logQuickWin: async (title, projectId = null, minutes = null) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const committed = await commitOp({
        kind: 'win.log',
        taskId: uid('win'),
        sessionId: uid('fs'),
        title: trimmed,
        projectId,
        minutes: minutes && minutes > 0 ? minutes : null,
        today: todayIso(),
      });
      if (!committed) return;
      set((s) => ({ sandBurstTick: s.sandBurstTick + 1, celebrateTick: s.celebrateTick + 1 }));
      get().showToast(minutes && minutes > 0 ? _t('已记下计划外产出，补记 {0} 分钟专注', [minutes]) : _t('已记下计划外产出，计入今日完成'));
    },

    toggleTaskDone: async (id) => {
      const target = get().tasks.find((t) => t.id === id);
      if (!target) return;
      // 记目标状态而不是「切换」：菜单栏数据旧时，不会把已完成的任务改回未完成
      const committed = await commitOp({ kind: 'task.done', taskId: id, done: !target.done, nextTaskId: uid('task') });
      if (!committed?.newlyDone) return;
      set((s) => ({ sandBurstTick: s.sandBurstTick + 1, celebrateTick: s.celebrateTick + 1,
        lastRelease: committed.released.length && target.projectId
          ? { projectId: target.projectId, ids: committed.released.map(t => t.id) } : s.lastRelease }));
      get().showToast(releasedMessage(target.title, _t('已完成'), committed.released) ?? (target.personalTodoLane ? _t('临时待办已完成') : _t('已完成，已记录到项目与今日统计')));
    },

    moveTaskBoardStatus: async (id, boardStatus) => {
      const target = get().tasks.find((t) => t.id === id);
      if (!target || target.boardStatus === boardStatus) return;
      await get().updateTask(id, { boardStatus });
    },

    toggleTaskFocus: async (id) => {
      set((s) => ({
        tasks: s.tasks.map((t) =>
          t.id === id ? { ...t, isFocus: !t.isFocus, updatedAt: Date.now() } : t,
        ),
      }));
      await get().persist();
    },

    deferTask: async (id, days = 1) => {
      const target = get().tasks.find((t) => t.id === id);
      if (!target) return;
      const nextDue = shiftIso(todayIso(), days);
      await get().updateTask(id, { dueDate: nextDue });
      const nextCount = deferCountAfter(target, nextDue);
      get().showToast(
        nextCount > target.deferCount && nextCount >= 3
          ? _t('已顺延（累计 {0} 次，建议拆分子步骤）', [nextCount])
          : _t('截止日已改到 {0}', [nextDue.slice(5)]),
      );
    },

    updateTask: async (id, patch) => {
      if (patch.projectId && get().tasks.find(t => t.id === id)?.projectId !== patch.projectId)
        requireOpenProject(patch.projectId);
      if (patch.waitingOn?.kind === 'task' && blockedWaitTargets(get().tasks, id).has(patch.waitingOn.id)) {
        throw new Error(_t('这项任务也在等当前任务，不能循环等待'));
      }
      const { tasks, newlyDone, released } = applyTaskPatch(get().tasks, id, { ...patch, ...currentWaitFields(patch.waitingOn, get().tasks, get().projects) });
      const source = released.length ? tasks.find(t => t.id === id) : null;
      set((s) => ({ tasks, sandBurstTick: newlyDone ? s.sandBurstTick + 1 : s.sandBurstTick,
        lastRelease: source?.projectId ? { projectId: source.projectId, ids: released.map(t => t.id) } : s.lastRelease,
        celebrateTick: newlyDone ? s.celebrateTick + 1 : s.celebrateTick }));
      if (released.length) get().showToast(releasedMessage(tasks.find(t => t.id === id)!.title, _t('已完成'), released)!);
      await get().persist();
    },

    deleteTask: async (id) => {
      const target = get().tasks.find((t) => t.id === id);
      if (!target) return false;
      const ok = await get().requestConfirm({
        title: _t('删除任务「{0}」？', [target.title]),
        message: _t('子步骤会一并删除；已记录的专注时长保留在统计中。'),
        confirmLabel: _t('删除'),
        danger: true,
      });
      if (!ok) return false;
      const { timer } = get();
      if (timer.taskId === id) {
        // 先结算正在计时的这一轮（此时任务还在，记录能带上标题），再解除计时器引用
        if (timerIsActive(timer)) await get().finishFocusSession(false);
        const t = await timerService().configure(null, get().timer.mode, get().timer.targetSeconds).catch(() => null);
        if (t) set({ timer: t });
      }
      set((s) => {
        const deleted = s.tasks.find(t => t.id === id);
        return {
          tasks: patchWaiters(s.tasks.filter(t => t.id !== id), orphanWaiters('task', id, s.tasks, deleted?.projectId ?? undefined)),
          notes: s.notes.map((n) => removeNoteRef(n, { kind: 'task', id })),
        };
      });
      await get().persist();
      return true;
    },

    addSubtask: async (taskId, title) => {
      const steps = (Array.isArray(title) ? title : [title]).map(s => s.trim()).filter(Boolean);
      if (!steps.length) return;
      set((s) => ({
        tasks: s.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                subtasks: [...t.subtasks, ...steps.map(title => ({ id: uid('sub'), title, done: false }))],
                updatedAt: Date.now(),
              }
            : t,
        ),
      }));
      await get().persist();
    },

    toggleSubtask: async (taskId, subtaskId) => {
      set((s) => ({
        tasks: s.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                subtasks: t.subtasks.map((st) =>
                  st.id === subtaskId ? { ...st, done: !st.done } : st,
                ),
                updatedAt: Date.now(),
              }
            : t,
        ),
      }));
      await get().persist();
    },

    breakdownTaskQuick: async (taskId) => {
      const target = get().tasks.find((t) => t.id === taskId);
      if (!target) return;
      const starters = [
        { id: uid('sub'), title: _t('10 分钟启动：打开相关目录并列出要点'), done: false },
        { id: uid('sub'), title: _t('完成主体实现或最小可验证产出'), done: false },
        { id: uid('sub'), title: _t('核验结果并同步阶段状态'), done: false },
      ];
      set((s) => ({
        tasks: s.tasks.map((t) =>
          t.id === taskId
            ? { ...t, subtasks: [...t.subtasks, ...starters], isFocus: true, updatedAt: Date.now() }
            : t,
        ),
      }));
      await get().persist();
      get().showToast(_t('已拆分为 3 个子步骤'));
    },

    setTriageOpen: (open) => set({ triageOpen: open }),

    arrangeEndDay: async (ids, action) => {
      const selected = new Set(ids);
      set((s) => ({ tasks: arrangeEndOfDay(s.tasks, selected, todayIso(), action) }));
      await get().persist();
    },

    rescheduleTasks: async (ids, dueDate) => {
      if (ids.length === 0) return;
      set((s) => ({ tasks: rescheduleTaskList(s.tasks, ids, dueDate) }));
      await get().persist();
      const what = ids.length > 1 ? _t('{0} 项', [ids.length]) : '';
      get().showToast(dueDate ? _t('已把{0}截止日改到 {1}', [what, dueDate.slice(5)]) : _t('已去掉{0}截止日', [what]));
    },
  };
}
