import { Fragment, useMemo } from 'react';
import { motion, type Variants } from 'framer-motion';
import { ArrowRight, CircleCheck, FolderKanban } from 'lucide-react';
import { replaceSessionState } from '../../hooks/useSessionState';
import { EmptyState } from '../../components/EmptyState';
import { computeAttention, type AttentionItem } from '../../domain/attention';
import { onHomeTracks } from '../../domain/projectStatus';
import { resumeTaskOf } from '../../domain/resume';
import type { ProjectHealthItem, TodayStats } from '../../domain/telemetry';
import type { DueItem, Task } from '../../domain/types';
import { useSandglassStore } from '../../store/useSandglassStore';
import { GradeButton } from '../../components/Grade';
import { dueDaysLeft, dueRelative, formatMoney, inRemindWindow, priceLabel } from '../../domain/dueItems';
import { desktopBridge } from '../../platform/desktop';
import { DueIcon, SettleButton } from '../due/dueUi';

import { t } from '../../i18n';
const borderTop = '1px solid var(--hairline)';
const actionClass = 'px-btn flex h-7 items-center rounded-[var(--radius-btn)] px-2.5 text-xs font-medium';

function AttentionRow({ item, tasks, first }: { item: AttentionItem; tasks: Task[]; first: boolean }) {
  const { project } = item.health;
  const [reason, ...others] = item.reasons;
  const openProject = useSandglassStore((s) => s.openProject);
  const openPhaseSlip = useSandglassStore((s) => s.openPhaseSlip);
  const openDeliverable = useSandglassStore((s) => s.openDeliverable);
  const startFocus = useSandglassStore((s) => s.startFocus);
  const setProjectStatus = useSandglassStore((s) => s.setProjectStatus);
  const showToast = useSandglassStore((s) => s.showToast);
  const resumeTask = reason.kind === 'stale' ? resumeTaskOf(project, tasks) : null;
  let label = t('打开项目');
  let onClick = () => openProject(project.id);
  if (reason.kind === 'phase_overdue' && reason.milestoneId) {
    const id = reason.milestoneId;
    label = t('延期或收尾');
    onClick = () => openPhaseSlip(project.id, id);
  } else if (reason.kind === 'rework' && reason.deliverableId) {
    const cardId = reason.deliverableId;
    label = t('看返工原因');
    onClick = () => useSandglassStore.getState().showTimeline({ projectId: project.id, cardId, rejected: true });
  } else if (reason.deliverableId) {
    const id = reason.deliverableId;
    label = reason.kind === 'review' ? t('去验收') : t('看交付物');
    onClick = () => openDeliverable(project.id, id);
  } else if (resumeTask) {
    label = t('接着做');
    onClick = () => void startFocus(resumeTask.id, 'pomodoro');
  }

  return (
    <div className="flex items-center gap-3.5 px-4 py-3" style={{ borderTop: first ? undefined : borderTop }}>
      <span className="h-2 w-2 shrink-0 rounded-[var(--radius-dot)]" style={{ background: project.color }} />
      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => openProject(project.id)} className="block max-w-full truncate text-left text-[13px] font-semibold hover:text-[var(--accent-ink)]">
          {project.title}
        </button>
        <div className="mt-0.5 flex min-w-0 items-baseline gap-1.5 text-[12.5px]" style={{ color: 'var(--ink-secondary)' }}>
          <span className="min-w-0 truncate" title={reason.head + reason.tail}>
            <span className="font-semibold" style={{ color: reason.tone === 'accent' ? 'var(--accent-ink)' : `var(--${reason.tone})` }}>{reason.head}</span>{reason.tail}
          </span>
          {others.length > 0 && (
            <span className="shrink-0 text-[11.5px]" style={{ color: 'var(--ink-muted)' }} title={others.map((r) => r.head).join('\n')}>{t('另有 {0} 处', [others.length])}</span>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button type="button" className={actionClass} onClick={onClick} title={resumeTask ? t('接着做：{0}', [resumeTask.title]) : undefined}
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
          {label}
        </button>
        {reason.kind === 'stale' && (
          <button type="button" className={actionClass} title={t('改为规划中：不上首页、不判停滞，在项目页可以改回')}
            style={{ background: 'var(--bg-surface)', color: 'var(--ink-secondary)' }}
            onClick={async () => {
              if (await setProjectStatus(project.id, 'planned')) showToast(t('「{0}」已改为规划中', [project.title]));
            }}>
            {t('暂停')}
          </button>
        )}
      </div>
    </div>
  );
}

/** 首页最多列几项快到期的到期事项（F8） */
const DUE_LIMIT = 3;

function DueAttentionRow({ item, today, first }: { item: DueItem; today: string; first: boolean }) {
  const jumpTo = useSandglassStore((s) => s.jumpTo);
  const endDueItem = useSandglassStore((s) => s.endDueItem);
  const left = dueDaysLeft(item, today);
  const verb = item.cycle === 'none' ? t('处理') : item.category === 'loan' ? '还' : item.category === 'bill' ? '缴' : '续';
  const head = left < 0 ? t('过了 {0} 天还没{1}', [-left, verb]) : `${dueRelative(left)}${item.autoRenew ? t('自动续费') : t('到期')}`;
  const detail = priceLabel(item) ?? item.note;
  const tail = item.autoRenew
    ? t('{0}，不想续记得取消', [item.amount === null ? '' : ` ${formatMoney(item.amount, item.currency)}`])
    : detail ? ` · ${detail}` : '';
  return (
    <div className="flex items-center gap-3.5 px-4 py-3" style={{ borderTop: first ? undefined : borderTop }}>
      <span className="-mx-[7px]"><DueIcon category={item.category} size={22} /></span>
      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => jumpTo('due')} className="block max-w-full truncate text-left text-[13px] font-semibold hover:text-[var(--accent-ink)]">
          {item.title}
        </button>
        <div className="mt-0.5 truncate text-[12.5px]" style={{ color: 'var(--ink-secondary)' }} title={head + tail}>
          <span className="font-semibold" style={{ color: left < 0 ? 'var(--danger)' : 'var(--warning)' }}>{head}</span>{tail}
        </div>
      </div>
      {!item.autoRenew ? (
        <SettleButton item={item} />
      ) : item.url ? (
        <button type="button" className={actionClass} onClick={() => void desktopBridge.openExternal(item.url)}
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
          {t('去管理页')}
        </button>
      ) : (
        <button type="button" className={actionClass} onClick={() => endDueItem(item.id)}
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
          {t('不再续')}
        </button>
      )}
    </div>
  );
}

