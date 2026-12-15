import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { DndContext, DragOverlay, PointerSensor, useDndContext, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { Flag, GripVertical, Play, Plus, Star } from 'lucide-react';
import { Select } from '../../components/Select';
import { Segmented } from '../../components/Segmented';
import { StatusMark } from '../../components/StatusMark';
import { TASK_TONE } from '../../components/statusOptions';
import { DeliverableChip, PriorityMark } from '../../components/EntityChip';
import { phaseCode, phaseName } from '../../domain/phase';
import { canStartTaskFocus } from '../../domain/projectStatus';
import { TASK_BOARD_LABEL, type Project, type Task, type TaskBoardStatus } from '../../domain/types';
import { WaitingChip } from '../../components/WaitingChip';
import { useToday } from '../../hooks/useToday';
import { useSessionScroll } from '../../hooks/useSessionState';
import { useSandglassStore } from '../../store/useSandglassStore';

import { t as _t } from '../../i18n';
const BOARD_COLS: TaskBoardStatus[] = ['todo', 'doing', 'review', 'done'];
const RECENT_DONE_DAYS = 7;
const statusOptions = BOARD_COLS.map(value => ({ value, label: TASK_BOARD_LABEL[value], icon: <StatusMark status={value} /> }));
const statusTabs = statusOptions.map(({ value, label }) => ({ key: value, label }));

// 预览放在滚动列外，拖到另一列时不会被原列裁掉。
function BoardDragPreview() {
  const { active } = useDndContext();
  return createPortal(
    <DragOverlay dropAnimation={null}>
      {active && <div aria-hidden className="flex h-full items-center rounded-[var(--radius-md)] border border-[var(--accent)] bg-[var(--bg-surface)] p-3 text-[13.5px] font-semibold shadow-[var(--shadow-float)]">
        <span className="line-clamp-3 break-words">{active.data.current?.title}</span>
      </div>}
    </DragOverlay>, document.body,
  );
}

function TaskBoardCard({
  task,
  milestoneLabel,
  milestoneFilter,
  deliverableLabel,
  color,
  canMove,
  onEdit,
  onFocus,
  today,
}: {
  today: string;
  task: Task;
  milestoneLabel: string | null;
  milestoneFilter: string;
  deliverableLabel: string | null;
  color: string;
  canMove: boolean;
  onEdit: () => void;
  onFocus?: () => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: task.id, data: { title: task.title },
  });
  const projects = useSandglassStore(s => s.projects);
  const upstream = task.waitingOn;
  const wait = task.waitingFor && !task.done && <WaitingChip task={task} today={today} currentProjectId={task.projectId} projects={projects} />;
  const doneSubs = task.subtasks.filter((s) => s.done).length;

  const badges = milestoneLabel || (!task.done && (task.isFocus || task.priority === 'high'));
  const handle = (
    <button
      {...listeners}
      {...attributes}
      aria-label={_t('拖动任务 {0}', [task.title])}
      className="shrink-0 cursor-grab rounded p-0.5 opacity-35 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 active:cursor-grabbing @max-[432px]:hidden"
      style={{ color: 'var(--ink-muted)' }}
    >
      <GripVertical size={13} />
    </button>
  );

  return (
    <div
      ref={setNodeRef}
      style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--hairline)',
        opacity: isDragging ? 0.35 : 1,
      }}
      className="group min-w-0 rounded-[var(--radius-md)] p-2 transition-shadow hover:shadow-[var(--shadow-card)] motion-reduce:transition-none @min-[930px]:p-3"
    >
      {badges && <div className="mb-1 flex items-center gap-1.5">
        {milestoneLabel && <span title={milestoneLabel} className="flex min-w-0 items-center gap-1 text-[11px] text-[var(--ink-muted)]">
          <Flag size={11} className="shrink-0" style={{ color }} />
          <span className="truncate">{milestoneLabel}</span>
        </span>}
        {!task.done && task.isFocus && <Star size={12} aria-label={_t('今日主推')} className="shrink-0 text-[var(--accent-ink)]" />}
        {!task.done && task.priority === 'high' && <span className="shrink-0"><PriorityMark /></span>}
        <span className="ml-auto flex shrink-0">{handle}</span>
      </div>}

      <div className="mb-1 flex items-start justify-between gap-2 @min-[930px]:mb-2">
        <button
          type="button"
          onClick={onEdit}
          aria-description={milestoneLabel ?? undefined}
          className={`min-w-0 break-words text-left text-[13.5px] font-semibold leading-snug hover:text-[var(--accent-ink)] ${
            task.done ? 'line-through opacity-65' : ''
          }`}
        >
          {task.title}
        </button>
        {!badges && handle}
      </div>

      {wait && <div className="mb-2">
        {upstream?.kind === 'deliverable' && projects.some(p => p.id === upstream.projectId && p.deliverables.some(d => d.id === upstream.id))
          ? <button type="button" id={'board-wait-' + task.id} aria-label={_t('查看等待的交付物：') + task.waitingFor} className="flex max-w-full hover:underline"
            onClick={() => useSandglassStore.getState().openDeliverable(upstream.projectId, upstream.id,
              { label: task.title, projectTarget: { kind: 'tab', tab: 'board', phase: milestoneFilter, sourceId: 'board-wait-' + task.id } })}>{wait}</button>
          : wait}
      </div>}
      {deliverableLabel && (
        <div className="mb-1 flex min-w-0 @min-[930px]:mb-2">
          <DeliverableChip label={deliverableLabel} />
        </div>
      )}

      <div
        className="font-mono-num flex flex-wrap items-center justify-between gap-1 pt-1 text-[11px] @min-[930px]:pt-2"
        style={{ borderTop: '1px solid var(--hairline)', color: 'var(--ink-muted)' }}
      >
        <div className="flex items-center gap-2">
          {task.subtasks.length > 0 && (
            <span>
              {_t('子步')} {doneSubs}/{task.subtasks.length}
            </span>
          )}
          <span>{task.actualMinutes > 0 ? `${task.actualMinutes}m` : `${task.estimatedMinutes}m`}</span>
          {task.dueDate && <span>{task.dueDate.slice(5)}</span>}
        </div>
        {canMove && (
          <Select ariaLabel={_t('移动任务：{0}', [task.title])} display={_t('移至')} variant="ghost" align="end"
            className="ml-auto shrink-0 font-sans @min-[930px]:hidden" value={task.boardStatus} options={statusOptions}
            onChange={(next) => void useSandglassStore.getState().moveTaskBoardStatus(task.id, next)} />
        )}
        {onFocus && (
          <button
            type="button"
            onClick={onFocus}
            title={_t('开始专注此任务')}
            aria-label={_t('专注')}
            className="flex h-5 items-center gap-1 rounded-[var(--radius-sm)] px-1.5 font-sans font-semibold hover:bg-[var(--accent-soft)] hover:text-[var(--accent-ink)]"
            style={{ background: 'var(--badge-bg)', color: 'var(--ink-secondary)' }}
          >
            <Play size={9} />
            <span className="@min-[432px]:@max-[540px]:hidden">{_t('专注')}</span>
          </button>
        )}
      </div>
    </div>
  );
}

