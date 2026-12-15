import { copyImpact, offerCopyCleanup } from './deliveryCopies';
import { EMPTY_WORK_CONTEXT } from './projectHandoff';
import { activitySetter } from './activity';
import { normalizeSnapshot, sandglassRepository } from '../data/repository';
import { createSeedSnapshot } from '../data/seed';
import { withDayGrade } from '../domain/grade';
import { uid } from '../domain/taskPatch';
import { computeTodayStats } from '../domain/telemetry';
import { applyWindowOp, replayWindowOps, type WindowOp, type WindowOpBody } from '../domain/windowOps';
import type { CompletedFocus, FocusSession, SandglassSnapshot } from '../domain/types';
import { currentWindowLabel, desktopBridge } from '../platform/desktop';
import { backupService, RESTORE_ACTIVE_TIMER, type SafetyReason } from '../platform/backupService';
import { timerIsActive, timerService } from '../platform/timerService';
import type { GetStore, PersistenceActions, SandglassStore, SetStore } from './types';

import { t } from '../i18n';
const SAVE_DEBOUNCE_MS = 400;
/** 菜单栏窗口不写快照，写操作排进队列，由主窗口补写（F9） */
const isPopoverWriter = () => currentWindowLabel() === 'popover';

function extractSnapshot(s: SandglassStore): SandglassSnapshot {
  return {
    projects: s.projects,
    tasks: s.tasks,
    focusSessions: s.focusSessions,
    dailyReviews: s.dailyReviews,
    dayGrades: s.dayGrades,
    notes: s.notes,
    dueItems: s.dueItems,
    activity: s.activity,
    settings: s.settings,
  };
}

/** 保存期间可能又收到改动。业务数据与历程必须取自同一个已结清的状态。 */
export async function snapshotForBackup(get: GetStore) {
  let state = get();
  while (state.pendingActivity.length) {
    await state.flushPersist(true);
    const next = get();
    if (next.pendingActivity === state.pendingActivity) throw new Error(t('尚有改动未保存，请稍后重试'));
    state = next;
  }
  return extractSnapshot(state);
}

