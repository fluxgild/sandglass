import { CalendarMarkLink } from './CalendarMarkLink';
import { useMemo, type ReactNode } from 'react';
import { DndContext, useDraggable } from '@dnd-kit/core';
import { CircleAlert, Flag } from 'lucide-react';
import { calendarDate, calendarTaskPath, calendarMarks, scheduledAfterDue, taskSlot } from '../../domain/calendar';
import { liveTasks } from '../../domain/projectStatus';
import type { Task } from '../../domain/types';
import { PageStatus } from '../../components/PageHeaderSlots';
import { useSandglassStore } from '../../store/useSandglassStore';
import { getMonthGrid, parseIsoDate, shiftIso, shiftMonthIso, todayIso } from '../../utils/date';
import { ScheduleToolbar } from './ScheduleToolbar';
import { dayLabel, hhmm, useScheduleDrag, type DragData } from './useScheduleDrag';

import { t as _t } from '../../i18n';
import { live } from '../../i18n/live';
const CELLS = 42; // 固定 6 周，翻页时高度不跳
const WEEKDAYS = live(() => ['一', '二', '三', '四', '五', '六', '日'].map((d) => _t(d)));

const startOf = (t: Task) => taskSlot(t)?.start ?? Infinity;

/** 日历 · 月：6 × 7 日格，每格列当天排的任务；拖到另一天只改日期、保留时段（F6） */
export function MonthView({ tabs, panel, anchor, setAnchor, selectedDay, onPickDay }: {
  tabs: ReactNode;
  panel: ReactNode;
  anchor: string;
  setAnchor: (date: string) => void;
  selectedDay: string | null;
  onPickDay: (date: string | null, projectId?: string, phaseId?: string) => void;
}) {
  const tasks = useSandglassStore((s) => s.tasks);
  const projects = useSandglassStore((s) => s.projects);
  const openTaskDialog = useSandglassStore((s) => s.openTaskDialog);

  const today = todayIso();
  const month = parseIsoDate(anchor);
  const cells = useMemo(() => {
    const grid = getMonthGrid(anchor);
    const last = grid[grid.length - 1].date;
    return [...grid, ...Array.from({ length: CELLS - grid.length }, (_, i) => ({ date: shiftIso(last, i + 1), inMonth: false }))];
  }, [anchor]);
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const marks = useMemo(() => calendarMarks(projects, today), [projects, today]);
  const byDate = useMemo(() => {
    const out = new Map<string, Task[]>();
    for (const t of liveTasks(tasks, projects)) {
      const date = calendarDate(t);
      if (date) out.set(date, [...(out.get(date) ?? []), t]);
    }
    for (const list of out.values()) list.sort((a, b) => Number(a.done) - Number(b.done) || startOf(a) - startOf(b));
    return out;
  }, [projects, tasks]);
  const inMonthCount = cells.reduce((n, c) => n + (c.inMonth ? byDate.get(c.date)?.length ?? 0 : 0), 0);

  const visible = (date: string) => date >= cells[0].date && date <= cells[CELLS - 1].date;
  const drag = useScheduleDrag({
    locate: (x, y) => {
      const cell = document.elementsFromPoint(x, y).find((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.drop === 'day');
      return cell?.dataset.date ? { date: cell.dataset.date, start: null } : null;
    },
    step: (slot, key) => {
      const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[key];
      return delta ? { ...slot, date: shiftIso(slot.date, delta) } : null;
    },
    toMove: (slot) => ({ kind: 'day', date: slot.date }),
    follow: (date) => {
      if (!visible(date)) setAnchor(date);
    },
    flip: (dir) => setAnchor(shiftMonthIso(`${anchor.slice(0, 7)}-01`, dir)),
  });
  const { moving, target } = drag;

  const open = (t: Task) => {
    if (!drag.justDropped()) openTaskDialog({ taskId: t.id });
  };

  return (
    <DndContext {...drag.dnd}>
      <PageStatus>{_t('{0} 年 {1} 月 · 排了 {2} 项', [month.getFullYear(), month.getMonth() + 1, inMonthCount])}</PageStatus>
      <ScheduleToolbar
        unit="month"
        label={_t('{0} 年 {1} 月', [month.getFullYear(), month.getMonth() + 1])}
        flipDir={drag.flipDir}
        onFlip={(dir) => setAnchor(shiftMonthIso(`${anchor.slice(0, 7)}-01`, dir))}
        onToday={() => setAnchor(today)}
        tabs={tabs}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3">
        <div className="col-start-1 row-start-1 min-w-0 overflow-x-auto"><div className="min-w-[550px]">
        <div
          className="w-full min-w-0 flex-1 rounded-[var(--radius-lg)] p-2.5"
          style={{ background: 'var(--bg-surface)', border: '1px solid var(--hairline-strong)', boxShadow: 'var(--shadow-card)' }}
        >
          <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
            {WEEKDAYS.map((d) => <span key={d} className="pl-1">{d}</span>)}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {cells.map(({ date, inMonth }) => {
              const list = byDate.get(date) ?? [];
              const dayMarks = marks.get(date) ?? [];
              const room = dayMarks.length ? 2 : 3;
              const shown = drag.visibleTasks(list, date, room);
              const more = list.length - shown.length + Math.max(0, dayMarks.length - 1);
              const isToday = date === today;
              const isTarget = moving && target?.date === date;
              const d = parseIsoDate(date);
              return (
                <div
                  key={date}
                  data-drop="day"
                  data-date={date}
                  className="relative flex h-[6.5rem] min-w-0 flex-col overflow-hidden rounded-[var(--radius-md)] px-1.5 pb-1 pt-1"
                  style={{
                    background: isTarget ? 'color-mix(in srgb, var(--accent) 8%, var(--bg-surface))' : inMonth ? 'var(--bg-surface)' : 'transparent',
                    border: isToday ? '1.5px solid var(--accent)' : inMonth ? '1px solid var(--hairline)' : '1px dashed var(--hairline-strong)',
                    outline: isTarget ? '1.5px dashed var(--accent)' : selectedDay === date ? '2px solid var(--accent)' : undefined,
                    outlineOffset: -1,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onPickDay(selectedDay === date ? null : date)}
                    id={'calendar-date-' + date} aria-pressed={selectedDay === date}
                    aria-label={_t('{0}，查看这天的安排', [dayLabel(date)])}
                    className="flex items-center justify-between rounded-[var(--radius-sm)] px-0.5 text-xs font-semibold hover:bg-[var(--bg-hover)]"
                    style={{
                      color: isToday ? 'var(--accent-ink)' : inMonth ? 'var(--ink-primary)' : 'var(--ink-muted)',
                      background: selectedDay === date ? 'var(--bg-elevated)' : undefined,
                    }}
                  >
                    <span className="font-mono-num">{!inMonth && d.getDate() === 1 ? _t('{0} 月 1 日', [d.getMonth() + 1]) : d.getDate()}</span>
                    {isToday && <span className="text-[10px] font-medium">{_t('今天')}</span>}
                    {moving?.task.dueDate === date && (
                      <span className="inline-flex items-center gap-0.5 text-[10px]" style={{ color: 'var(--ink-secondary)' }}><Flag size={9} />{_t('截止')}</span>
                    )}
                  </button>
                  {dayMarks[0] && (
                    <CalendarMarkLink mark={dayMarks[0]} project={projectById.get(dayMarks[0].projectId)!} onPhase={(p, m) => onPickDay(date, p, m)} />
                  )}
                  {shown.map((t) => (
                    <MonthChip
                      key={t.id}
                      task={t}
                      date={date}
                      color={projectById.get(t.projectId ?? '')?.color ?? 'var(--accent)'}
                      ghost={moving?.task.id === t.id}
                      onOpen={() => open(t)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          openTaskDialog({ taskId: t.id });
                        } else if (e.key === ' ' && !t.done) {
                          e.preventDefault();
                          drag.pickUp(t, { date, start: null });
                        }
                      }}
                    />
                  ))}
                  {more > 0 && (
                    <button
                      type="button"
                      onClick={() => onPickDay(date)}
                      title={_t('查看{0}的其余 {1} 项', [dayLabel(date), more])}
                      className="mt-0.5 self-start rounded-[var(--radius-sm)] px-1 text-[10.5px] font-medium hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      +{more}
                    </button>
                  )}
                  {isTarget && (
                    <div className="pointer-events-none absolute inset-x-1 bottom-1 z-10">
                      <ChipFace task={moving.task} color={projectById.get(moving.task.projectId ?? '')?.color ?? 'var(--accent)'} late={scheduledAfterDue(moving.task, date)} lifted />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        </div></div>
        {panel}
      </div>
      <div aria-live="polite" className="sr-only">{drag.live}</div>
    </DndContext>
  );
}

function ChipFace({ task, color, late, lifted, ghost }: { task: Task; color: string; late: boolean; lifted?: boolean; ghost?: boolean }) {
  const slot = taskSlot(task);
  return (
    <span
      className="flex min-w-0 items-center gap-1 rounded-[var(--radius-sm)] px-0.5 text-[11px]"
      style={{
        background: lifted ? 'var(--bg-surface)' : undefined,
        boxShadow: lifted ? 'var(--shadow-float)' : undefined,
        outline: lifted ? '1.5px solid var(--accent)' : ghost ? '1.5px dashed var(--hairline-strong)' : undefined,
        padding: lifted ? '2px 6px' : undefined,
        color: ghost ? 'var(--ink-muted)' : undefined,
        opacity: task.done ? 0.45 : 1,
      }}
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-[var(--radius-dot)]" style={{ background: color }} />
      {!task.scheduledDate && <Flag size={9} className="shrink-0" style={{ color: 'var(--ink-muted)' }} aria-label={_t('只有截止日')} />}
      {slot && <span className="font-mono-num shrink-0 text-[10px]" style={{ color: 'var(--ink-muted)' }}>{hhmm(slot.start)}</span>}
      <span className={`truncate ${task.done ? 'line-through' : ''}`}>{task.title}</span>
      {late && <CircleAlert size={10} className="shrink-0" style={{ color: 'var(--danger)' }} aria-label={_t('晚于截止 {0}', [task.dueDate?.slice(5)])} />}
    </span>
  );
}

function MonthChip({ task, date, color, ghost, onOpen, onKeyDown }: {
  task: Task;
  date: string;
  color: string;
  ghost: boolean;
  onOpen: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
}) {
  const path = useSandglassStore((s) => calendarTaskPath(task, s.projects.find((p) => p.id === task.projectId)));
  const { attributes, listeners, setNodeRef } = useDraggable({ id: task.id, data: { task, from: { date, start: null } } satisfies DragData, disabled: task.done });
  const late = scheduledAfterDue(task, date);
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      data-drag-item
      title={path}
      aria-label={`${task.title}，${dayLabel(date)}${late ? _t('，晚于截止') : ''}`}
      onClick={onOpen}
      id={'calendar-task-' + task.id}
      onKeyDown={onKeyDown}
      className="mt-0.5 min-w-0 rounded-[var(--radius-sm)] outline-none hover:bg-[var(--bg-hover)] focus-visible:shadow-[0_0_0_1.5px_var(--accent)]"
      style={{ cursor: task.done ? 'pointer' : 'grab' }}
    >
      <ChipFace task={task} color={color} late={late} ghost={ghost} />
    </div>
  );
}
