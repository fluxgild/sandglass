import { CalendarMarkLink } from './CalendarMarkLink';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DndContext, useDraggable } from '@dnd-kit/core';
import { CircleAlert, Flag } from 'lucide-react';
import {
  calendarDate, calendarTaskPath,
  calendarMarks,
  clampSlotStart,
  DAY_MINUTES,
  layoutDayBlocks,
  plannedMinutes,
  scheduledAfterDue,
  SNAP_MINUTES,
  snapMinutes,
  taskSlot,
} from '../../domain/calendar';
import { liveTasks } from '../../domain/projectStatus';
import { scheduleAfterMove } from '../../domain/reschedule';
import type { Task } from '../../domain/types';
import { useSessionScroll } from '../../hooks/useSessionState';
import { PageStatus } from '../../components/PageHeaderSlots';
import { useSandglassStore } from '../../store/useSandglassStore';
import { getWeekDates, parseIsoDate, shiftIso, todayIso, weekdayShort } from '../../utils/date';
import { ScheduleToolbar } from './ScheduleToolbar';
import { dayLabel, hhmm, useScheduleDrag, type DragData, type Slot } from './useScheduleDrag';

import { t as _t } from '../../i18n';
const PH = 40; // 每小时多高
const BLOCK_TOP_INSET = 1; // 时间块和网格线之间的像素间距
const GUTTER = 48;
const SCROLL_TO_HOUR = 8; // 打开时从 8:00 看起
const VISIBLE_HOURS = 14; // 默认看到 8:00–22:00，上下滚能看全天
const UNTIMED_LIMIT = 3;
const COLS = `${GUTTER}px repeat(7, minmax(0, 1fr))`;

const lengthOf = (t: Task) => {
  const s = taskSlot(t);
  return s ? s.end - s.start : plannedMinutes(t);
};
const blockHeight = (minutes: number) => Math.max(7, (minutes / 60) * PH - 3);
const minutesNow = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};

function weekLabel(dates: string[], today: string) {
  const a = parseIsoDate(dates[0]);
  const b = parseIsoDate(dates[6]);
  const end = a.getMonth() === b.getMonth() ? _t('{0} 日', [b.getDate()]) : _t('{0} 月 {1} 日', [b.getMonth() + 1, b.getDate()]);
  return _t('{0} 月 {1} 日 – {2}{3}', [a.getMonth() + 1, a.getDate(), end, dates.includes(today) ? ' · 本周' : '']);
}

