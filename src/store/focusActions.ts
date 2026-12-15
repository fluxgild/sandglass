import { focusRoundProjectId } from '../domain/focusRound';
import { canStartTaskFocus, pickFocusTask } from '../domain/projectStatus';
import { promptOnRoundStart } from './projectHandoff';
import type { CompletedFocus, Project, Task, TimerSnapshot } from '../domain/types';
import { timerIsActive, timerService } from '../platform/timerService';
import type { FocusActions, GetStore, SetStore } from './types';
import type { Persistence } from './persistence';

/** 进行中沿用绑定的任务。空闲时各窗口按共享计时器中的选择和最新任务状态决定下一轮。 */
import { t as _t } from '../i18n';
export function focusTarget(tasks: Task[], projects: Project[], timer: TimerSnapshot) {
  if (timerIsActive(timer)) return tasks.find(t => t.id === timer.taskId) ?? null;
  if (timer.finishedFree) return null;
  const preferred = tasks.find(t => t.id === timer.taskId);
  const project = projects.find(p => p.id === preferred?.projectId);
  return pickFocusTask(tasks, projects, preferred && canStartTaskFocus(preferred, project) &&
    (timer.targetSelected || project?.status !== 'blocked') ? preferred.id : null, timer.targetSelected);
}

export function createFocusActions(set: SetStore, get: GetStore, recordFocus: Persistence['recordFocus']): FocusActions {
  // 新一轮开始（无论从哪个窗口）时，换了项目就问上一轮的项目「上次停在」。启动时读到的进行中一轮不算新开始。
  function applyTimer(timer: TimerSnapshot, watchStart = true) {
    const s = get();
    if (timer.revision < s.timer.revision) return;
    const changed = timer.taskId !== s.timer.taskId;
    const started = timer.startedAt !== null && timer.startedAt !== s.timer.startedAt;
    const prompt = watchStart && started && timerIsActive(timer) ? promptOnRoundStart(s, focusRoundProjectId(timer, s.tasks)) : undefined;
    const configured = timer.mode !== s.timer.mode || timer.targetSeconds !== s.timer.targetSeconds;
    set({
      ...(prompt !== undefined && { resumePrompt: prompt }),
      timer, focusFeedback: changed || started || configured || timer.targetSelected ? null : s.focusFeedback,
    });
  }

  function showFeedback(round: CompletedFocus) {
    const { timer, focusFeedback } = get();
    if (timerIsActive(timer) || timer.targetSelected || timer.taskId !== round.taskId) return;
    if (!focusFeedback || round.endedAt >= focusFeedback.endedAt) set({ focusFeedback: round });
  }

  return {
    initTimer: async () => {
      const svc = timerService();
      const apply = (t: TimerSnapshot) => {
        applyTimer(t);
        get().syncTrayAndBadge();
      };
      const offChange = await svc.onChange(apply);
      let offComplete: (() => void) | undefined;
      const unsubscribe = () => { offChange(); offComplete?.(); };
      try {
        offComplete = await svc.onComplete(async round => {
          // 到点与状态通知可能先后到达。计时镜像读取失败也要领取本轮记录。
          applyTimer(await svc.get().catch(() => get().timer), false);
          showFeedback(round);
          const done = await svc.takeCompletion(); // 两个窗口只有一个会领到
          if (done) await recordFocus(done, _t('本轮专注完成'));
        });
        applyTimer(await svc.get(), false);
        get().syncTrayAndBadge();
        return unsubscribe;
      } catch (err) {
        unsubscribe();
        throw err;
      }
    },

    startFocus: async (taskId, mode, customMinutes) => {
      const { settings, timer, tasks, projects } = get();
      const task = tasks.find(t => t.id === taskId);
      if (taskId !== null && (!task || !canStartTaskFocus(task, projects.find(p => p.id === task.projectId)))) {
        get().showToast(_t('这项任务已无法开始新的专注'));
        return;
      }
      const taskAtStart = task && { projectId: task.projectId, title: task.title };
      const minutes = customMinutes ?? settings.pomodoroMinutes;
      // 上一轮先要记进待确认文件；记不进去时计时不变，提示后可以再试
      const res = await timerService().start(taskId, mode ?? timer.mode, minutes * 60, taskAtStart).catch((err: unknown) => {
        get().showToast(_t('开始专注失败：{0}', [err instanceof Error ? err.message : String(err)]));
        return null;
      });
      if (!res) return;
      applyTimer(res.state);
      get().syncTrayAndBadge();
      if (res.previous) await recordFocus(res.previous, _t('已保存上一轮'));
    },

    toggleFocusRunning: async () => {
      const timer = await timerService().get();
      if (!timerIsActive(timer)) {
        const { tasks, projects } = get();
        await get().startFocus(focusTarget(tasks, projects, timer)?.id ?? null, timer.mode);
        return;
      }
      // 读取状态之后本轮可能已在另一个窗口结束。暂停 / 继续只能作用于正在计时的一轮。
      try {
        await get().setFocusRunning(!timer.running);
      } catch (err) {
        applyTimer(await timerService().get().catch(() => get().timer));
        get().showToast(err instanceof Error ? err.message : String(err));
      }
    },

    setFocusRunning: async (running) => {
      const next = await timerService().setRunning(running);
      applyTimer(next);
      get().syncTrayAndBadge();
    },

    setPomodoroMinutes: async (minutes) => {
      const clamped = Math.max(5, Math.min(120, Math.round(minutes)));
      set((s) => ({ settings: { ...s.settings, pomodoroMinutes: clamped } }));
      void get().persist();
      // 空闲时立刻同步到计时器，让首页显示的倒计时跟着变
      const { timer } = get();
      if (!timerIsActive(timer) && timer.mode === 'pomodoro') {
        applyTimer(await timerService().configure(undefined, 'pomodoro', clamped * 60));
      }
    },

    setTimerMode: async (mode) => {
      const { timer, settings } = get();
      if (timer.mode === mode) return;
      if (timerIsActive(timer)) {
        get().showToast(_t('本轮专注进行中，结束后再切换模式'));
        return;
      }
      set({ timer: await timerService().configure(undefined, mode, settings.pomodoroMinutes * 60), focusFeedback: null });
    },

    setFocusTarget: async (taskId) => {
      const { timer, settings } = get();
      if (timer.taskId === taskId && (timerIsActive(timer) || timer.targetSelected)) return;
      if (timerIsActive(timer)) {
        await get().startFocus(taskId, timer.mode);
        return;
      }
      applyTimer(await timerService().configure(taskId, timer.mode, settings.pomodoroMinutes * 60));
      get().syncTrayAndBadge();
    },

    logDistraction: async (reason) => {
      set({ timer: await timerService().logDistraction(reason) });
      get().showToast(_t('已记录分心：{0}', [reason]));
    },

    finishFocusSession: async (markTaskDone = false, toggle) => {
      let done: CompletedFocus | null;
      try {
        done = await timerService().finish();
      } catch (err) {
        get().showToast(_t('结束这一轮失败：{0}，计时还在继续，可以再试一次', [err instanceof Error ? err.message : String(err)]));
        return;
      }
      applyTimer(await timerService().get());
      if (done) {
        showFeedback(done);
        await recordFocus(done, _t('已记录本轮专注'));
        if (markTaskDone && done.taskId) {
          if (!toggle) await get().completeFocusedTask(done.taskId);
          else if (get().tasks.some(t => t.id === done.taskId && !t.done)) await toggle(done.taskId);
        }
      }
      get().syncTrayAndBadge();
    },

    completeFocusedTask: async (taskId) => {
      if (get().tasks.some(t => t.id === taskId && !t.done)) await get().toggleTaskDone(taskId);
    },

    resetFocusTimer: async () => {
      set({ timer: await timerService().reset(), focusFeedback: null });
      get().syncTrayAndBadge();
    },
  };
}
