import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PointerSensor, useSensor, useSensors, type DragStartEvent, type PointerSensorOptions, type SensorProps } from '@dnd-kit/core';
import { DAY_MINUTES, taskSlot, toHHMM } from '../../domain/calendar';
import { scheduleAfterMove, type ScheduleMove } from '../../domain/reschedule';
import type { Task } from '../../domain/types';
import { useSandglassStore } from '../../store/useSandglassStore';
import { weekdayShort } from '../../utils/date';

/** 落点：哪天、几点开始（分钟）；null = 「未定时」。月视图只看日期 */
import { t as _t } from '../../i18n';
export interface Slot {
  date: string;
  start: number | null;
}

export interface Moving {
  task: Task;
  via: 'pointer' | 'keyboard';
  from: Slot;
  /** 指针按在块里离块顶多少 px：周视图拖时间块时，块顶跟着指针走、不跳 */
  grabY: number;
}

/** useDraggable 的 data */
export interface DragData {
  task: Task;
  from: Slot;
}

interface Options {
  /** 指针在 (x, y) 时落在哪；不在可放的地方返回 null */
  locate: (x: number, y: number, moving: Moving) => Slot | null;
  /** 键盘拿起后按方向键挪一步；这个键不管返回 null */
  step: (slot: Slot, key: string, moving: Moving) => Slot | null;
  toMove: (slot: Slot) => ScheduleMove;
  /** 键盘挪到看不见的日子：翻到那一页 */
  follow: (date: string) => void;
  /** 拖到 ‹ › 上停半秒：翻一页 */
  flip: (dir: -1 | 1) => void;
}

const FLIP_MS = 500;

// DndContext 首帧前松手或取消时可能没有 DragEndEvent，传感器仍会结束本次手势。
class SchedulePointerSensor extends PointerSensor {
  constructor(props: SensorProps<PointerSensorOptions & { release: (drop: boolean) => void }>) {
    super({
      ...props,
      onEnd: () => { props.options.release(true); props.onEnd(); },
      onCancel: () => { props.options.release(false); props.onCancel(); },
    });
  }
}

export const hhmm = (minutes: number) => (minutes >= DAY_MINUTES ? '24:00' : toHHMM(minutes));
export const dayLabel = (date: string) => `${date.slice(5)} ${weekdayShort(date)}`;
const describe = (slot: Slot) => `${dayLabel(slot.date)}${slot.start === null ? '' : ` ${hhmm(slot.start)}`}`;

export const DND_A11Y = {
  screenReaderInstructions: { draggable: _t('回车打开任务；按空格键拿起，用方向键改日期或时间，再按空格键放下，按 Esc 放回原处') },
  // 读屏念什么由下面的 live 文字负责
  announcements: {
    onDragStart: () => undefined,
    onDragOver: () => undefined,
    onDragEnd: () => undefined,
    onDragCancel: () => undefined,
  },
};

/**
 * 周、月视图共用的拖动改排期（F6）：
 * - 指针：@dnd-kit 负责起拖（移动 4px）和边缘自动滚动，落点按指针位置在当前网格上算
 * - 键盘：空格拿起，方向键挪，空格 / 回车放下，Esc 放回
 * 落点在 ‹ › 上停半秒翻页；放下就保存并提示新时间
 */