function TaskBoardColumn({
  status,
  active,
  milestoneFilter,
  tasks,
  milestoneMap,
  deliverableMap,
  project,
  onEdit,
  onFocus,
  onAdd,
}: {
  status: TaskBoardStatus;
  active: boolean;
  milestoneFilter: string;
  tasks: Task[];
  milestoneMap: Map<string, string>;
  deliverableMap: Map<string, string>;
  project: Project;
  onEdit: (id: string) => void;
  onFocus: (id: string) => void;
  onAdd: () => void;
}) {
  const today = useToday();
  const { setNodeRef, isOver } = useDroppable({ id: `board:${status}` });
  const scroll = useSessionScroll(`board:${project.id}:${milestoneFilter}:${status}`);
  // 「已完成」只摆最近一周完成的，更早的收起来，不然用久了这一列会无限变长
  const [showOlder, setShowOlder] = useState(false);
  const cutoff = Date.now() - RECENT_DONE_DAYS * 86_400_000;
  const older = status === 'done' ? tasks.filter((t) => (t.completedAt ?? 0) < cutoff) : [];
  const shown = showOlder || older.length === 0 ? tasks : tasks.filter((t) => (t.completedAt ?? 0) >= cutoff);
  return (
    <div
      ref={setNodeRef}
      className={`${active ? 'flex' : 'hidden @min-[432px]:flex'} min-h-0 min-w-0 flex-col gap-1.5 rounded-[var(--radius-lg)] p-1.5 transition-colors motion-reduce:transition-none`}
      style={{
        background: isOver ? 'var(--accent-soft)' : 'transparent',
        outline: isOver ? '1.5px dashed var(--accent)' : '1.5px dashed transparent',
      }}
    >
      <div className="flex h-6 shrink-0 items-center justify-between border-b border-[var(--hairline-strong)] px-1 pb-1">
        <span className="sg-label flex items-center gap-1.5" style={{ color: TASK_TONE[status].fg }} title={status === 'review' ? _t('待验收的是任务。核对后可移到已完成，关联交付物在「阶段与交付」里单独验收') : undefined}>
          <StatusMark status={status} />
          {TASK_BOARD_LABEL[status]}
          <span className="font-mono-num">{tasks.length}</span>
        </span>
        <div className="flex items-center gap-1.5">
          {status === 'todo' && project.status !== 'done' && (
            <button
              type="button"
              onClick={onAdd}
              className="flex h-5 w-5 items-center justify-center rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--ink-muted)' }}
              aria-label={_t('在此列新建任务')}
            >
              <Plus size={13} />
            </button>
          )}
        </div>
      </div>

      <div ref={scroll} role="region" aria-label={TASK_BOARD_LABEL[status] + _t('任务')} tabIndex={0}
        className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain rounded-[var(--radius-md)] p-0.5 focus-visible:ring-2 focus-visible:ring-[var(--accent)]">
        {shown.map((t) => (
          <TaskBoardCard
            key={t.id}
            task={t}
            today={today}
            milestoneFilter={milestoneFilter}
            milestoneLabel={t.milestoneId ? milestoneMap.get(t.milestoneId) ?? null : null}
            deliverableLabel={t.deliverableId ? deliverableMap.get(t.deliverableId) ?? null : null}
            color={project.color}
            canMove={project.status !== 'done'}
            onEdit={() => onEdit(t.id)}
            onFocus={canStartTaskFocus(t, project) ? () => onFocus(t.id) : undefined}
          />
        ))}

        {older.length > 0 && (
          <button
            type="button"
            onClick={() => setShowOlder((v) => !v)}
            className="w-full rounded-[var(--radius-md)] py-2 text-center text-[11.5px] hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--ink-muted)' }}
          >
            {showOlder ? _t('只看最近一周完成的') : _t('更早完成的 {0} 项', [older.length])}
          </button>
        )}

        {tasks.length === 0 && (
          <div
            className="rounded-[var(--radius-md)] py-8 text-center text-[11.5px]"
            style={{ color: 'var(--ink-muted)', border: '1px dashed var(--hairline-strong)' }}
          >
            <span className="@max-[432px]:hidden">{_t('拖入卡片切至「')}{TASK_BOARD_LABEL[status]}」</span>
            <span className="@min-[432px]:hidden">{_t('暂无')}{TASK_BOARD_LABEL[status]}{_t('任务')}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** 任务板：四列之间拖动换状态；阶段筛选在上面的工具栏 */
export function TaskBoard({
  project,
  projectTasks,
  milestoneFilter,
}: {
  project: Project;
  projectTasks: Task[];
  milestoneFilter: string;
}) {
  const openTaskDialog = useSandglassStore((s) => s.openTaskDialog);
  const startFocus = useSandglassStore((s) => s.startFocus);
  const jumpTo = useSandglassStore((s) => s.jumpTo);
  const moveTaskBoardStatus = useSandglassStore((s) => s.moveTaskBoardStatus);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const columns = useMemo(() => {
    const groups: Record<TaskBoardStatus, Task[]> = { todo: [], doing: [], review: [], done: [] };
    for (const t of projectTasks) {
      if (milestoneFilter === 'all' || t.milestoneId === milestoneFilter) groups[t.boardStatus].push(t);
    }
    groups.done.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    return groups;
  }, [milestoneFilter, projectTasks]);
  const [selected, setSelected] = useState<TaskBoardStatus | undefined>(() => {
    const target = useSandglassStore.getState().pendingProjectTarget;
    if (target?.kind !== 'tab' || !target.sourceId) return;
    return projectTasks.find(t => 'board-wait-' + t.id === target.sourceId)?.boardStatus;
  });
  const active = selected ?? BOARD_COLS.find(status => columns[status].length) ?? 'todo';
  // 两列时整行都空，只给它留出标题和拖放区。
  const top = columns.todo.length + columns.doing.length;
  const bottom = columns.review.length + columns.done.length;
  const rows = top && !bottom ? '@min-[432px]:@max-[930px]:grid-rows-[1fr_130px]' :
    bottom && !top ? '@min-[432px]:@max-[930px]:grid-rows-[130px_1fr]' : '';

  const milestoneMap = useMemo(() => {
    const map = new Map<string, string>();
    // 筛了阶段时卡片上不再重复写阶段名
    if (milestoneFilter !== 'all') return map;
    project.milestones.forEach((m, idx) => {
      map.set(m.id, `${phaseCode(idx)} · ${phaseName(m.title)}`);
    });
    return map;
  }, [milestoneFilter, project]);

  const deliverableMap = useMemo(() => new Map(project.deliverables.map((d) => [d.id, d.title])), [project]);

  const handleDragEnd = (event: DragEndEvent) => {
    const overId = String(event.over?.id ?? '');
    if (!overId.startsWith('board:')) return;
    void moveTaskBoardStatus(String(event.active.id), overId.slice(6) as TaskBoardStatus);
  };

  return (
    <div className="@container flex min-h-[270px] flex-1 flex-col gap-2">
      <div className="self-start @min-[432px]:hidden">
        <Segmented label={_t('任务状态')} options={statusTabs} value={active} onChange={setSelected} />
      </div>
      <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
        <div className={'grid min-h-0 flex-1 auto-rows-fr grid-cols-1 gap-3 @min-[432px]:grid-cols-2 @min-[930px]:grid-cols-4 ' + rows}>
          {BOARD_COLS.map((status) => (
            <TaskBoardColumn
              key={milestoneFilter + ':' + status}
              status={status}
              active={status === active}
              milestoneFilter={milestoneFilter}
              tasks={columns[status]}
              milestoneMap={milestoneMap}
              deliverableMap={deliverableMap}
              project={project}
              onEdit={(id) => openTaskDialog({ taskId: id, projectTarget: { kind: 'tab', tab: 'board', phase: milestoneFilter } })}
              onFocus={(id) => {
                startFocus(id, 'pomodoro');
                jumpTo('today');
              }}
              onAdd={() =>
                openTaskDialog({
                  defaultProjectId: project.id,
                  defaultMilestoneId:
                    milestoneFilter !== 'all'
                      ? milestoneFilter
                      : project.milestones.find((m) => !m.done)?.id ?? null,
                })
              }
            />
          ))}
        </div>
        <BoardDragPreview />
      </DndContext>
    </div>
  );
}
