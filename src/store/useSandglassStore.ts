import { create } from 'zustand';
import { DEFAULT_SETTINGS } from '../data/seed';
import { buildStatusBarContext, computeTodayStats } from '../domain/telemetry';
import { NAV_LABEL } from '../domain/nav';
import { todayTodoCount } from '../domain/projectStatus';
import { uid } from '../domain/taskPatch';
import { unlinkNote } from '../domain/noteLinks';
import type { NavView, NoteItem, NoteTemplate } from '../domain/types';
import { currentWindowLabel, desktopBridge, type WindowLabel } from '../platform/desktop';
import { IDLE_TIMER, timerService } from '../platform/timerService';
import { todayIso } from '../utils/date';
import { createFocusActions } from './focusActions';
import { activitySetter } from './activity';
import { createPersistence } from './persistence';
import { createResumeActions, EMPTY_WORK_CONTEXT } from './projectHandoff';
import { createProjectActions } from './projectActions';
import { createTaskActions } from './taskActions';
import { createDueActions } from './dueActions';
import type { BackEntry, NavigationOrigin, SandglassStore } from './types';

import { t as _t } from '../i18n';
export { applyTaskPatch, nextRecurrenceDate, uid } from '../domain/taskPatch';

export type { BackEntry, ConfirmOptions } from './types';

const BACK_STACK_LIMIT = 10;

/** 跨页时记下当前位置。页内有明确来源的跳转也能回到原控件。 */
function pushBack(s: Pick<SandglassStore, 'view' | 'backStack' | 'selectedProjectId' | 'projects'>, to: NavView, origin?: NavigationOrigin): BackEntry[] {
  if (s.view === to && !origin) return s.backStack;
  const project = s.view === 'projects' ? s.projects.find((p) => p.id === s.selectedProjectId) ?? null : null;
  const entry: BackEntry = {
    view: s.view,
    label: project?.title ?? NAV_LABEL[s.view],
    ...origin,
    projectId: project?.id ?? null,
    scrollTop: typeof document === 'undefined' ? 0 : document.querySelector('main')?.scrollTop ?? 0,
  };
  return [...s.backStack, entry].slice(-BACK_STACK_LIMIT);
}

let toastTimer: number | undefined;
let confirmResolver: ((ok: boolean) => void) | null = null;