interface AttentionColumnProps {
  health: ProjectHealthItem[];
  tasks: Task[];
  todayStats: TodayStats;
  lookaheadDays: number;
  variants: Variants;
}

export function AttentionColumn({ health, tasks, todayStats, lookaheadDays, variants }: AttentionColumnProps) {
  const jumpTo = useSandglassStore((s) => s.jumpTo);
  const openProject = useSandglassStore((s) => s.openProject);
  const items = useMemo(() => computeAttention(health, tasks, todayStats.todayDate, lookaheadDays), [health, tasks, todayStats.todayDate, lookaheadDays]);
  const dueItems = useSandglassStore((s) => s.dueItems);
  const due = useMemo(
    () => dueItems.filter((i) => inRemindWindow(i, todayStats.todayDate)).sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [dueItems, todayStats.todayDate],
  );
  const openGantt = () => {
    replaceSessionState('calendar.viewMode', 'week', 'gantt');
    replaceSessionState('calendar.viewMode', 'month', 'gantt');
    jumpTo('calendar');
  };
  const active = health.filter((h) => onHomeTracks(h.project.status));
  const normalCount = active.length - items.length;
  const pinned = active.filter((h) => h.project.pinned);
  const pinnedLinks = pinned.length > 0 && (
    <span className="inline-flex min-w-0 items-center gap-1">
      <span className="shrink-0">{t('重点项目')}</span>
      {pinned.map(({ project }, index) => (
        <Fragment key={project.id}>
          {index > 0 && ' · '}
          <button type="button" className="sg-link max-w-[10rem] truncate" title={project.title} onClick={() => openProject(project.id)}>{project.title}</button>
        </Fragment>
      ))}
    </span>
  );

  return (
    <section className="min-w-0 xl:order-1">
      <motion.div variants={variants} className="mb-1 flex items-baseline justify-between">
        <h2 className="sg-section-title flex items-baseline gap-1.5">
          {t('需要注意')}
          {items.length + due.length > 0 && <span className="font-mono-num text-[14px]" style={{ color: 'var(--ink-muted)' }}>{items.length + due.length}</span>}
        </h2>
        <button type="button" className="sg-link" onClick={openGantt}>{t('甘特时间轴 →')}</button>
      </motion.div>
      <motion.div variants={variants}>
        {items.length + due.length > 0 ? (
          <div className="overflow-hidden rounded-[var(--radius-lg)]" style={{ background: 'var(--bg-surface)', border: borderTop }}>
            {items.slice(0, 5).map((item, i) => <AttentionRow key={item.health.project.id} item={item} tasks={tasks} first={i === 0} />)}
            {items.length > 5 && (
              <button type="button" className="flex w-full items-center gap-1.5 px-4 py-2.5 text-[12.5px]" style={{ borderTop, color: 'var(--accent-ink)' }} onClick={openGantt}>
                {t('还有 {0} 个项目需要注意', [items.length - 5])} <ArrowRight size={12} />
              </button>
            )}
            {due.slice(0, DUE_LIMIT).map((item, i) => <DueAttentionRow key={item.id} item={item} today={todayStats.todayDate} first={items.length === 0 && i === 0} />)}
            {due.length > DUE_LIMIT && (
              <button type="button" className="flex w-full items-center gap-1.5 px-4 py-2.5 text-[12.5px]" style={{ borderTop, color: 'var(--accent-ink)' }} onClick={() => jumpTo('due')}>
                {t('还有 {0} 项快到期', [due.length - DUE_LIMIT])} <ArrowRight size={12} />
              </button>
            )}
            <div className="flex items-center gap-2 px-4 py-2.5 text-[12.5px]" style={{ borderTop, background: 'var(--bg-elevated)', color: 'var(--ink-muted)' }}>
              {normalCount > 0 && <><CircleCheck size={13} style={{ color: 'var(--success)' }} />{items.length > 0 ? t('其余 ') : ''}{t('{0} 个项目暂无提醒', [normalCount])}</>}
              {pinnedLinks}
              <button type="button" className="sg-link ml-auto shrink-0" onClick={() => jumpTo('projects')}>{t('项目工作台 →')}</button>
            </div>
          </div>
        ) : active.length > 0 ? (
          <div className="flex items-center gap-2.5 rounded-[var(--radius-lg)] px-4 py-3 text-[12.5px]" style={{ border: '1px dashed var(--hairline-strong)', color: 'var(--ink-muted)' }}>
            <CircleCheck size={14} style={{ color: 'var(--success)' }} />
            <span className="font-semibold" style={{ color: 'var(--ink-primary)' }}>{t('暂无需要处理的提醒')}</span>
            {pinnedLinks}
            <span className="ml-auto flex shrink-0 gap-4">
              <span>完成 <b className="font-mono-num" style={{ color: 'var(--ink-primary)' }}>{todayStats.doneCount}</b></span>
              <GradeButton g={todayStats.grade} label={t('评级')} hint className="-my-1 px-1 py-0.5" />
            </span>
          </div>
        ) : (
          <EmptyState icon={FolderKanban} className="py-4">
            {t('还没有推进中的项目。到「项目工作台」新建一个长期项目，或把「规划中」的项目切到「推进中」，它就会出现在这里。')}
          </EmptyState>
        )}
      </motion.div>
    </section>
  );
}