export function useScheduleDrag(options: Options) {
  const updateTask = useSandglassStore((s) => s.updateTask);
  const showToast = useSandglassStore((s) => s.showToast);
  const opts = useRef(options);
  opts.current = options;

  const [moving, setMoving] = useState<Moving | null>(null);
  const [target, setTarget] = useState<Slot | null>(null);
  const [flipDir, setFlipDir] = useState<-1 | 1 | null>(null);
  const [live, setLive] = useState('');
  const movingRef = useRef<Moving | null>(null);
  const targetRef = useRef<Slot | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const releasePointer = useRef<(() => void) | null>(null);
  const endedAt = useRef(0);
  const [keyboardDrop, setKeyboardDrop] = useState<{ id: string; date: string } | null>(null);
  useLayoutEffect(() => {
    if (!keyboardDrop) return;
    const task = document.getElementById('calendar-task-' + keyboardDrop.id);
    (task ?? document.getElementById('calendar-date-' + keyboardDrop.date))?.focus();
  }, [keyboardDrop]);

  useEffect(() => () => {
    movingRef.current = null;
    releasePointer.current?.();
  }, []);

  const place = useCallback((slot: Slot | null) => {
    targetRef.current = slot;
    setTarget(slot);
  }, []);

  const finish = useCallback(() => {
    releasePointer.current?.();
    releasePointer.current = null;
    movingRef.current = null;
    setMoving(null);
    place(null);
    setFlipDir(null);
    endedAt.current = Date.now();
  }, [place]);

  const commit = useCallback(() => {
    const m = movingRef.current;
    const slot = targetRef.current;
    if (!m || !slot || (slot.date === m.from.date && slot.start === m.from.start)) return;
    const t = m.task;
    const patch = scheduleAfterMove(t, opts.current.toMove(slot));
    if (patch.scheduledDate === t.scheduledDate && patch.scheduledStart === t.scheduledStart && patch.scheduledEnd === t.scheduledEnd) return;
    if (m.via === 'keyboard') setKeyboardDrop({ id: t.id, date: slot.date });
    void updateTask(t.id, patch);
    const s = taskSlot({ ...t, ...patch });
    const msg = _t('「{0}」改到 {1}{2}', [t.title, dayLabel(patch.scheduledDate ?? slot.date), s ? ` ${hhmm(s.start)}–${hhmm(s.end)}` : '']);
    showToast(msg);
    setLive(msg);
  }, [showToast, updateTask]);

  const relocate = useCallback(() => {
    const m = movingRef.current;
    if (!m) return;
    const { x, y } = pointer.current;
    const flip = document.elementsFromPoint(x, y).find((el): el is HTMLElement => el instanceof HTMLElement && !!el.dataset.flip);
    setFlipDir(flip ? (Number(flip.dataset.flip) as -1 | 1) : null);
    place(flip ? null : opts.current.locate(x, y, m));
  }, [place]);

  // 停在 ‹ › 上：每半秒翻一页，可以连翻
  useEffect(() => {
    if (flipDir === null) return;
    const id = window.setInterval(() => opts.current.flip(flipDir), FLIP_MS);
    return () => window.clearInterval(id);
  }, [flipDir]);

  // 键盘拿起之后：方向键挪，空格 / 回车放下，Esc 放回；点别处也放回
  const keyboardDrag = moving?.via === 'keyboard';
  useEffect(() => {
    if (!keyboardDrag) return;
    const onKey = (e: KeyboardEvent) => {
      const m = movingRef.current;
      const slot = targetRef.current;
      if (!m || !slot) return;
      if (e.key === 'Escape') {
        finish();
        setLive(_t('已放回「{0}」', [m.task.title]));
      } else if (e.key === ' ' || e.key === 'Enter') {
        commit();
        finish();
      } else {
        const next = opts.current.step(slot, e.key, m);
        if (!next) return;
        place(next);
        opts.current.follow(next.date);
        setLive(_t('「{0}」现在 {1}', [m.task.title, describe(next)]));
      }
      e.preventDefault();
      e.stopPropagation();
    };
    const onDown = () => finish();
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [commit, finish, keyboardDrag, place]);

  const pickUp = useCallback((task: Task, from: Slot) => {
    if (movingRef.current) return;
    const m: Moving = { task, via: 'keyboard', from, grabY: 0 };
    movingRef.current = m;
    setMoving(m);
    place(from);
    setLive(_t('已拿起「{0}」，现在 {1}', [task.title, describe(from)]));
  }, [place]);

  const sensors = useSensors(useSensor(SchedulePointerSensor, {
    activationConstraint: { distance: 4 },
    release: (drop) => {
      if (movingRef.current?.via !== 'pointer') return;
      if (drop) commit();
      finish();
    },
  }));
  const onDragStart = (e: DragStartEvent) => {
    const data = e.active.data.current as DragData;
    const ev = e.activatorEvent as PointerEvent;
    const block = (ev.target as HTMLElement).closest('[data-drag-item]')?.getBoundingClientRect();
    const m: Moving = { task: data.task, via: 'pointer', from: data.from, grabY: block ? ev.clientY - block.top : 0 };
    movingRef.current = m;
    pointer.current = { x: ev.clientX, y: ev.clientY };
    // 起拖时同步监听：快速松手可能早于下一次渲染。捕获阶段先于传感器的结束回调。
    const onPointer = (event: PointerEvent) => {
      if (event.pointerId !== ev.pointerId) {
        // 传感器会在任一指针松手时结束，清空落点以取消本次改期。
        if (event.type === 'pointerup') place(null);
        return;
      }
      pointer.current = { x: event.clientX, y: event.clientY };
      relocate();
    };
    window.addEventListener('pointermove', onPointer, true);
    window.addEventListener('pointerup', onPointer, true);
    const cursor = document.body.style.cursor;
    document.body.style.cursor = 'grabbing';
    releasePointer.current = () => {
      window.removeEventListener('pointermove', onPointer, true);
      window.removeEventListener('pointerup', onPointer, true);
      document.body.style.cursor = cursor;
    };
    setMoving(m);
    relocate();
  };

  return {
    moving,
    // 放下后仍显示该任务，避免键盘焦点被折叠到「其余」里。
    visibleTasks(list: Task[], date: string, room: number) {
      const shown = list.slice(0, room);
      if (keyboardDrop?.date === date && list.length > room) {
        const moved = list.find(t => t.id === keyboardDrop.id);
        if (moved && !shown.includes(moved)) shown[room - 1] = moved;
      }
      return shown;
    },
    target,
    flipDir,
    live,
    pickUp,
    /** 刚拖完松手时浏览器还会补一个 click，别把任务打开 */
    justDropped: () => Date.now() - endedAt.current < 300,
    dnd: { sensors, accessibility: DND_A11Y, onDragStart, onDragMove: relocate },
  };
}
