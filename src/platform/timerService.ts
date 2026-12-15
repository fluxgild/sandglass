import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../data/repository';
import type { CompletedFocus, FocusMode, FocusTaskAtStart, TimerSnapshot } from '../domain/types';

/**
 * 计时器服务：桌面端由 Rust（src-tauri/src/timer.rs）持有唯一状态，
 * 浏览器预览模式下由本文件的内存实现模拟同样的语义。
 * 所有窗口只发命令、订阅变更，不在前端累加秒数。
 */

import { t as _t } from '../i18n';
export interface TrayContext {
  showTimer: boolean;
  timerLabel: string;
  rest: string;
  fallback: string;
}

export interface StartResult {
  state: TimerSnapshot;
  previous: CompletedFocus | null;
}

export const IDLE_TIMER: TimerSnapshot = {
  targetSelected: false,
  finishedFree: false,
  running: false,
  mode: 'pomodoro',
  taskId: null,
  targetSeconds: 25 * 60,
  accumulatedMs: 0,
  resumedAt: null,
  startedAt: null,
  distractions: 0,
  distractionReasons: [],
  revision: 0,
};

export function timerElapsedMs(t: TimerSnapshot, now = Date.now()): number {
  return t.accumulatedMs + (t.running && t.resumedAt !== null ? Math.max(0, now - t.resumedAt) : 0);
}

export function timerElapsedSeconds(t: TimerSnapshot, now = Date.now()): number {
  return Math.floor(timerElapsedMs(t, now) / 1000);
}

/** 已开始过的一轮（运行中或暂停中） */
export function timerIsActive(t: TimerSnapshot, now = Date.now()): boolean {
  return t.running || t.startedAt !== null || timerElapsedMs(t, now) > 0;
}

export function timerDisplaySeconds(t: TimerSnapshot, now = Date.now()): number {
  const elapsed = timerElapsedSeconds(t, now);
  return t.mode === 'stopwatch' ? elapsed : Math.max(0, t.targetSeconds - elapsed);
}

export function finishedDisplaySeconds(round: CompletedFocus, timer: TimerSnapshot): number {
  if (round.auto) return 0;
  return round.mode === 'stopwatch' ? round.elapsedSeconds : Math.max(0, timer.targetSeconds - round.elapsedSeconds);
}

interface TimerBackend {
  get(): Promise<TimerSnapshot>;
  start(taskId: string | null, mode: FocusMode, targetSeconds: number, taskAtStart?: FocusTaskAtStart): Promise<StartResult>;
  toggle(): Promise<TimerSnapshot>;
  setRunning(running: boolean): Promise<TimerSnapshot>;
  /** undefined 只改模式与时长，传 ID 手选下轮目标，null 解除目标。 */
  configure(taskId: string | null | undefined, mode: FocusMode, targetSeconds: number): Promise<TimerSnapshot>;
  finish(): Promise<CompletedFocus | null>;
  reset(): Promise<TimerSnapshot>;
  logDistraction(reason: string): Promise<TimerSnapshot>;
  takeCompletion(): Promise<CompletedFocus | null>;
  unconfirmed(): Promise<CompletedFocus[]>;
  confirm(ids: string[]): Promise<void>;
  setTrayContext(ctx: TrayContext): Promise<void>;
  onChange(cb: (t: TimerSnapshot) => void): Promise<() => void>;
  onComplete(cb: (round: CompletedFocus) => void): Promise<() => void>;
}

const tauriBackend: TimerBackend = {
  get: () => invoke<TimerSnapshot>('timer_get'),
  start: (taskId, mode, targetSeconds, taskAtStart) => invoke<StartResult>('timer_start', { taskId, mode, targetSeconds, taskAtStart }),
  toggle: () => invoke<TimerSnapshot>('timer_toggle'),
  setRunning: (running) => invoke<TimerSnapshot>('timer_toggle', { running }),
  configure: (taskId, mode, targetSeconds) =>
    invoke<TimerSnapshot>('timer_configure', { taskId: taskId ?? null, setTarget: taskId !== undefined, mode, targetSeconds }),
  finish: () => invoke<CompletedFocus | null>('timer_finish'),
  reset: () => invoke<TimerSnapshot>('timer_reset'),
  logDistraction: (reason) => invoke<TimerSnapshot>('timer_log_distraction', { reason }),
  takeCompletion: () => invoke<CompletedFocus | null>('timer_take_completion'),
  unconfirmed: () => invoke<CompletedFocus[]>('timer_unconfirmed'),
  confirm: (ids) => invoke('timer_confirm', { ids }),
  setTrayContext: (context) => invoke('set_tray_context', { context }),
  async onChange(cb) {
    const { listen } = await import('@tauri-apps/api/event');
    return listen<TimerSnapshot>('sandglass:timer', (e) => cb(e.payload));
  },
  async onComplete(cb) {
    const { listen } = await import('@tauri-apps/api/event');
    return listen<CompletedFocus>('sandglass:timer-complete', e => cb(e.payload));
  },
};