export function createPersistence(set: SetStore, get: GetStore) {
  let saveTimer: number | undefined;
  let saveDirty = false;
  let saveRevision = 0;
  let hydrateGeneration = 0;
  let savesInFlight = 0;
  let saveChain: Promise<void> = Promise.resolve();
  /** 已套用进内存、等这次保存一起从队列删除的操作 id */
  const pendingAcks = new Set<string>();
  /** 已套用进内存、等快照保存后再向计时器确认的轮次 */
  const pendingFocusConfirms = new Set<string>();
  let pendingOutbox = 0;
  let drainChain: Promise<void> = Promise.resolve();

  /** 菜单栏补写与整库覆盖共用顺序；一次失败不会阻塞后续操作。 */
  function withOutbox<T>(run: () => Promise<T>): Promise<T> {
    pendingOutbox++;
    const result = drainChain.then(run).finally(() => { pendingOutbox--; });
    drainChain = result.then(() => {}, () => {});
    return result;
  }

  /** 本窗口是否有尚未落盘的修改（此时不重新读取，免得旧快照盖掉内存里的修改） */
  function hasPendingSave(): boolean {
    return saveDirty || savesInFlight > 0;
  }

  /**
   * 菜单栏也会调用的写操作走这里（F9）：主窗口直接套用，照常防抖保存；
   * 菜单栏先把操作追加进队列，再在本地套用，然后通知主窗口补写。追加失败时提示，界面不变，返回 null。
   */
  async function commitOp(body: WindowOpBody, write = activitySetter(set)): Promise<Pick<ReturnType<typeof applyWindowOp>, 'newlyDone' | 'released'> | null> {
    const op: WindowOp = { ...body, id: uid('op'), at: Date.now() };
    const popover = isPopoverWriter();
    if (popover) {
      try {
        await sandglassRepository.appendOp(op);
      } catch (err) {
        get().showToast(t('没记上：{0}', [err instanceof Error ? err.message : String(err)]));
        return null;
      }
      // 让进行中的读取作废，免得读到的旧数据盖掉刚套用的操作
      saveRevision += 1;
    }
    const { tasks, focusSessions, settings, newlyDone, released } = applyWindowOp(get(), op);
    if (!popover && op.kind === 'focus.record') pendingFocusConfirms.add(op.sessionId);
    (popover ? set : write)({ tasks, focusSessions, settings });
    if (popover) void desktopBridge.emitStateSync('popover');
    else await get().persist();
    return { newlyDone, released };
  }

  async function drainPendingOps(): Promise<void> {
    if (get().phase !== 'ready') return;
    let ops: WindowOp[];
    try {
      ops = await sandglassRepository.readOps();
    } catch (err) {
      throw new Error(t('读取菜单栏的操作失败：{0}', [err instanceof Error ? err.message : String(err)]));
    }
    if (ops.length === 0) return;
    // 上次保存失败时，内存已含这些操作；只重试保存，避免撤销后续修改。
    const fresh = ops.filter((op) => !pendingAcks.has(op.id));
    if (fresh.length) {
      const { projects, tasks, focusSessions, settings } = get();
      let { lastRelease } = get();
      const next = replayWindowOps({ projects, tasks, focusSessions, settings }, fresh, batch => { lastRelease = batch; });
      activitySetter(set)({ tasks: next.tasks, focusSessions: next.focusSessions, settings: next.settings, lastRelease });
      for (const op of fresh) {
        pendingAcks.add(op.id);
        if (op.kind === 'focus.record') pendingFocusConfirms.add(op.sessionId);
      }
    }
    await get().persist();
    await get().flushPersist(true);
  }

  /** 读队列划定备份边界。之后新增的操作，在覆盖完成后才补写到新快照。 */
  function overwriteWithBackup(reason: SafetyReason, replace: () => void) {
    return withOutbox(async () => {
      try {
        const timer = reason === 'import' ? timerService() : null;
        const before = timer && await timer.get();
        if (before && timerIsActive(before)) return { backupError: RESTORE_ACTIVE_TIMER };
        await drainPendingOps();
        if (timer) {
          // 刚结束的轮次可能还在防抖保存中，先和原任务一起落盘。
          await get().flushPersist(true);
          const recorded = get().focusSessions;
          await confirmFocus([...pendingFocusConfirms].filter((id) => recorded.some((f) => f.id === id)));
        }
        const snapshot = await snapshotForBackup(get);
        await backupService.safety(reason, snapshot);
        if (timer && before) {
          const pending = await timer.unconfirmed();
          // 菜单栏可能刚把专注从原生暂存交给队列，仍须按原任务归属补写。
          const queuedFocus = (await sandglassRepository.readOps()).some((op) => op.kind === 'focus.record');
          const latest = await timer.get();
          if (timerIsActive(latest)) return { backupError: RESTORE_ACTIVE_TIMER };
          if (latest.revision !== before.revision || pending.length || queuedFocus) {
            return { backupError: t('备份期间专注记录有更新，请稍后重试恢复备份') };
          }
        }
        // 主窗口的编辑不走菜单栏队列。备份写盘期间有编辑时，保留它并取消覆盖。
        const current = get();
        const fields = Object.keys(snapshot) as (keyof SandglassSnapshot)[];
        if (fields.some((key) => current[key] !== snapshot[key])) {
          return { backupError: t('备份期间数据有更新，已保留最新改动，请重试。') };
        }
      } catch (err) {
        return { backupError: t('没能先备份当前数据（{0}），已取消覆盖', [err instanceof Error ? err.message : String(err)]) };
      }
      try { replace(); }
      catch (err) { return { backupError: err instanceof Error ? err.message : String(err) }; }
      set(EMPTY_WORK_CONTEXT);
      return { saveError: await saveNow() };
    });
  }

  /** 覆盖性操作的最后一步立即保存（R3）：失败时返回说明，调用方不再提示成功 */
  async function saveNow(): Promise<string | null> {
    const { persist, flushPersist } = get();
    try {
      await persist();
      await flushPersist(true);
      return null;
    } catch (err) {
      return t('{0}，改动还在当前窗口，没有存进数据库', [err instanceof Error ? err.message : String(err)]);
    }
  }

  /**
   * 把一轮结束的专注写入记录。不足 1 分钟不计入（避免 0 秒结束写出虚假的 1 分钟）。
   * 返回是否计入（菜单栏追加失败时另有提示）。
   */
  async function recordFocus(done: CompletedFocus, verb?: string): Promise<boolean> {
    if (done.elapsedSeconds < 60) {
      if (verb) get().showToast(t('本轮不足 1 分钟，未计入统计'));
      await confirmFocus([done.id]);
      return false;
    }
    // 桌面端已有待确认文件，首次加载结束后再补记，避免用空状态覆盖尚未读完的快照。
    if (get().phase !== 'ready' && !isPopoverWriter() && desktopBridge.isDesktop()) return false;
    const committed = await commitOp({ kind: 'focus.record', sessionId: done.id, focus: done });
    if (!committed) return false;
    const minutes = Math.round(done.elapsedSeconds / 60);
    set((s) => ({ sandBurstTick: s.sandBurstTick + 1 }));
    if (verb) get().showToast(t('{0} {1} 分钟', [verb, minutes]));
    if (isPopoverWriter()) await confirmFocus([done.id]);
    return true;
  }

  async function confirmFocus(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    try {
      await timerService().confirm(ids);
      ids.forEach((id) => pendingFocusConfirms.delete(id));
    } catch (err) {
      get().showToast(t('确认专注记录失败：{0}', [err instanceof Error ? err.message : String(err)]));
    }
  }

  async function restorePomodoroTarget(): Promise<void> {
    const svc = timerService();
    try {
      const timer = await svc.get();
      const targetSeconds = get().settings.pomodoroMinutes * 60;
      if (timerIsActive(timer) || timer.mode !== 'pomodoro' || timer.targetSeconds === targetSeconds) return;
      const next = await svc.configure(undefined, 'pomodoro', targetSeconds);
      set((s) => next.revision >= s.timer.revision ? { timer: next } : s);
    } catch (err) {
      console.warn(t('启动时同步番茄钟时长失败'), err);
    }
  }

  async function recoverFocus(saved: FocusSession[]): Promise<void> {
    let rounds: CompletedFocus[];
    try {
      rounds = await timerService().unconfirmed();
    } catch (err) {
      get().showToast(t('读取待确认的专注记录失败：{0}', [err instanceof Error ? err.message : String(err)]));
      return;
    }
    if (rounds.length === 0) return;
    // 只有读到的快照能证明已落盘；读取待确认文件期间，内存里也可能刚刚结束一轮。
    const savedIds = new Set(saved.map((s) => s.id));
    await confirmFocus(rounds.filter((r) => savedIds.has(r.id)).map((r) => r.id));
    let restored = 0;
    for (const round of rounds) {
      if (savedIds.has(round.id) || get().focusSessions.some((s) => s.id === round.id)) continue;
      if (await recordFocus(round)) restored += 1;
    }
    if (restored) get().showToast(t('补上了 {0} 轮上次没存进去的专注', [restored]));
  }

  const actions: PersistenceActions = {
    hydrate: async () => {
      if (get().phase === 'ready' && hasPendingSave()) return;
      const firstLoad = get().phase !== 'ready';
      const revisionAtStart = saveRevision;
      const generation = ++hydrateGeneration;
      const popover = isPopoverWriter();
      try {
        // 菜单栏读到的是主窗口保存的快照，再套上队列里主窗口还没补写的操作
        let materialsMigrated = false;
        const snap = popover
          ? await sandglassRepository.loadWithPendingOps().then(({ snapshot, ops }) => replayWindowOps(snapshot, ops))
          : await sandglassRepository.load(() => { materialsMigrated = true; });
        if (saveRevision !== revisionAtStart || hydrateGeneration !== generation) return;
        const defaultProjId = snap.projects.find((p) => p.status === 'active')?.id ?? snap.projects[0]?.id ?? null;
        set((state) => ({
          phase: 'ready',
          error: null,
          projects: snap.projects,
          tasks: snap.tasks,
          focusSessions: snap.focusSessions,
          dailyReviews: snap.dailyReviews,
          dayGrades: snap.dayGrades,
          notes: snap.notes,
          dueItems: snap.dueItems,
          activity: snap.activity ?? [], pendingActivity: [],
          settings: {
            ...snap.settings,
            agentApiEnabled: state.agentAccess?.enabled ?? snap.settings.agentApiEnabled,
          },
          selectedProjectId:
            state.selectedProjectId && snap.projects.some((p) => p.id === state.selectedProjectId)
              ? state.selectedProjectId
              : defaultProjId,
        }));
        get().syncTrayAndBadge();
        if (!popover) {
          // 迁移备份成功且本次加载未被取代后，首次预览的 flushPersist 才能同步新绑定。
          if (materialsMigrated) await get().persist();
          await get().drainOutbox();
          await recoverFocus(snap.focusSessions);
          if (firstLoad) await restorePomodoroTarget();
        }
      } catch (err) {
        if (saveRevision !== revisionAtStart || hydrateGeneration !== generation) return;
        set({ phase: 'error', error: err instanceof Error ? err.message : String(err) });
      }
    },

    persist: () => {
      if (isPopoverWriter()) {
        if (import.meta.env.DEV) console.error(t('菜单栏窗口不写快照：这个写操作要改走 commitOp'));
        return Promise.resolve();
      }
      saveRevision += 1;
      saveDirty = true;
      if (saveTimer) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => void get().flushPersist(), SAVE_DEBOUNCE_MS);
      return Promise.resolve();
    },

    hasPendingWrites: () => hasPendingSave() || pendingOutbox > 0,

    flushPersist: (rejectOnError = false) => {
      if (isPopoverWriter()) return Promise.resolve();
      if (saveTimer) {
        window.clearTimeout(saveTimer);
        saveTimer = undefined;
      }
      if (!saveDirty) return rejectOnError ? saveChain : saveChain.catch(() => {});
      saveDirty = false;
      savesInFlight += 1;
      saveChain = saveChain.catch(() => {}).then(async () => {
        const acks = [...pendingAcks];
        // 日结：每次保存顺手更新今天的评级，过了这天就不再变
        const s = get();
        const today = computeTodayStats(s.tasks, s.projects, s.focusSessions, s.settings.dailyGoalHours).grade;
        const dayGrades = withDayGrade(s.dayGrades, today);
        if (dayGrades !== s.dayGrades) set({ dayGrades });
        const snapshot = extractSnapshot(get());
        const batch = get().pendingActivity;
        if (batch.length) snapshot.activity = [...batch, ...s.activity];
        const focusIds = [...pendingFocusConfirms].filter((id) => snapshot.focusSessions.some((s) => s.id === id));
        try {
          await sandglassRepository.save(snapshot, acks);
          if (batch.length) set(current => {
            // 保存期间可能继续有写入、删除项目或切换数据集，只公布本批仍有效的记录。
            const saved = new Set(batch);
            const committed = current.pendingActivity.filter(e => saved.has(e));
            return {
              activity: [...committed, ...current.activity],
              pendingActivity: current.pendingActivity.filter(e => !saved.has(e)),
            };
          });
          if (get().saveError && !saveDirty) set({ saveError: null });
          acks.forEach((id) => pendingAcks.delete(id));
          void desktopBridge.emitStateSync(currentWindowLabel());
          await confirmFocus(focusIds);
        } catch (err) {
          saveDirty = true;
          const failure = new Error(t('保存失败：{0}', [err instanceof Error ? err.message : String(err)]));
          set({ saveError: failure.message });
          throw failure;
        } finally {
          savesInFlight -= 1;
          get().syncTrayAndBadge();
        }
      });
      return rejectOnError ? saveChain : saveChain.catch(() => {});
    },

    drainOutbox: () => {
      if (isPopoverWriter()) return Promise.resolve();
      return withOutbox(drainPendingOps).catch((err) => {
        get().showToast(err instanceof Error ? err.message : String(err));
      });
    },

    createManualBackup: () => withOutbox(async () => {
      await drainPendingOps();
      await backupService.manual(await snapshotForBackup(get));
    }),

    importSnapshot: async (data) => {
      if (!data || typeof data !== 'object') {
        return { ok: false, error: t('文件内容不是合法的 JSON 对象') };
      }
      const raw = data as Partial<SandglassSnapshot>;
      if (!Array.isArray(raw.projects) || !Array.isArray(raw.tasks)) {
        return { ok: false, error: t('缺少 projects 或 tasks 字段') };
      }
      // 覆盖前先给当前数据存一份，恢复错了还能找回；存不下就不导入
      const { backupError, saveError } = await overwriteWithBackup('import', () => {
        const normalized = normalizeSnapshot({
          activity: raw.activity,
          projects: raw.projects,
          tasks: raw.tasks,
          focusSessions: Array.isArray(raw.focusSessions) ? raw.focusSessions : [],
          dailyReviews: Array.isArray(raw.dailyReviews) ? raw.dailyReviews : [],
          dayGrades: Array.isArray(raw.dayGrades) ? raw.dayGrades : [],
          notes: Array.isArray(raw.notes) ? raw.notes : [],
          dueItems: Array.isArray(raw.dueItems) ? raw.dueItems : [],
          settings: { ...(raw.settings ?? {}), onboarded: true, agentApiEnabled: get().settings.agentApiEnabled },
        });
        set({ ...normalized, activity: normalized.activity ?? [], pendingActivity: [], selectedProjectId: normalized.projects[0]?.id ?? null });
      });
      const error = backupError ?? saveError;
      return error ? { ok: false, error } : { ok: true };
    },

    resetDemoData: async () => {
      const ok = await get().requestConfirm({
        title: t('用演示数据替换当前全部数据？'),
        message: backupService.available()
          ? t('现有项目、任务、专注记录、笔记与复盘都会被覆盖。替换前会自动存一份备份，可在「设置 › 本地备份」找回。')
          : t('现有项目、任务、专注记录、笔记与复盘都会被覆盖。建议先在上方「导出备份」。'),
        confirmLabel: t('替换为演示数据'),
        danger: true,
      });
      if (!ok) return false;
      const { backupError, saveError } = await overwriteWithBackup('reset', () => {
        const seed = createSeedSnapshot();
        // 只替换数据，保留用户自己的主题、状态栏与专注设置
        set({
          ...seed,
          activity: [], pendingActivity: [],
          settings: { ...get().settings, statusBar: { ...get().settings.statusBar, pinnedDdlProjectId: null } },
          selectedProjectId: seed.projects[0]?.id ?? null,
        });
      });
      if (backupError) {
        get().showToast(t('没有换成演示数据：{0}', [backupError]));
        return false;
      }
      get().showToast(saveError ? t('已换成演示数据，但{0}', [saveError]) : t('已重置为多项目演示数据'));
      return !saveError;
    },

    completeOnboarding: async ({ startFresh }) => {
      set((s) => ({
        settings: {
          ...s.settings,
          onboarded: true,
          statusBar: startFresh ? { ...s.settings.statusBar, pinnedDdlProjectId: null } : s.settings.statusBar,
        },
        ...(startFresh
          ? { ...EMPTY_WORK_CONTEXT, activity: [], pendingActivity: [], projects: [], tasks: [], focusSessions: [], dailyReviews: [], dayGrades: [], notes: [], dueItems: [], selectedProjectId: null }
          : {}),
      }));
      const saveError = await saveNow();
      if (saveError) get().showToast(saveError);
      get().syncTrayAndBadge();
    },

    clearAllData: async () => {
      const removed = get().projects.flatMap(p => p.deliverables);
      const ok = await get().requestConfirm({
        title: t('清空全部本地数据？'),
        message: backupService.available()
          ? t('所有项目、任务、专注记录、笔记与复盘将被删除，设置保留。清空前会自动存一份备份，可在「设置 › 本地备份」找回。') + copyImpact(get, removed)
          : t('所有项目、任务、专注记录、笔记与复盘将被永久删除，设置保留。此操作无法撤销。'),
        confirmLabel: t('清空'),
        danger: true,
      });
      if (!ok) return false;
      const { backupError, saveError } = await overwriteWithBackup('clear', () => {
        set({
          projects: [],
          tasks: [],
          focusSessions: [],
          dailyReviews: [],
          dayGrades: [],
          notes: [],
          dueItems: [],
          activity: [], pendingActivity: [],
          selectedProjectId: null,
        });
      });
      if (backupError) {
        get().showToast(t('没有清空：{0}', [backupError]));
        return false;
      }
      get().showToast(saveError ? t('已清空，但{0}', [saveError]) : t('已清空本地数据'));
      if (!saveError) await offerCopyCleanup(get, removed);
      return !saveError;
    },
  };

  return { actions, commitOp, recordFocus };
}

export type Persistence = ReturnType<typeof createPersistence>;
