import { useMemo, useState } from 'react';
import type { Variants } from 'framer-motion';
import { focusFeedbackContext } from '../../domain/focusRound';
import { MOTIFS } from '../../domain/motifs';
import { computeProjectHealth, computeWeeklyTelemetry } from '../../domain/telemetry';
import { focusDeliveryLine, todayPickCount } from '../../domain/attention';
import type { Milestone, Project, Task } from '../../domain/types';
import { useSandglassStore } from '../../store/useSandglassStore';
import { useTimerClock } from '../../hooks/useTimerClock';
import { useTodayStats } from '../../hooks/useTodayStats';
import { useAppearance } from '../../hooks/useAppearance';
import { useHeroData } from '../../hooks/useHeroData';
import { THEME_MOTION } from '../../theme/motion';
import { focusTarget } from '../../store/focusActions';

/* ================================================================
 * 首页共享数据：意境态和推进态读取同一份，切换时数字不跳
 * ================================================================ */
import { t as _t } from '../../i18n';
export function useHomeModel() {
  const tasks = useSandglassStore((s) => s.tasks);
  const projects = useSandglassStore((s) => s.projects);
  const sessions = useSandglassStore((s) => s.focusSessions);
  const settings = useSandglassStore((s) => s.settings);
  const sandBurstTick = useSandglassStore((s) => s.sandBurstTick);

  const feedback = useSandglassStore(s => s.focusFeedback);
  const clock = useTimerClock();
  const { timer } = clock;
  const appearance = useAppearance();
  const hero = useHeroData(timer);

  const todayStats = useTodayStats();
  const weekly = useMemo(() => computeWeeklyTelemetry(tasks, sessions, projects), [projects, sessions, tasks]);
  const health = useMemo(() => computeProjectHealth(projects, tasks, sessions), [projects, sessions, tasks]);

  const focusTask: Task | null = focusTarget(tasks, projects, timer);
  const label = focusTask?.title ?? _t('自由专注');
  const { nextChanged, finishedProjectLabel } = focusFeedbackContext(feedback, focusTask, tasks, projects);
  const focusTitle = nextChanged ? _t('下一轮 · ') + label : label;
  const projectId = (timer.taskAtStart ?? focusTask)?.projectId;
  const focusProject: Project | null = projects.find(p => p.id === projectId) ?? null;
  const focusMilestone: Milestone | null =
    focusProject && focusTask?.milestoneId
      ? focusProject.milestones.find((m) => m.id === focusTask.milestoneId) ?? null
      : null;

  const pick = useMemo(() => todayPickCount(tasks, projects, todayStats.todayDate), [tasks, projects, todayStats.todayDate]);
  const deliveryLine = useMemo(
    () => focusDeliveryLine(focusProject, focusTask, todayStats.todayDate, settings.deliverableLookaheadDays),
    [focusProject, focusTask, todayStats.todayDate, settings.deliverableLookaheadDays],
  );

  const homeMotion = useMemo(() => {
    const tm = THEME_MOTION[settings.motif];
    return { ...tm, item: quickItem(tm.item) };
  }, [settings.motif]);


  return {
    settings,
    copy: MOTIFS[settings.motif],
    motion: homeMotion,
    appearance,
    sandBurstTick,
    feedback,
    clock,
    hero,
    todayStats,
    weekly,
    health,
    tasks,
    focusTask,
    focusTitle,
    finishedProjectLabel,
    focusProject,
    focusMilestone,
    pick,
    deliveryLine,
  };
}

export type HomeModel = ReturnType<typeof useHomeModel>;

/**
 * 首页模块入场：只在「意境态 ↔ 推进态」切换时播放，并压缩成一次短暂的形变 + 淡入；
 * 冷启动和从别的页面回来时直接显示（页面本身已有一次淡入），避免看起来「加载了两遍」。
 */
export function useHomeEntrance() {
  const switchedAt = useSandglassStore((s) => s.homeModeSwitchedAt);
  const [animate] = useState(() => Date.now() - switchedAt < 900);
  return {
    initial: animate ? ('hidden' as const) : false,
    variants: { container: { hidden: {}, show: { transition: { staggerChildren: 0.012, delayChildren: 0.04 } } } },
  };
}

/** 首页模块的入场比主题默认更短：切换形态时模块和共享元素几乎同时到位 */
function quickItem(item: Variants): Variants {
  const show = item.show as { transition?: Record<string, unknown> };
  return { ...item, show: { ...show, transition: { ...show.transition, duration: 0.3 } } };
}

export function usePrimaryActions(m: HomeModel, immersive = false) {
  const setHyperfocusOpen = useSandglassStore((s) => s.setHyperfocusOpen);
  const toggleFocusRunning = useSandglassStore((s) => s.toggleFocusRunning);
  const finishFocusSession = useSandglassStore((s) => s.finishFocusSession);
  const completeFocusedTask = useSandglassStore(s => s.completeFocusedTask);
  const { timer, active } = m.clock;
  const taskToComplete = m.feedback ? m.tasks.find(t => t.id === m.feedback?.taskId) : m.focusTask;
  return {
    primaryLabel: timer.running ? _t('暂停') : active ? _t('继续') : m.feedback ? _t('开始下一轮') : _t('开始专注'),
    onPrimary: () => {
      // 意境态是首页的安静落地页；真正开始（或继续）一轮就进入全屏专注，两者不再重复
      const starting = !timer.running;
      void toggleFocusRunning();
      if (immersive && starting) setHyperfocusOpen(true);
    },
    secondaryLabel: active ? _t('结束专注') : taskToComplete && !taskToComplete.done ? (m.feedback ? _t('标记任务完成') : _t('完成任务')) : null,
    onSecondary: () => {
      if (active) void finishFocusSession();
      else if (taskToComplete) void completeFocusedTask(taskToComplete.id);
    },
  };
}