function createMemoryBackend(): TimerBackend {
  let state: TimerSnapshot = { ...IDLE_TIMER };
  let pending: CompletedFocus | null = null;
  const changeListeners = new Set<(t: TimerSnapshot) => void>();
  const completeListeners = new Set<(round: CompletedFocus) => void>();

  const commit = (next: TimerSnapshot) => {
    state = { ...next, revision: state.revision + 1 };
    changeListeners.forEach((cb) => cb(state));
    return state;
  };

  const updateRunning = (running?: boolean): TimerSnapshot => {
    const now = Date.now();
    if (running !== undefined && !timerIsActive(state, now)) throw new Error(_t('现在没有在计时'));

    const nextRunning = running ?? !state.running;
    if (nextRunning === state.running) return state;
    if (!nextRunning) {
      return commit({ ...state, accumulatedMs: timerElapsedMs(state, now), resumedAt: null, running: false });
    }
    return commit({ ...state, targetSelected: false, finishedFree: false, running: true, resumedAt: now, startedAt: state.startedAt ?? now });
  };

  const closeRound = (now: number, auto: boolean): CompletedFocus | null => {
    if (!timerIsActive(state, now)) return null;
    let elapsedMs = timerElapsedMs(state, now);
    if (state.mode === 'pomodoro') elapsedMs = Math.min(elapsedMs, state.targetSeconds * 1000);
    const startedAt = state.startedAt ?? now - elapsedMs;
    return {
      id: `fs-${startedAt}`,
      taskId: state.taskId,
      taskAtStart: state.taskAtStart,
      mode: state.mode,
      startedAt,
      endedAt: now,
      elapsedSeconds: Math.floor(elapsedMs / 1000),
      distractions: state.distractions,
      distractionReasons: [...state.distractionReasons],
      auto,
    };
  };

  const idleRound = (): Pick<
    TimerSnapshot,
    'running' | 'accumulatedMs' | 'resumedAt' | 'startedAt' | 'distractions' | 'distractionReasons' | 'targetSelected' | 'finishedFree' | 'taskAtStart'
  > => ({
    taskAtStart: undefined,
    targetSelected: false,
    finishedFree: false,
    running: false,
    accumulatedMs: 0,
    resumedAt: null,
    startedAt: null,
    distractions: 0,
    distractionReasons: [],
  });

  if (typeof window !== 'undefined') {
    window.setInterval(() => {
      const now = Date.now();
      if (state.running && state.mode === 'pomodoro' && timerElapsedMs(state, now) >= state.targetSeconds * 1000) {
        const round = closeRound(now, true);
        pending = round;
        commit({ ...state, ...idleRound(), finishedFree: round?.taskId === null });
        if (round) completeListeners.forEach(cb => cb(round));
      }
    }, 500);
  }

  return {
    get: async () => state,
    async start(taskId, mode, targetSeconds, taskAtStart) {
      const now = Date.now();
      const previous = closeRound(now, false);
      const next = commit({
        ...state,
        ...idleRound(),
        taskId,
        taskAtStart: taskId ? taskAtStart : undefined,
        mode,
        targetSeconds: Math.max(60, targetSeconds),
        running: true,
        resumedAt: now,
        startedAt: now,
      });
      return { state: next, previous };
    },
    toggle: async () => updateRunning(),
    setRunning: async (running) => updateRunning(running),
    async configure(taskId, mode, targetSeconds) {
      if (timerIsActive(state)) throw new Error(_t('当前一轮专注进行中，请先结束再修改'));
      const target = taskId === undefined ? {} : { taskId, targetSelected: taskId !== null, finishedFree: false };
      return commit({ ...state, ...target, mode, targetSeconds: Math.max(60, targetSeconds) });
    },
    async finish() {
      const done = closeRound(Date.now(), false);
      if (done) commit({ ...state, ...idleRound(), finishedFree: done.taskId === null });
      return done;
    },
    reset: async () => commit({ ...state, ...idleRound() }),
    logDistraction: async (reason) =>
      commit({
        ...state,
        distractions: state.distractions + 1,
        distractionReasons: [...state.distractionReasons, reason],
      }),
    async takeCompletion() {
      const out = pending;
      pending = null;
      return out;
    },
    async setTrayContext() {},
    unconfirmed: async () => [],
    async confirm() {},
    async onChange(cb) {
      changeListeners.add(cb);
      return () => changeListeners.delete(cb);
    },
    async onComplete(cb) {
      completeListeners.add(cb);
      return () => completeListeners.delete(cb);
    },
  };
}

let backend: TimerBackend | null = null;

export function timerService(): TimerBackend {
  if (!backend) backend = isTauriRuntime() ? tauriBackend : createMemoryBackend();
  return backend;
}
