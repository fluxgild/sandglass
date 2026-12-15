import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Eye, EyeOff, GripVertical, Lock, RotateCcw } from 'lucide-react';
import { canHideNav, DEFAULT_NAV, NAV_LABEL, type NavPrefs } from '../domain/nav';
import type { MotifKey, NavView } from '../domain/types';
import { useSandglassStore } from '../store/useSandglassStore';
import { NavIcon } from './NavIcon';

import { t } from '../i18n';
const iconBtn =
  'flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] disabled:pointer-events-none';

const DND_A11Y = {
  screenReaderInstructions: { draggable: t('按空格键拿起，用上下方向键移动，再按空格键放下；按 Esc 取消') },
};

function NavRowBody({ view, motif, hidden, onToggle }: { view: NavView; motif: MotifKey; hidden: boolean; onToggle?: () => void }) {
  const label = NAV_LABEL[view];
  const fixed = view === 'settings';
  const lockedHint = view === 'today' ? t('首页是启动页，不能隐藏') : t('设置固定在最下面，不能隐藏');
  return (
    <>
      <span className="flex min-w-0 flex-1 items-center gap-2.5 text-[13px]" style={{ color: 'var(--ink-primary)', opacity: hidden ? 0.45 : 1 }}>
        <span className="flex w-4 justify-center" style={{ color: 'var(--ink-secondary)' }}>
          <NavIcon view={view} motif={motif} size={15} />
        </span>
        <span className="truncate">{label}</span>
        {fixed && (
          <span className="text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
            {t('固定在最下面')}
          </span>
        )}
      </span>
      {canHideNav(view) ? (
        <button
          type="button"
          onClick={onToggle}
          aria-label={hidden ? t('显示「{0}」', [label]) : t('隐藏「{0}」', [label])}
          aria-pressed={!hidden}
          title={hidden ? t('在侧栏显示') : t('从侧栏隐藏')}
          className={iconBtn}
          style={{ color: hidden ? 'var(--ink-muted)' : 'var(--ink-secondary)' }}
        >
          {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
      ) : (
        <span className={iconBtn} title={lockedHint} aria-label={lockedHint} style={{ color: 'var(--ink-muted)', opacity: 0.6 }}>
          <Lock size={13} />
        </span>
      )}
    </>
  );
}

function SortableNavRow({ view, motif, hidden, onToggle }: { view: NavView; motif: MotifKey; hidden: boolean; onToggle: () => void }) {
  const sort = useSortable({ id: view });
  return (
    <div
      ref={sort.setNodeRef}
      className="sg-row relative flex items-center gap-2 py-1.5"
      style={{
        transform: CSS.Translate.toString(sort.transform),
        transition: sort.transition,
        zIndex: sort.isDragging ? 1 : undefined,
        background: sort.isDragging ? 'var(--bg-surface)' : undefined,
      }}
    >
      <button
        type="button"
        {...sort.attributes}
        {...sort.listeners}
        aria-label={t('拖动调整「{0}」的位置', [NAV_LABEL[view]])}
        title={t('拖动调整顺序')}
        className={`${iconBtn} cursor-grab active:cursor-grabbing`}
        style={{
          color: 'var(--ink-muted)',
          backgroundColor: sort.isDragging ? 'transparent' : undefined,
          transition: sort.isDragging ? 'none' : undefined,
        }}
      >
        <GripVertical size={14} />
      </button>
      <NavRowBody view={view} motif={motif} hidden={hidden} onToggle={onToggle} />
    </div>
  );
}

/** 设置里的「侧栏」一节：拖动排顺序，点眼睛显示 / 隐藏；首页和设置不能隐藏，设置固定在最下面 */
export function NavSettings() {
  const nav = useSandglassStore((s) => s.settings.nav);
  const motif = useSandglassStore((s) => s.settings.motif);
  const updateSettings = useSandglassStore((s) => s.updateSettings);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const save = (next: NavPrefs) => void updateSettings({ nav: next });
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = nav.order.indexOf(active.id as NavView);
    const to = nav.order.indexOf(over.id as NavView);
    if (from < 0 || to < 0) return;
    save({ ...nav, order: arrayMove(nav.order, from, to) });
  };
  const toggle = (v: NavView) =>
    save({ ...nav, hidden: nav.hidden.includes(v) ? nav.hidden.filter((x) => x !== v) : [...nav.hidden, v] });
  const isDefault = nav.hidden.length === 0 && nav.order.every((v, i) => v === DEFAULT_NAV.order[i]);

  return (
    <div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} accessibility={DND_A11Y}>
        <SortableContext items={nav.order} strategy={verticalListSortingStrategy}>
          {nav.order.map((v) => (
            <SortableNavRow key={v} view={v} motif={motif} hidden={nav.hidden.includes(v)} onToggle={() => toggle(v)} />
          ))}
        </SortableContext>
      </DndContext>
      <div className="sg-row flex items-center gap-2 py-1.5">
        <span className="w-7 shrink-0" />
        <NavRowBody view="settings" motif={motif} hidden={false} />
      </div>
      <div className="flex justify-end pt-3">
        <button
          type="button"
          disabled={isDefault}
          onClick={() => save({ order: [...DEFAULT_NAV.order], hidden: [] })}
          className="flex h-8 items-center gap-1.5 rounded-[var(--radius-btn)] px-3 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:pointer-events-none disabled:opacity-40"
          style={{ color: 'var(--ink-secondary)', border: '1px solid var(--hairline-strong)' }}
        >
          <RotateCcw size={13} />
          {t('恢复默认')}
        </button>
      </div>
    </div>
  );
}
