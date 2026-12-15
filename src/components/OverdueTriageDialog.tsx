import { useMemo, useState } from 'react';
import { CalendarDays, Check, X } from 'lucide-react';
import { DatePickButton } from './DateField';
import { TriageTaskRow } from './TriageTaskRow';
import { Dialog } from './Dialog';
import { isOverdue, liveTasks } from '../domain/projectStatus';
import type { Task } from '../domain/types';
import { useSandglassStore } from '../store/useSandglassStore';
import { daysFromToday, getWeekDates, shiftIso, todayIso } from '../utils/date';

import { t as _t } from '../i18n';
const PAGE_SIZE = 50;

/** 逾期整理：一次把逾期的任务改到今天 / 明天 / 下周一 / 某天，或去掉截止日、直接完成 */
export function OverdueTriageDialog() {
  const open = useSandglassStore((s) => s.triageOpen);
  const taskDialogOpen = useSandglassStore((s) => s.taskDialog.open);
  const setOpen = useSandglassStore((s) => s.setTriageOpen);
  const tasks = useSandglassStore((s) => s.tasks);
  const projects = useSandglassStore((s) => s.projects);
  const rescheduleTasks = useSandglassStore((s) => s.rescheduleTasks);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  const today = todayIso();
  // 按项目分组，组内最早逾期的在前；没有项目的放最后
  const triage = useMemo(() => {
    if (!open || taskDialogOpen) return null;
    const byProject = new Map<string | null, Task[]>();
    for (const task of liveTasks(tasks, projects)) {
      if (!isOverdue(task, today)) continue;
      const group = byProject.get(task.projectId);
      if (group) group.push(task);
      else byProject.set(task.projectId, [task]);
    }
    const groups = [...projects, null].flatMap((project) => {
      const group = byProject.get(project?.id ?? null);
      if (!group) return [];
      group.sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
      return [{ project, tasks: group }];
    });
    return { groups, allIds: groups.flatMap((group) => group.tasks.map((task) => task.id)) };
  }, [open, taskDialogOpen, projects, tasks, today]);

  // 任务编辑打开时立即收起整理弹窗，关闭编辑后继续整理。
  if (taskDialogOpen) return null;

  const allIds = triage?.allIds ?? [];
  const visibleGroups = [];
  let remaining = visibleLimit;
  for (const group of triage?.groups ?? []) {
    if (remaining <= 0) break;
    visibleGroups.push({ ...group, visibleTasks: group.tasks.slice(0, remaining) });
    remaining -= group.tasks.length;
  }
  const targets = {
    today,
    tomorrow: shiftIso(today, 1),
    nextMonday: getWeekDates(shiftIso(today, 7))[0],
  };

  const close = () => {
    setVisibleLimit(PAGE_SIZE);
    setOpen(false);
  };

  const move = (ids: string[], due: string | null) => {
    void rescheduleTasks(ids, due);
  };

  const quick = 'rounded-[var(--radius-sm)] px-2 py-0.5 text-[11px] font-medium hover:bg-[var(--bg-hover)]';

  return (
    <Dialog open={open} onClose={close} size="lg" ariaLabel={_t('整理逾期任务')}>
      <div className="flex max-h-[78vh] flex-col">
        <div className="flex items-start justify-between gap-3 px-6 pb-3 pt-5" style={{ borderBottom: '1px solid var(--hairline)' }}>
          <div>
            <div className="text-sm font-semibold">{_t('整理逾期任务')} {allIds.length > 0 && <span className="font-mono-num" style={{ color: 'var(--danger)' }}>{allIds.length}</span>}</div>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
              {_t('每一项决定一下：今天做、改到哪天、去掉截止日，或者其实已经做完了。')}
            </p>
          </div>
          <button type="button" onClick={close} aria-label={_t('关闭弹窗')}>
            <X size={16} />
          </button>
        </div>

        {allIds.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 px-6 py-2.5 text-xs" style={{ borderBottom: '1px solid var(--hairline)', background: 'var(--bg-elevated)' }}>
            <span style={{ color: 'var(--ink-muted)' }}>全部 {allIds.length} {_t('项改到')}</span>
            <button type="button" className={quick} style={{ background: 'var(--badge-bg)' }} onClick={() => move(allIds, targets.today)}>今天</button>
            <button type="button" className={quick} style={{ background: 'var(--badge-bg)' }} onClick={() => move(allIds, targets.tomorrow)}>明天</button>
            <button type="button" className={quick} style={{ background: 'var(--badge-bg)' }} onClick={() => move(allIds, targets.nextMonday)}>{_t('下周一')}</button>
            <DatePickButton label={_t('全部改到某天')} min={today} onPick={(d) => move(allIds, d)} className={`${quick} flex items-center gap-1 bg-[var(--badge-bg)]`}>
              <CalendarDays size={11} aria-hidden="true" />
              {_t('某天')}
            </DatePickButton>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-3">
          {allIds.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center text-xs" style={{ color: 'var(--ink-muted)' }}>
              <Check size={20} style={{ color: 'var(--success)' }} />
              {_t('没有逾期的任务了。')}
              <button type="button" onClick={close} className="px-btn-primary rounded-[var(--radius-sm)] px-4 py-1.5 font-semibold text-[var(--on-accent)]" style={{ background: 'var(--accent)' }}>
                {_t('好')}
              </button>
            </div>
          ) : (
            visibleGroups.map((g) => (
              <div key={g.project?.id ?? 'none'} className="mb-4">
                <div className="sg-label mb-1 flex items-center gap-1.5">
                  {g.project && <span className="h-2 w-2 rounded-[var(--radius-dot)]" style={{ background: g.project.color }} />}
                  <span className="truncate">{g.project?.title ?? _t('无项目')}</span>
                  <span className="font-mono-num">{g.tasks.length}</span>
                </div>
                {g.visibleTasks.map((t) => (
                  <TriageTaskRow key={t.id} task={t} reason={_t('逾期 {0} 天', [-daysFromToday(t.dueDate!, today)])} overdue>
                      <button type="button" className={quick} onClick={() => move([t.id], targets.today)}>今天</button>
                      <button type="button" className={quick} onClick={() => move([t.id], targets.tomorrow)}>明天</button>
                      <button type="button" className={quick} onClick={() => move([t.id], targets.nextMonday)}>{_t('下周一')}</button>
                      <DatePickButton label={_t('改到某天：{0}', [t.title])} min={today} onPick={(d) => move([t.id], d)} className={quick}>
                        <CalendarDays size={12} aria-hidden="true" />
                      </DatePickButton>
                      <button type="button" className={quick} style={{ color: 'var(--ink-muted)' }} onClick={() => move([t.id], null)} title={t.scheduledDate === today ? _t('去掉截止日，保留今天的排期') : _t('去掉截止日，它就离开「今天要做」')}>
                        {_t('去掉截止')}
                      </button>
                  </TriageTaskRow>
                ))}
              </div>
            ))
          )}
          {allIds.length > visibleLimit && (
            <button
              type="button"
              className="px-btn w-full rounded-[var(--radius-sm)] px-3 py-1.5 text-xs font-medium"
              style={{ background: 'var(--badge-bg)', color: 'var(--ink-secondary)' }}
              onClick={() => setVisibleLimit((limit) => limit + PAGE_SIZE)}
            >
              {_t('显示更多（剩余')} {allIds.length - visibleLimit} {_t('项）')}
            </button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