/** 日历 · 周：7 列时间网格，上面一条「未定时」。拖时间块改日期和时段，拖下边缘改结束时间（F6） */
export function WeekView({ tabs, panel, anchor, setAnchor, selectedDay, onPickDay }: {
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
  const updateTask = useSandglassStore((s) => s.updateTask);
  const showToast = useSandglassStore((s) => s.showToast);

  const today = todayIso();
  const dates = useMemo(() => getWeekDates(anchor), [anchor]);
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const days = useMemo(() => {
    const live = liveTasks(tasks, projects);
    return dates.map((date) => {
      const list = live.filter((t) => calendarDate(t) === date);
      const timed = list.flatMap((task) => {
        const slot = taskSlot(task);
        return slot ? [{ task, ...slot }] : [];
      });
      const untimed = list.filter((t) => !t.scheduledStart).sort((a, b) => Number(a.done) - Number(b.done));
      return { date, timed, untimed, layout: layoutDayBlocks(timed.map((b) => ({ id: b.task.id, start: b.start, end: b.end }))) };
    });
  }, [dates, projects, tasks]);
  const marks = useMemo(() => calendarMarks(projects, today), [projects, today]);
  const total = days.reduce((n, d) => n + d.timed.length + d.untimed.length, 0);

  const gridRef = useRef<HTMLDivElement>(null);
  const scrollRef = useSessionScroll('calendar.hours', SCROLL_TO_HOUR * PH - 8);
  const previewRef = useRef<HTMLDivElement>(null);
  const [resize, setResize] = useState<{ task: Task; date: string; y: number; start: number; from: number; end: number } | null>(null);
  const resizedAt = useRef(0);

  const drag = useScheduleDrag({
    locate: (x, y, m) => {
      const hits = document.elementsFromPoint(x, y);
      const cell = hits.find((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.drop === 'untimed');
      if (cell?.dataset.date) return { date: cell.dataset.date, start: null };
      const grid = gridRef.current;
      if (!grid || !hits.includes(grid)) return null;
      const r = grid.getBoundingClientRect();
      const col = Math.min(6, Math.max(0, Math.floor((x - r.left) / (r.width / 7))));
      // 时间块跟着按住的位置走；从「未定时」拖进来的，块顶对着指针
      const top = y - r.top - (m.from.start === null ? 0 : m.grabY + BLOCK_TOP_INSET);
      const minutes = (top / PH) * 60;
      if (m.from.start !== null && Math.abs(minutes - m.from.start) < SNAP_MINUTES / 2) return { date: dates[col], start: m.from.start };
      return { date: dates[col], start: clampSlotStart(snapMinutes(minutes), lengthOf(m.task)) };
    },
    step: (slot, key, m) => {
      if (key === 'ArrowLeft' || key === 'ArrowRight') return { ...slot, date: shiftIso(slot.date, key === 'ArrowLeft' ? -1 : 1) };
      if ((key === 'ArrowUp' || key === 'ArrowDown') && slot.start !== null) {
        const down = key === 'ArrowDown';
        const start = clampSlotStart(slot.start + (down ? SNAP_MINUTES : -SNAP_MINUTES), lengthOf(m.task));
        return { ...slot, start: down ? Math.max(slot.start, start) : start };
      }
      return null;
    },
    toMove: (slot) => (slot.start === null ? { kind: 'untimed', date: slot.date } : { kind: 'slot', date: slot.date, start: slot.start }),
    follow: (date) => {
      if (!dates.includes(date)) setAnchor(date);
    },
    flip: (dir) => setAnchor(shiftIso(dates[0], dir * 7)),
  });
  const { moving, target } = drag;
  const movingId = moving?.task.id;
  const targetCol = target ? dates.indexOf(target.date) : -1;
  const timedTarget = target && target.start !== null && targetCol >= 0 ? { ...target, start: target.start } : null;

  const previewSlot = moving && timedTarget ? taskSlot({
    ...moving.task, ...scheduleAfterMove(moving.task, { kind: 'slot', date: timedTarget.date, start: timedTarget.start }),
  }) : null;

  useEffect(() => {
    if (moving?.via === 'keyboard') previewRef.current?.scrollIntoView({ block: 'nearest' });
  }, [moving, target]);

  const open = (t: Task) => {
    if (drag.justDropped() || Date.now() - resizedAt.current < 300) return;
    openTaskDialog({ taskId: t.id });
  };
  const keyDown = (e: React.KeyboardEvent, t: Task, from: Slot) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      openTaskDialog({ taskId: t.id });
    } else if (e.key === ' ' && !t.done) {
      e.preventDefault();
      drag.pickUp(t, from);
    }
  };

  const resizeMove = (e: React.PointerEvent) => {
    if (!resize) return;
    const dy = ((e.clientY - resize.y) / PH) * 60;
    // 纵向位移未超过吸附阈值时保留原结束时间，避免横向轻触就改写时间
    const end = Math.abs(dy) < SNAP_MINUTES / 2
      ? resize.from
      : Math.min(DAY_MINUTES - 1, Math.max(resize.start + SNAP_MINUTES, snapMinutes(resize.from + dy)));
    if (end !== resize.end) setResize({ ...resize, end });
  };
  const resizeEnd = () => {
    if (!resize) return;
    setResize(null);
    resizedAt.current = Date.now();
    if (resize.end === resize.from) return;
    void updateTask(resize.task.id, scheduleAfterMove(resize.task, { kind: 'end', end: resize.end }));
    showToast(_t('「{0}」改到 {1} {2}–{3}', [resize.task.title, dayLabel(resize.date), hhmm(resize.start), hhmm(resize.end)]));
  };

  const hourLabels = Array.from({ length: 23 }, (_, i) => i + 1).filter((h) => !timedTarget || Math.abs(h * 60 - timedTarget.start) > 12);

  return (
    <DndContext {...drag.dnd}>
      <PageStatus>{_t('{0} → {1} · {2}排了 {3} 项', [dates[0].slice(5), dates[6].slice(5), dates.includes(today) ? '本周' : '', total])}</PageStatus>
      <ScheduleToolbar
        unit="week"
        label={weekLabel(dates, today)}
        flipDir={drag.flipDir}
        onFlip={(dir) => setAnchor(shiftIso(dates[0], dir * 7))}
        onToday={() => setAnchor(today)}
        tabs={tabs}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3">
        <div className="col-start-1 row-start-1 min-w-0 overflow-x-auto"><div className="min-w-[550px]">
        <div
          className="w-full min-w-0 flex-1 overflow-hidden rounded-[var(--radius-lg)]"
          style={{ background: 'var(--bg-surface)', border: '1px solid var(--hairline-strong)', boxShadow: 'var(--shadow-card)' }}
        >
          {/* 表头：点日期在右边打开那天的安排 */}
          <div className="grid" style={{ gridTemplateColumns: COLS, borderBottom: '1px solid var(--hairline)' }}>
            <div />
            {dates.map((date, i) => {
              const isToday = date === today;
              return (
                <button
                  key={date}
                  type="button"
                  onClick={() => onPickDay(selectedDay === date ? null : date)}
                  id={'calendar-date-' + date} aria-pressed={selectedDay === date}
                  aria-label={_t('{0}，查看这天的安排', [dayLabel(date)])}
                  className="flex min-w-0 items-center gap-1 px-1.5 py-2 text-left text-[11px] @min-[780px]:text-xs hover:bg-[var(--bg-hover)]"
                  style={{
                    borderLeft: '1px solid var(--hairline)',
                    background: isToday ? 'var(--accent-soft)' : selectedDay === date ? 'var(--bg-elevated)' : undefined,
                    color: isToday || targetCol === i ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                    fontWeight: isToday || targetCol === i || selectedDay === date ? 700 : 500,
                    boxShadow: targetCol === i || selectedDay === date ? 'inset 0 -2px 0 var(--accent)' : undefined,
                  }}
                >
                  <span className="truncate">{weekdayShort(date)} <span className="font-mono-num">{date.slice(5).replace('-', '/')}</span></span>
                  {moving?.task.dueDate === date && (
                    <span
                      className="inline-flex shrink-0 items-center gap-0.5 rounded-[var(--radius-sm)] px-1 text-[10.5px] font-semibold"
                      style={{ background: 'var(--badge-bg)', color: 'var(--ink-secondary)' }}
                    >
                      <Flag size={10} />{_t('截止')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {dates.some((date) => marks.has(date)) && (
            <div className="grid border-b border-[var(--hairline)] bg-[var(--bg-elevated)]" style={{ gridTemplateColumns: COLS }}>
              <div className="px-1 py-1.5 text-right text-[10.5px] text-[var(--ink-muted)]">{_t('节点')}</div>
              {dates.map((date) => {
                const events = marks.get(date) ?? [];
                return <div key={date} className="min-w-0 border-l border-[var(--hairline)] p-1">
                  {events.slice(0, 2).map((mark) => <CalendarMarkLink key={mark.projectId + ':' + mark.kind + ':' + mark.id}
                    mark={mark} project={projectById.get(mark.projectId)!} onPhase={(p, m) => onPickDay(date, p, m)} />)}
                  {events.length > 2 && <button type="button" onClick={() => onPickDay(date)} className="sg-link text-[11px]">{_t('另 {0} 项', [events.length - 2])}</button>}
                </div>;
              })}
            </div>
          )}

          {/* 未定时：拖进网格定时段，拖回来取消时段 */}
          <div className="grid" style={{ gridTemplateColumns: COLS, borderBottom: '1px solid var(--hairline-strong)' }}>
            <div className="px-1 py-1.5 text-right text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>{_t('未定时')}</div>
            {days.map(({ date, untimed }) => {
              const drop = target?.start === null && target.date === date;
              const shown = drag.visibleTasks(untimed, date, UNTIMED_LIMIT);
              return (
                <div
                  key={date}
                  data-drop="untimed"
                  data-date={date}
                  className="flex min-h-14 min-w-0 flex-col gap-1 p-1"
                  style={{
                    borderLeft: '1px solid var(--hairline)',
                    background: drop ? 'color-mix(in srgb, var(--accent) 8%, var(--bg-surface))' : date === today ? 'var(--accent-soft)' : undefined,
                    outline: drop ? '1.5px dashed var(--accent)' : undefined,
                    outlineOffset: -3,
                  }}
                >
                  {shown.map((t) => (
                    <UntimedChip
                      key={t.id}
                      task={t}
                      date={date}
                      color={projectById.get(t.projectId ?? '')?.color ?? 'var(--accent)'}
                      ghost={movingId === t.id}
                      onOpen={() => open(t)}
                      onKeyDown={(e) => keyDown(e, t, { date, start: null })}
                    />
                  ))}
                  {untimed.length > UNTIMED_LIMIT && (
                    <button
                      type="button"
                      onClick={() => onPickDay(date)}
                      title={_t('在右边看这天的全部安排')}
                      className="self-start rounded-[var(--radius-sm)] px-0.5 text-left text-[11px] hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      +{untimed.length - UNTIMED_LIMIT}
                    </button>
                  )}
                  {drop && moving && (
                    <>
                      <ChipFace task={moving.task} color={projectById.get(moving.task.projectId ?? '')?.color ?? 'var(--accent)'} lifted late={scheduledAfterDue(moving.task, date)} />
                      {moving.from.start !== null && <span className="text-center text-[10.5px]" style={{ color: 'var(--accent-ink)' }}>{_t('放这里取消时段')}</span>}
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {/* 时间网格 */}
          <div ref={scrollRef} className="overflow-y-auto" style={{ maxHeight: VISIBLE_HOURS * PH }}>
            <div className="relative grid" style={{ gridTemplateColumns: `${GUTTER}px minmax(0, 1fr)`, height: 24 * PH }}>
              <div className="relative">
                {hourLabels.map((h) => (
                  <span key={h} className="font-mono-num absolute right-1.5 text-[10px]" style={{ top: h * PH - 7, color: 'var(--ink-muted)' }}>
                    {h}:00
                  </span>
                ))}
                {timedTarget && (
                  <span
                    className="font-mono-num absolute right-1 z-10 rounded-[var(--radius-sm)] px-1 text-[10px] font-semibold"
                    style={{ top: (timedTarget.start / 60) * PH - 7, background: 'var(--accent)', color: 'var(--on-accent)' }}
                  >
                    {hhmm(timedTarget.start)}
                  </span>
                )}
              </div>
              <div ref={gridRef} className="relative grid grid-cols-7">
                {days.map(({ date, timed, layout }, i) => (
                  <div
                    key={date}
                    className="relative"
                    style={{
                      borderLeft: '1px solid var(--hairline)',
                      backgroundColor: targetCol === i && timedTarget
                        ? 'color-mix(in srgb, var(--accent) 7%, transparent)'
                        : date === today ? 'color-mix(in srgb, var(--accent) 5%, transparent)' : undefined,
                      backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${PH - 1}px, var(--hairline) ${PH - 1}px ${PH}px)`,
                    }}
                  >
                    {timed.map(({ task, start, end }) => {
                      const lane = layout.get(task.id) ?? { col: 0, cols: 1 };
                      const resizing = resize?.task.id === task.id;
                      return (
                        <WeekBlock
                          key={task.id}
                          task={task}
                          date={date}
                          start={start}
                          end={resizing ? resize.end : end}
                          lane={lane}
                          color={projectById.get(task.projectId ?? '')?.color ?? 'var(--accent)'}
                          ghost={movingId === task.id}
                          resizing={resizing}
                          onOpen={() => open(task)}
                          onKeyDown={(e) => keyDown(e, task, { date, start })}
                          resizeHandlers={{
                            onPointerDown: (e) => {
                              e.stopPropagation();
                              e.currentTarget.setPointerCapture(e.pointerId);
                              setResize({ task, date, y: e.clientY, start, from: end, end });
                            },
                            onPointerMove: resizeMove,
                            onPointerUp: resizeEnd,
                            onPointerCancel: () => setResize(null),
                            onClick: (e) => e.stopPropagation(),
                          }}
                        />
                      );
                    })}
                    {date === today && (
                      <div className="pointer-events-none absolute inset-x-0 z-10 h-[1.5px]" style={{ top: (minutesNow() / 60) * PH, background: 'var(--accent)' }} />
                    )}
                    {timedTarget && previewSlot && targetCol === i && moving && (
                      <>
                        <div className="pointer-events-none absolute inset-x-0 z-10 border-t-[1.5px] border-dashed" style={{ top: (timedTarget.start / 60) * PH, borderColor: 'var(--accent)' }} />
                        <div
                          ref={previewRef}
                          className="pointer-events-none absolute left-[3px] right-[3px] z-20"
                          style={{ top: (timedTarget.start / 60) * PH + BLOCK_TOP_INSET, height: blockHeight(previewSlot.end - previewSlot.start) }}
                        >
                          <BlockFace
                            task={moving.task}
                            label={`${weekdayShort(date)} ${hhmm(timedTarget.start)}–${hhmm(previewSlot.end)}`}
                            height={blockHeight(previewSlot.end - previewSlot.start)}
                            color={projectById.get(moving.task.projectId ?? '')?.color ?? 'var(--accent)'}
                            late={scheduledAfterDue(moving.task, date)}
                            lifted
                          />
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
        </div></div>
        {panel}
      </div>
      <div aria-live="polite" className="sr-only">{drag.live}</div>
    </DndContext>
  );
}

/** 时间块的样子：网格里的块、拖着的预览共用 */
function BlockFace({ task, label, height, color, late, lifted, ghost, resizing }: {
  task: Task;
  label: string;
  height: number;
  color: string;
  late: boolean;
  lifted?: boolean;
  ghost?: boolean;
  resizing?: boolean;
}) {
  const accent = lifted || resizing;
  return (
    <div
      className="h-full overflow-hidden rounded-[var(--radius-sm)] px-1.5 py-1 text-[11px] leading-[1.35]"
      style={ghost
        ? { border: '1.5px dashed var(--hairline-strong)', color: 'var(--ink-muted)' }
        : {
            background: 'var(--bg-surface)',
            border: `1px solid color-mix(in srgb, ${color} 35%, transparent)`,
            borderLeft: `2.5px solid ${color}`,
            boxShadow: lifted ? 'var(--shadow-float)' : 'var(--shadow-btn)',
            outline: accent ? '1.5px solid var(--accent)' : undefined,
            opacity: task.done ? 0.5 : 1,
          }}
    >
      {height < 34 ? (
        <div className="truncate">
          <span className="font-mono-num mr-1 text-[10px]" style={{ color: accent ? 'var(--accent-ink)' : 'var(--ink-muted)', fontWeight: accent ? 700 : 400 }}>{label}</span>
          <span className={task.done ? 'line-through' : ''}>{task.title}</span>
        </div>
      ) : (
        <>
          <div className="font-mono-num truncate text-[10px]" style={{ color: accent ? 'var(--accent-ink)' : 'var(--ink-muted)', fontWeight: accent ? 700 : 400 }}>{label}</div>
          <div className={`break-words ${task.done ? 'line-through' : ''}`} style={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: Math.max(1, Math.floor((height - 26 - (late ? 18 : 0)) / 15)), overflow: 'hidden' }}>
            {task.title}
          </div>
        </>
      )}
      {late && height >= 34 && (
        <span className="mt-0.5 inline-flex rounded-[var(--radius-sm)] px-1 text-[10px] font-semibold" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
          {_t('晚于截止')} {task.dueDate?.slice(5)}
        </span>
      )}
    </div>
  );
}

function WeekBlock({ task, date, start, end, lane, color, ghost, resizing, onOpen, onKeyDown, resizeHandlers }: {
  task: Task;
  date: string;
  start: number;
  end: number;
  lane: { col: number; cols: number };
  color: string;
  ghost: boolean;
  resizing: boolean;
  onOpen: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  resizeHandlers: React.HTMLAttributes<HTMLSpanElement>;
}) {
  const path = useSandglassStore((s) => calendarTaskPath(task, s.projects.find((p) => p.id === task.projectId)));
  const { attributes, listeners, setNodeRef } = useDraggable({ id: task.id, data: { task, from: { date, start } } satisfies DragData, disabled: task.done });
  const height = blockHeight(end - start);
  const late = scheduledAfterDue(task, date);
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      data-drag-item
      title={path}
      aria-label={`${task.title}，${dayLabel(date)} ${hhmm(start)}–${hhmm(end)}${late ? _t('，晚于截止') : ''}`}
      onClick={onOpen}
      id={'calendar-task-' + task.id}
      onKeyDown={onKeyDown}
      className="group absolute rounded-[var(--radius-sm)] outline-none focus-visible:shadow-[0_0_0_2px_var(--bg-surface),0_0_0_3.5px_var(--accent)]"
      style={{
        top: (start / 60) * PH + BLOCK_TOP_INSET,
        height,
        left: `calc(${(lane.col / lane.cols) * 100}% + 3px)`,
        width: `calc(${100 / lane.cols}% - 6px)`,
        cursor: task.done ? 'pointer' : 'grab',
        zIndex: resizing ? 20 : undefined,
      }}
    >
      <BlockFace
        task={task}
        label={`${hhmm(start)}–${hhmm(end)}`}
        height={height}
        color={color}
        late={late}
        ghost={ghost}
        resizing={resizing}
      />
      {!task.done && !ghost && start < DAY_MINUTES - 1 && (
        <span {...resizeHandlers} aria-hidden className="absolute inset-x-0 bottom-0 flex h-2 max-h-[45%] cursor-ns-resize items-end justify-center pb-0.5">
          <span
            className={`h-[3px] w-5 rounded-full ${resizing ? '' : 'opacity-0 group-hover:opacity-100'}`}
            style={{ background: resizing ? 'var(--accent)' : 'var(--hairline-strong)' }}
          />
        </span>
      )}
      {resizing && (
        <span className="pointer-events-none absolute -bottom-5 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-[var(--radius-sm)] px-1.5 text-[10px] font-semibold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
          {_t('共')} {formatLength(end - start)}
        </span>
      )}
    </div>
  );
}

const formatLength = (minutes: number) =>
  minutes < 60 ? _t('{0} 分钟', [minutes]) : minutes % 60 ? _t('{0} 小时 {1} 分', [Math.floor(minutes / 60), minutes % 60]) : _t('{0} 小时', [minutes / 60]);

/** 「未定时」里的一项：拖进网格定时段 */
function ChipFace({ task, color, late, lifted, ghost }: { task: Task; color: string; late: boolean; lifted?: boolean; ghost?: boolean }) {
  return (
    <span
      className="flex min-w-0 items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[11px]"
      style={ghost
        ? { border: '1.5px dashed var(--hairline-strong)', color: 'var(--ink-muted)' }
        : {
            background: 'var(--bg-surface)',
            border: '1px solid var(--hairline)',
            borderLeft: `2.5px solid ${color}`,
            boxShadow: lifted ? 'var(--shadow-float)' : undefined,
            outline: lifted ? '1.5px solid var(--accent)' : undefined,
            opacity: task.done ? 0.5 : 1,
          }}
    >
      {!task.scheduledDate && <Flag size={9} className="shrink-0" style={{ color: 'var(--ink-muted)' }} aria-label={_t('只有截止日')} />}
      <span className={`truncate ${task.done ? 'line-through' : ''}`}>{task.title}</span>
      {late && <CircleAlert size={10} className="shrink-0" style={{ color: 'var(--danger)' }} aria-label={_t('晚于截止')} />}
    </span>
  );
}

function UntimedChip({ task, date, color, ghost, onOpen, onKeyDown }: {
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
      aria-label={_t('{0}，{1} 未定时{2}', [task.title, dayLabel(date), late ? '，晚于截止' : ''])}
      onClick={onOpen}
      id={'calendar-task-' + task.id}
      onKeyDown={onKeyDown}
      className="min-w-0 rounded-[var(--radius-sm)] outline-none focus-visible:shadow-[0_0_0_2px_var(--bg-surface),0_0_0_3.5px_var(--accent)]"
      style={{ cursor: task.done ? 'pointer' : 'grab' }}
    >
      <ChipFace task={task} color={color} late={late} ghost={ghost} />
    </div>
  );
}