export const useSandglassStore = create<SandglassStore>((set, get) => {
  const { actions, commitOp, recordFocus } = createPersistence(set, get);
  const tracked = activitySetter(set);
  return {
    phase: 'loading',
    error: null,
    saveError: null,

    projects: [],
    tasks: [],
    focusSessions: [],
    dailyReviews: [],
    activity: [],
    pendingActivity: [],
    agentActions: agent => {
      const write = activitySetter(set, agent);
      return { ...createTaskActions(write, get, op => commitOp(op, write)), ...createProjectActions(write, get, agent) };
    },
    dayGrades: [],
    notes: [],
    dueItems: [],
    settings: DEFAULT_SETTINGS,
    agentAccess: null,
    agentAccessBusy: desktopBridge.isDesktop(),
    agentBridgeReady: !desktopBridge.isDesktop(),

    view: 'today',
    hyperfocusOpen: false,
    ...EMPTY_WORK_CONTEXT,
    homeModeSwitchedAt: 0,
    cmdkOpen: false,
    cmdkSwitch: false,
    selectedProjectId: null,
    pendingProjectTarget: null,
    pendingNoteId: null,
    pendingNoteReturn: null,
    backStack: [],
    pendingScroll: null,
    triageOpen: false,
    reviewTab: 'day',
    setReviewTab: (reviewTab) => set({ reviewTab }),
    reviewScope: 'day',
    reviewDate: null,
    openReview: (reviewScope, date) => set({ reviewScope, reviewDate: date === todayIso() ? null : date }),
    phaseSlip: null,
    deliveryCheck: null,
    timeline: null,
    showTimeline: timeline => set({ timeline }),
    taskDialog: {
      open: false,
      taskId: null,
      defaultProjectId: null,
      defaultMilestoneId: null,
      defaultDeliverableId: null,
      defaultScheduledDate: null,
    },
    toast: null,
    sandBurstTick: 0,
    celebrateTick: 0,
    confirmDialog: null,

    timer: IDLE_TIMER,

    ...actions,
    ...createTaskActions(tracked, get, commitOp),
    ...createDueActions(set, get),
    ...createProjectActions(tracked, get),
    ...createResumeActions(set, get),
    ...createFocusActions(set, get, recordFocus),

    requestConfirm: (opts) => {
      if (confirmResolver) return Promise.resolve(false);
      set({ confirmDialog: opts });
      return new Promise<boolean>((resolve) => {
        confirmResolver = resolve;
      });
    },

    resolveConfirm: (ok) => {
      confirmResolver?.(ok);
      confirmResolver = null;
      set({ confirmDialog: null });
    },

    setView: (view) => set({ view, pendingProjectTarget: null, pendingNoteId: null, pendingNoteReturn: null, backStack: [], pendingScroll: null }),
    jumpTo: (view) => set((s) => ({ view, pendingProjectTarget: null, pendingNoteId: null, pendingNoteReturn: null, backStack: pushBack(s, view) })),
    goBack: () => {
      const { backStack, selectedProjectId } = get();
      const entry = backStack[backStack.length - 1];
      if (!entry) return;
      set({
        view: entry.view,
        selectedProjectId: entry.projectId ?? selectedProjectId,
        pendingProjectTarget: entry.projectTarget ?? null,
        pendingNoteId: null,
        pendingNoteReturn: entry.noteReturn ?? null,
        backStack: backStack.slice(0, -1),
        pendingScroll: entry.projectTarget?.kind === 'deliverable' ? null : entry.scrollTop,
      });
      if (entry.taskId && get().tasks.some(t => t.id === entry.taskId)) {
        get().openTaskDialog({ taskId: entry.taskId, projectTarget: entry.projectTarget, restoreOrigin: entry.taskHasOrigin });
      }
    },
    consumeScroll: () => set({ pendingScroll: null }),
    setHyperfocusOpen: (open) => set({ hyperfocusOpen: open }),
    setCmdkOpen: (open) => set({ cmdkOpen: open, cmdkSwitch: false }),
    openTaskSwitch: () => set({ cmdkOpen: true, cmdkSwitch: true }),
    setSelectedProjectId: (id) => set({ selectedProjectId: id }),
    openProject: (projectId, milestoneId = null, tab = 'board', origin) =>
      set((s) => ({
        selectedProjectId: projectId,
        pendingProjectTarget: milestoneId ? { kind: 'milestone', id: milestoneId, tab } : null,
        view: 'projects',
        backStack: pushBack(s, 'projects', origin),
      })),
    openProjectContext: (projectId, origin, sourceId) =>
      set((s) => ({
        selectedProjectId: projectId,
        pendingProjectTarget: { kind: 'context', sourceId },
        view: 'projects',
        backStack: pushBack(s, 'projects', origin),
      })),
    openDeliverable: (projectId, deliverableId, origin, sourceId) =>
      set((s) => ({
        selectedProjectId: projectId,
        pendingProjectTarget: { kind: 'deliverable', id: deliverableId, sourceId },
        view: 'projects',
        backStack: pushBack(s, 'projects', origin),
      })),
    consumeProjectTarget: () => set({ pendingProjectTarget: null }),
    openNote: (noteId, origin) => set((s) => ({ pendingNoteId: noteId, pendingNoteReturn: null, view: 'notes', backStack: pushBack(s, 'notes', origin) })),
    consumePendingNote: () => set({ pendingNoteId: null, pendingNoteReturn: null }),
    setHomeMode: (mode) => {
      if (get().settings.homeMode === mode) return;
      set((s) => ({ settings: { ...s.settings, homeMode: mode }, homeModeSwitchedAt: Date.now() }));
      void get().persist();
    },
    openTaskDialog: (opts = get().taskDefaults) => {
      if (!opts?.taskId) {
        if (get().taskDialog.open) return;
        if (opts?.defaultProjectId && get().projects.find(p => p.id === opts.defaultProjectId)?.status === 'done') {
          get().showToast(_t('项目已归档，请先重新启用或切换项目'));
          return;
        }
      }
      set(s => ({
        backStack: opts?.origin ? pushBack(s, s.view, opts.origin) : s.backStack,
        taskDialog: {
          open: true,
          fromCard: !!opts?.origin || !!opts?.restoreOrigin || (s.taskDialog.open && s.taskDialog.fromCard),
          projectTarget: opts?.origin?.projectTarget ?? opts?.projectTarget ?? (s.taskDialog.open ? s.taskDialog.projectTarget : undefined),
          taskId: opts?.taskId ?? null,
          defaultProjectId: opts?.defaultProjectId ?? null,
          defaultMilestoneId: opts?.defaultMilestoneId,
          defaultDeliverableId: opts?.defaultDeliverableId ?? null,
          defaultScheduledDate: opts?.defaultScheduledDate ?? null,
        },
      }));
    },
    closeTaskDialog: (mode) => {
      const fromCard = get().taskDialog.fromCard;
      set({
        taskDialog: {
          open: false,
          taskId: null,
          defaultProjectId: null,
          defaultMilestoneId: null,
          defaultDeliverableId: null,
          defaultScheduledDate: null,
        },
      });
      if (fromCard && mode !== 'forward') get().goBack();
    },

    showToast: (msg) => {
      if (toastTimer) window.clearTimeout(toastTimer);
      set({ toast: msg });
      toastTimer = window.setTimeout(() => set({ toast: null }), 2600);
    },

    upsertDailyReview: async (date, patch, agent) => {
      const now = Date.now();
      (agent ? activitySetter(set, agent) : set)((s) => {
        const existing = s.dailyReviews.find((r) => r.date === date);
        if (existing) {
          return {
            dailyReviews: s.dailyReviews.map((r) =>
              r.date === date ? { ...r, ...patch, updatedAt: now } : r,
            ),
          };
        }
        return {
          dailyReviews: [
            {
              date,
              winNote: patch.winNote ?? '',
              blockerNote: patch.blockerNote ?? '',
              nextStepNote: patch.nextStepNote ?? '',
              mood: patch.mood ?? null,
              emotions: patch.emotions ?? [],
              updatedAt: now,
            },
            ...s.dailyReviews,
          ],
        };
      });
      await get().persist();
    },

    addNote: async (template, init = {}, agent) => {
      const projectId = init.projectId ?? null;
      const now = Date.now();
      const templates: Record<NoteTemplate, { title: string; content: string }> = {
        quick: { title: _t('未命名随手记'), content: '' },
        meeting: {
          title: _t('会议纪要 · {0}', [todayIso()]),
          content: _t(`## 议题\n- \n\n## 关键结论\n- \n\n## 下一步行动\n- [ ] `),
        },
        experiment: {
          title: _t('实验记录 · {0}', [todayIso()]),
          content: _t(`## 实验设置\n- 数据集：\n- 硬件：\n\n## 关键指标\n| 方案 | 指标 | 耗时 |\n| --- | --- | --- |\n| 基线 | | |\n\n## 结论\n`),
        },
        literature: {
          title: _t('新文献摘录'),
          content: _t(`### 核心贡献\n- \n\n### 方法与启发\n- \n\n### 局限与思考\n- `),
        },
      };
      const preset = templates[template];
      const note: NoteItem = {
        id: uid('note'),
        title: init.title ?? preset.title,
        content: init.content ?? preset.content,
        projectId,
        template,
        refs: init.refs ?? [],
        literature:
          template === 'literature'
            ? { authors: '', year: new Date().getFullYear(), doi: '', url: '', readingStatus: 'unread' }
            : null,
        createdAt: now,
        updatedAt: now,
      };
      (agent ? activitySetter(set, agent) : set)((s) => ({ notes: [note, ...s.notes] }));
      await get().persist();
      return note;
    },

    updateNote: async (id, patch, agent) => {
      (agent ? activitySetter(set, agent) : set)((s) => ({
        notes: s.notes.map((n) => {
          if (n.id !== id) return n;
          const next = { ...n, ...patch, updatedAt: Date.now() };
          return next.projectId === n.projectId ? next : { ...next, refs: [], content: unlinkNote(next.content) };
        }),
      }));
      await get().persist();
    },

    deleteNote: async (id) => {
      const note = get().notes.find((n) => n.id === id);
      if (!note) return false;
      const ok = await get().requestConfirm({
        title: _t('删除笔记「{0}」？', [note.title || '未命名']),
        message: _t('此操作无法撤销。'),
        confirmLabel: _t('删除'),
        danger: true,
      });
      if (!ok) return false;
      set((s) => ({ notes: s.notes.filter((n) => n.id !== id) }));
      await get().persist();
      return true;
    },

    updateSettings: async (patch) => {
      set((s) => ({ settings: { ...s.settings, ...patch } }));
      await get().persist();
    },

    configureAgentAccess: async (enabled, restore = false) => {
      if (get().agentAccessBusy && !restore) return;
      if (enabled && !get().agentBridgeReady) {
        const current = get().agentAccess;
        set({ agentAccess: {
          enabled: current?.enabled ?? get().settings.agentApiEnabled,
          info: null,
          error: _t('主窗口未能监听 Agent 请求，请重新打开流沙'),
        } });
        return;
      }
      set({ agentAccessBusy: true });
      try {
        const agentAccess = await desktopBridge.setAgentAccess(enabled, restore);
        const changed = get().settings.agentApiEnabled !== agentAccess.enabled;
        set((s) => ({ agentAccess, settings: { ...s.settings, agentApiEnabled: agentAccess.enabled } }));
        if (changed) await get().persist();
      } catch (err) {
        const current = get().agentAccess;
        set({ agentAccess: {
          enabled: current?.enabled ?? false,
          info: current?.info ?? null,
          error: err instanceof Error ? err.message : String(err),
        } });
      } finally {
        set({ agentAccessBusy: false });
      }
    },

    updateStatusBar: async (patch) => {
      set((s) => ({
        settings: {
          ...s.settings,
          statusBar: { ...s.settings.statusBar, ...patch },
        },
      }));
      await get().persist();
    },

    // 实际播放由主窗口根据「计时中 + soundMode」统一驱动（见 App.tsx），这里只改设置
    setSoundMode: async (mode) => {
      await commitOp({ kind: 'sound', mode });
    },

    toggleSound: async () => {
      const { soundMode, preferredSound } = get().settings;
      await get().setSoundMode(soundMode === 'off' ? preferredSound : 'off');
    },

    syncTrayAndBadge: () => {
      const { settings, timer, tasks, projects, focusSessions } = get();
      const todayStats = computeTodayStats(tasks, projects, focusSessions, settings.dailyGoalHours, new Date(), timer);
      void timerService()
        .setTrayContext(buildStatusBarContext(settings, timer, todayStats, projects, tasks))
        .catch(() => {});
      // 和侧栏首页角标同一口径：今天要做 + 没做完的临时待办（已归档项目不算）
      void desktopBridge.setBadgeCount(todayTodoCount(tasks, projects, todayIso()));
    },
  };
});

/** 收到其他窗口的同步（F9）：主窗口补写菜单栏排队的操作；菜单栏重新读取 */
export function onWindowSync(source: WindowLabel | null): void {
  const windowLabel = currentWindowLabel();
  if (source === windowLabel) return;
  const { drainOutbox, hydrate } = useSandglassStore.getState();
  void (windowLabel === 'popover' ? hydrate() : drainOutbox());
}
