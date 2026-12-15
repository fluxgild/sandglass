import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, horizontalListSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { useLayoutEffect, type RefObject } from 'react';
import type { Modifier } from '@dnd-kit/core';
import type { TaskOrder } from './taskOrder';
import { ArrowDown, ArrowUp, ArrowUpDown, GripVertical } from 'lucide-react';
import { ResizeHandle } from '../../components/ResizeHandle';
import { labels, minimum, type Column, type useTaskColumns } from './useTaskColumns';

import { t } from '../../i18n';
type Layout = ReturnType<typeof useTaskColumns>;
type TableRef = RefObject<HTMLDivElement | null>;
const horizontal: Modifier = ({ transform }) => ({ ...transform, y: 0 });
const modifiers = [horizontal];

type HeaderProps = { layout: Layout; table: TableRef; order: TaskOrder; changeOrder: (v: TaskOrder) => void };

function HeaderCell({ col, layout, table, order, changeOrder }: HeaderProps & { col: Column }) {
  const field = col === 'priority' || col === 'due' ? col : null;
  const reversed = field === 'priority' ? 'priorityDesc' : 'dueDesc';
  const sorted = field && (order === field || order === reversed);
  const Icon = !sorted ? ArrowUpDown : order === 'due' || order === 'priorityDesc' ? ArrowUp : ArrowDown;
  const sort = useSortable({ id: col, disabled: { draggable: col === 'title', droppable: col === 'title' } });
  const width = layout.widths[col];
  const offset = sort.transform?.x;
  // 所有同列单元格继承表头的位移，保留各行原有高度与滚动位置。
  useLayoutEffect(() => {
    const style = table.current?.style;
    if (!style) return;
    const prefix = `--task-col-${col}`;
    if (offset !== undefined) style.setProperty(prefix, `translateX(${offset}px)`);
    if (sort.transition) style.setProperty(`${prefix}-transition`, sort.transition);
    if (sort.isDragging) {
      style.setProperty(`${prefix}-bg`, 'var(--bg-elevated)');
      style.setProperty(`${prefix}-z`, '2');
    }
    return () => {
      for (const suffix of ['', '-transition', '-bg', '-z']) style.removeProperty(prefix + suffix);
    };
  }, [table, col, offset, sort.transition, sort.isDragging]);

  return <div ref={sort.setNodeRef} className={'relative flex items-center py-2 ' + (field ? 'px-1' : 'px-2')}
    style={{ transform: `var(--task-col-${col}, none)`, transition: sort.transition,
      zIndex: sort.isDragging ? 2 : undefined, background: sort.isDragging ? 'var(--bg-elevated)' : undefined,
      boxShadow: sort.isDragging ? 'var(--shadow-card)' : undefined,
      borderLeft: sort.isOver && !sort.isDragging ? '2px solid var(--accent)' : undefined }}>
    {col === 'title' ? labels.title : <button type="button" {...sort.attributes} {...sort.listeners}
      className="flex touch-none items-center gap-0.5 whitespace-nowrap cursor-grab hover:text-[var(--ink-primary)] active:cursor-grabbing" aria-label={t('调整{0}列顺序', [labels[col]])}>
      <GripVertical size={11} />{!field && labels[col]}
    </button>}
    {field && <button type="button" aria-label={t('按{0}排序', [labels[field]])} title={sorted && order === reversed ? t('恢复默认排序') : '按' + labels[field] + t('排序')}
      onClick={() => changeOrder(order === field ? reversed : order === reversed ? 'default' : field)}
      className={'flex items-center gap-0.5 whitespace-nowrap hover:text-[var(--ink-primary)] ' + (sorted ? 'text-[var(--accent-ink)]' : '')}>
      {labels[field]}<Icon size={10} />
    </button>}
    <ResizeHandle label={t('{0}列宽', [labels[col]])} value={width} min={minimum[col]} max={layout.limit(col)}
      onDrag={(w) => layout.resize(col, w, false)} onDragEnd={(w) => layout.resize(col, w, true)}
      onReset={() => layout.resize(col, null, true)} onStep={(dx) => layout.resize(col, width + dx, true)} />
  </div>;
}

export function TaskTableHeader({ layout, table, order, changeOrder }: HeaderProps) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  return <DndContext modifiers={modifiers} sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
    const from = layout.order.indexOf(active.id as Column);
    const to = layout.order.indexOf(over?.id as Column);
    if (from > 0 && to > 0 && from !== to) layout.saveOrder(arrayMove(layout.order, from, to));
  }}>
    <SortableContext items={layout.order.slice(1)} strategy={horizontalListSortingStrategy}>
      <div className="sticky top-0 z-10 grid border-b border-[var(--hairline)] bg-[var(--bg-sidebar)] px-2 text-[11.5px] font-semibold text-[var(--ink-muted)]" style={{ gridTemplateColumns: layout.template }}>
        {layout.order.map((c) => <HeaderCell key={c} col={c} layout={layout} table={table} order={order} changeOrder={changeOrder} />)}
      </div>
    </SortableContext>
  </DndContext>;
}
