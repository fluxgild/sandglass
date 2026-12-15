import { MarkdownField } from './MarkdownField';
import { keys } from '../platform/system';
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { flushSync } from 'react-dom';
import {
  X,
  Folder,
  Flag,
  PackageCheck,
  Calendar,
  Clock,
  Repeat,
  Star,
  Plus,
  Check,
  Trash2,
  Columns3,
  ChevronDown,
} from 'lucide-react';
import {
  TASK_BOARD_LABEL,
  type RecurrenceRule,
  type Subtask,
  type Task,
  type TaskBoardStatus,
  type TaskPriority,
} from '../domain/types';
import { useSandglassStore, uid } from '../store/useSandglassStore';
import { shiftIso, todayIso } from '../utils/date';
import { Dialog } from './Dialog';
import { useDialogCancel } from '../hooks/useDialogKeyboard';
import { WaitingField } from './WaitingField';
import { waitersOf } from '../domain/waiting';
import { DateField } from './DateField';
import { TimeField } from './TimeField';
import { phaseCode, phaseName } from '../domain/phase';
import { RelatedNotes } from './RelatedNotes';
import { notesLinkedTo } from '../domain/noteRefs';
import { taskDraftChanges } from '../domain/taskDraft';
import { buildTask } from '../domain/taskPatch';
import { defaultProjectForNewTask } from '../domain/projectStatus';
import { isImeKey } from '../utils/ime';

import { t as _t } from '../i18n';
const BOARD_STATUSES: TaskBoardStatus[] = ['todo', 'doing', 'review', 'done'];
const PRIORITIES: Array<{ key: TaskPriority; label: string; dot: string }> = [
  { key: 'high', label: _t('高优先级'), dot: 'var(--danger)' },
  { key: 'medium', label: _t('普通'), dot: 'var(--accent)' },
  { key: 'low', label: _t('低优先级'), dot: 'var(--ink-muted)' },
];
const RECURRENCES: Array<{ key: RecurrenceRule; label: string }> = [
  { key: 'none', label: _t('不重复') },
  { key: 'daily', label: _t('每天') },
  { key: 'weekly', label: _t('每周') },
  { key: 'monthly', label: _t('每月') },
];
const ESTIMATE_PRESETS = [15, 30, 45, 60, 90];
const clampEstimate = (minutes: number) => Math.min(480, Math.max(5, minutes));

export function TaskDialog({ detailsRef }: { detailsRef?: Ref<(id: string) => void> }) {
  const {
    taskDialog,
    closeTaskDialog,
    tasks,
    projects,
    addTask,
    updateTask,
    deleteTask,
    showToast,
    notes: allNotes,
    addNote,
    openNote,
  } = useSandglassStore();
  const [saving, setSaving] = useState(false);
  const cancelTask = useDialogCancel(taskDialog.open, () => { if (!saving) closeTaskDialog(); });
  const linkedNotes = useMemo(
    () => (taskDialog.taskId ? notesLinkedTo(allNotes, { kind: 'task', id: taskDialog.taskId }) : []),
    [allNotes, taskDialog.taskId],
  );
  const navigating = useRef(false);
  const saveThen = async (go?: (savedId: string) => Promise<void> | void) => {
    if (navigating.current) return;
    navigating.current = true;
    try {
      const savedId = await handleSave(true);
      if (!savedId) return;
      closeTaskDialog(go ? 'forward' : undefined);
      await go?.(savedId);
    } finally { navigating.current = false; }
  };

  const editingTask = taskDialog.taskId
    ? tasks.find((t) => t.id === taskDialog.taskId) ?? null
    : null;

  const waiters = taskDialog.taskId ? waitersOf('task', taskDialog.taskId, tasks) : [];
  const titleInputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const initialTaskRef = useRef<Task | null>(null);
  const pendingSaveId = useRef<string | null>(null);

  const [title, setTitle] = useState('');
  const taskOrigin = (taskId: string) => ({ label: title, taskId, projectTarget: taskDialog.projectTarget, taskHasOrigin: taskDialog.fromCard });
  const [notes, setNotes] = useState('');
  const [projectId, setProjectId] = useState<string | null>(null);
  const [milestoneId, setMilestoneId] = useState<string | null>(null);
  const [deliverableId, setDeliverableId] = useState<string | null>(null);
  const [boardStatus, setBoardStatus] = useState<TaskBoardStatus>('doing');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [dueDate, setDueDate] = useState('');
  const [scheduledDate, setScheduledDate] = useState<string>('');
  const [scheduledStart, setScheduledStart] = useState<string>('');
  const [scheduledEnd, setScheduledEnd] = useState<string>('');
  const [estimatedMinutes, setEstimatedMinutes] = useState<number>(45);
  /** 自填分钟框正在输入的原文；不在输入时为 null */
  const [estimateDraft, setEstimateDraft] = useState<string | null>(null);
  const [recurrence, setRecurrence] = useState<RecurrenceRule>('none');
  const [waitingOn, setWaitingOn] = useState<Task['waitingOn']>(null);
  const [waitingFor, setWaitingFor] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [isFocus, setIsFocus] = useState<boolean>(false);
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [newSubText, setNewSubText] = useState('');
  const [showMore, setShowMore] = useState(false);
  const [activePopover, setActivePopover] = useState<'project' | 'milestone' | 'deliverable' | 'schedule' | null>(null);

  useEffect(() => {
    if (!taskDialog.open) return;
    setActivePopover(null);
    setNewSubText('');
    pendingSaveId.current = null;

    const { tasks, projects } = useSandglassStore.getState();
    const editingTask = tasks.find((t) => t.id === taskDialog.taskId) ?? null;
    const defProject = taskDialog.defaultProjectId ? projects.find((p) => p.id === taskDialog.defaultProjectId) : defaultProjectForNewTask(projects);
    const date = taskDialog.defaultScheduledDate;
    const initial = editingTask ?? buildTask({
      title: '', projectId: taskDialog.defaultProjectId ?? defProject?.id ?? null,
      milestoneId: taskDialog.defaultMilestoneId === undefined ? defProject?.milestones.find(m => !m.done)?.id ?? null : taskDialog.defaultMilestoneId,
      deliverableId: taskDialog.defaultDeliverableId, scheduledDate: date, estimatedMinutes: 45,
    }, '', 0);
    initialTaskRef.current = { ...initial, title: initial.title.trim() };
    setTitle(initial.title);
    setNotes(initial.notes);
    setProjectId(initial.projectId);
    setMilestoneId(initial.milestoneId);
    setDeliverableId(initial.deliverableId);
    setBoardStatus(initial.boardStatus);
    setPriority(initial.priority);
    setDueDate(initial.dueDate ?? '');
    setScheduledDate(initial.scheduledDate ?? '');
    setScheduledStart(initial.scheduledStart ?? '');
    setScheduledEnd(initial.scheduledEnd ?? '');
    setEstimatedMinutes(initial.estimatedMinutes);
    setEstimateDraft(null);
    setRecurrence(initial.recurrence);
    setIsFocus(initial.isFocus);
    setWaitingOn(initial.waitingOn ?? null);
    setWaitingFor(initial.waitingFor ?? '');
    setFollowUpDate(initial.followUpDate ?? '');
    setSubtasks(initial.subtasks);

    titleInputRef.current?.focus();
  }, [
    taskDialog.taskId,
    taskDialog.defaultDeliverableId,
    taskDialog.defaultMilestoneId,
    taskDialog.defaultProjectId,
    taskDialog.defaultScheduledDate,
    taskDialog.open,
  ]);

  const selectedProject = projectId ? projects.find((p) => p.id === projectId) ?? null : null;
  const selectedMilestone =
    selectedProject && milestoneId
      ? selectedProject.milestones.find((m) => m.id === milestoneId) ?? null
      : null;
  const selectedDeliverable =
    selectedProject && deliverableId
      ? selectedProject.deliverables.find((d) => d.id === deliverableId) ?? null
      : null;

  const draftFields = () => ({
    title: title.trim(), notes, projectId,
    milestoneId: selectedProject ? milestoneId : null,
    deliverableId: selectedProject ? deliverableId : null,
    boardStatus, priority, dueDate: dueDate || null, scheduledDate: scheduledDate || null,
    scheduledStart: (scheduledDate && scheduledStart) || null,
    scheduledEnd: (scheduledDate && scheduledStart && scheduledEnd) || null,
    estimatedMinutes, recurrence, waitingOn, waitingFor: waitingFor.trim() || null,
    followUpDate: (waitingFor.trim() && followUpDate) || null, isFocus, subtasks,
  });

  const handleSave = async (beforeSwitch = false) => {
    if (saving) return false;
    // 日期打错时停在那一格，不拿旧日期保存
    const badDate = bodyRef.current?.querySelector<HTMLInputElement>('[data-date-field]:invalid');
    if (badDate) {
      badDate.focus();
      return false;
    }
    let taskId = taskDialog.taskId ?? pendingSaveId.current;
    const latest = taskId ? useSandglassStore.getState().tasks.find(t => t.id === taskId) : null;
    if (taskId && !latest) {
      showToast(_t('这条任务已经被删除了'));
      if (!beforeSwitch) closeTaskDialog();
      return false;
    }
    const fields = draftFields();
    if (!fields.title) {
      titleInputRef.current?.focus();
      return false;
    }
    if (scheduledEnd && !scheduledStart) {
      setActivePopover('schedule');
      showToast(_t('请先填写开始时间'));
      return false;
    }
    if (fields.scheduledStart && fields.scheduledEnd && fields.scheduledEnd <= fields.scheduledStart) {
      showToast(_t('结束时间需要晚于开始时间'));
      return false;
    }
    if (newSubText.trim()) {
      fields.subtasks = [...subtasks, { id: uid('sub'), title: newSubText.trim(), done: false }];
    }
    setSaving(true);
    try {
      if (latest) {
        const patch = taskDraftChanges(fields, initialTaskRef.current, latest);
        if (Object.keys(patch).length) await updateTask(latest.id, patch);
      } else {
        const created = await addTask(fields);
        taskId = created.id;
      }
      // 重试时只更新刚写入内存的任务，不能重复创建。
      pendingSaveId.current = taskId;
      if (initialTaskRef.current) initialTaskRef.current = { ...initialTaskRef.current, ...fields };
      if (newSubText.trim()) {
        setSubtasks(fields.subtasks);
        setNewSubText('');
      }
      await useSandglassStore.getState().flushPersist(true);
      pendingSaveId.current = null;
    } catch (err) {
      showToast(_t('保存任务失败：{0}', [err instanceof Error ? err.message : String(err)]));
      return false;
    } finally {
      setSaving(false);
    }
    if (!(latest && !latest.done && fields.boardStatus === 'done' && waiters.length)) showToast(latest ? _t('已更新任务') : _t('已创建任务'));
    if (!beforeSwitch) closeTaskDialog();
    return taskId;
  };

  useImperativeHandle(detailsRef, () => async (id: string) => {
    const store = useSandglassStore.getState();
    if (taskDialog.open && taskDialog.taskId === id) return;
    const target = store.tasks.find((t) => t.id === id);
    if (!target) return;
    if (taskDialog.open && (pendingSaveId.current || newSubText.trim() || Object.keys(taskDraftChanges(draftFields(), initialTaskRef.current)).length)) {
      const current = editingTask ? `「${editingTask.title}」` : _t('新任务');
      const save = await store.requestConfirm({
        title: _t('{0}有未保存的修改', [current]),
        confirmLabel: _t('保存并打开「{0}」', [target.title]), cancelLabel: _t('继续编辑{0}', [current]),
      });
      if (!save) {
        titleInputRef.current?.focus();
        return;
      }
      if (!(await handleSave(true))) return;
    }
    if (useSandglassStore.getState().tasks.some((t) => t.id === id)) store.openTaskDialog({ taskId: id });
  });

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (isImeKey(e.nativeEvent)) return;
    // 下拉菜单开着时 Esc 只收起菜单，不关掉整个弹窗（否则草稿会丢）
    if (e.key === 'Escape' && activePopover) {
      e.stopPropagation();
      setActivePopover(null);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleSave();
    }
  };

  const handleAddSubtask = () => {
    const val = newSubText.trim();
    if (!val) return;
    setSubtasks((prev) => [...prev, { id: uid('sub'), title: val, done: false }]);
    setNewSubText('');
  };

  const today = todayIso();
  const tomorrow = shiftIso(today, 1);
  const nextWeek = shiftIso(today, 7);
  const dateShortcut = 'rounded-[var(--radius-sm)] bg-[var(--badge-bg)] px-2 py-1 font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent-ink)]';

  return (
    <Dialog
      open={taskDialog.open}
      containFocus
      onClose={cancelTask}
      size="lg"
      ariaLabel={taskDialog.taskId ? _t('编辑任务') : _t('新建任务')}
    >
      <div
        ref={bodyRef}
        inert={saving}
        onKeyDownCapture={(e) => {
          if (isImeKey(e.nativeEvent) || e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
          const field = e.target;
          if (field instanceof HTMLInputElement && (field.inputMode === 'numeric' || field.dataset.dateField !== undefined)) {
            // 先提交时间框、日期框的失焦规范化，冒泡阶段的保存才能读到本次输入。
            flushSync(() => field.blur());
          }
        }}
        onKeyDown={handleKeyDown}
        className="flex max-h-[86vh] flex-col"
      >
        {/* Header Bar */}
        <div className="flex items-center justify-between px-6 pb-2 pt-5">
          <div className="flex items-center gap-2">
            <span className="font-mono-num text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
              {taskDialog.taskId ? _t('编辑任务') : _t('新建任务')}
            </span>
            {taskDialog.fromCard && <button type="button" tabIndex={0} className="sg-link text-xs" onClick={() => void saveThen()}>
              {_t('← 回到')}{useSandglassStore.getState().backStack.slice(-1)[0]?.label}
            </button>}
            {editingTask && editingTask.deferCount >= 3 && (
              <span
                className="font-mono-num rounded-[var(--radius-sm)] px-2 py-0.5 text-[11px] font-semibold"
                style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}
              >
                {_t('顺延 {0} 次', [editingTask.deferCount])}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={cancelTask}
            aria-label={_t('关闭弹窗')}
            className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--ink-muted)' }}
          >
            <X size={16} />
          </button>
        </div>

        {editingTask && waiters.length > 0 && <div className="flex flex-wrap gap-x-2 px-6 pb-1 text-[12px] text-[var(--ink-muted)]">
          {_t('有 {0} 项在等它', [waiters.length])}
          {waiters.map(t => <button type="button" key={t.id} className="sg-link"
            onClick={() => void saveThen(() => useSandglassStore.getState().openTaskDialog({
              taskId: t.id, origin: taskOrigin(editingTask.id),
            }))}>{t.title}</button>)}
        </div>}
        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 pb-5 pt-1">
          <input
            ref={titleInputRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={_t('具体执行任务名称（如：跑完 4-step 消融实验 / 完成 RBAC 单测）')}
            className="sg-display w-full bg-transparent text-[21px] tracking-tight outline-none focus-visible:outline-none"
            style={{ color: 'var(--ink-primary)' }}
          />

          {editingTask && selectedProject && selectedDeliverable && <button type="button" tabIndex={0} className="sg-link my-1 flex items-center gap-1 text-xs"
            onClick={() => void saveThen(() => {
              const store = useSandglassStore.getState();
              if (taskDialog.fromCard && !store.backStack[store.backStack.length - 1]?.taskId && taskDialog.projectTarget?.kind === 'deliverable' && taskDialog.projectTarget.id === selectedDeliverable.id) return store.goBack();
              store.openDeliverable(selectedProject.id, selectedDeliverable.id, taskOrigin(editingTask.id));
            })}>
            <PackageCheck size={13}/> {_t('服务于')} {selectedDeliverable.title}
          </button>}

          <MarkdownField key={taskDialog.taskId ?? 'new'} label={_t('任务描述')} value={notes} onChange={setNotes}
            rows={4} placeholder={_t('补充参数设置、接口约束或验收备注…')} className="mt-2.5 text-[13.5px]" />

          {/* Hierarchy Binding Pill Bar: Project -> Milestone -> Deliverable -> Today Focus */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {/* Project Picker */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setActivePopover(activePopover === 'project' ? null : 'project')}
                className="flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  background: selectedProject ? 'var(--accent-soft)' : 'var(--badge-bg)',
                  color: selectedProject ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                }}
              >
                {selectedProject ? (
                  <span className="h-2 w-2 rounded-[var(--radius-dot)]" style={{ background: selectedProject.color }} />
                ) : (
                  <Folder size={13} />
                )}
                <span className="max-w-[160px] truncate">
                  {selectedProject ? selectedProject.title : _t('所属项目')}
                </span>
              </button>

              {activePopover === 'project' && (
                <div
                  className="absolute left-0 top-9 z-30 w-64 rounded-[var(--radius-lg)] p-1.5"
                  style={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--hairline-strong)',
                    boxShadow: 'var(--shadow-float)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setProjectId(null);
                      setMilestoneId(null);
                      setDeliverableId(null);
                      setActivePopover(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--ink-secondary)' }}
                  >
                    {_t('不归属项目')}
                  </button>
                  {projects.filter((p) => p.status !== 'done' || p.id === projectId).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        if (projectId === p.id) return setActivePopover(null);
                        setProjectId(p.id);
                        setMilestoneId(p.milestones.find((m) => !m.done)?.id ?? null);
                        setDeliverableId(null);
                        setActivePopover(null);
                      }}
                      className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs font-medium hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--ink-primary)' }}
                    >
                      <span className="h-2 w-2 shrink-0 rounded-[var(--radius-dot)]" style={{ background: p.color }} />
                      <span className="truncate">{p.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Milestone Picker (when project selected) */}
            {selectedProject && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setActivePopover(activePopover === 'milestone' ? null : 'milestone')}
                  className="flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    background: selectedMilestone ? 'var(--accent-soft)' : 'var(--badge-bg)',
                    color: selectedMilestone ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                  }}
                >
                  <Flag size={12} />
                  <span className="max-w-[150px] truncate">
                    {selectedMilestone
                      ? `${phaseCode(selectedProject.milestones.indexOf(selectedMilestone))} · ${phaseName(selectedMilestone.title)}`
                      : _t('所属阶段')}
                  </span>
                </button>

                {activePopover === 'milestone' && (
                  <div
                    className="absolute left-0 top-9 z-30 w-64 rounded-[var(--radius-lg)] p-1.5"
                    style={{
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--hairline-strong)',
                      boxShadow: 'var(--shadow-float)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setMilestoneId(null);
                        setActivePopover(null);
                      }}
                      className="flex w-full items-center rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      {_t('不限定阶段')}
                    </button>
                    {selectedProject.milestones.map((ms, idx) => (
                      <button
                        key={ms.id}
                        type="button"
                        onClick={() => {
                          setMilestoneId(ms.id);
                          setActivePopover(null);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs font-medium hover:bg-[var(--bg-hover)]"
                      >
                        <span className="truncate">{`${phaseCode(idx)} · ${phaseName(ms.title)}`}</span>
                        <span className="font-mono-num shrink-0 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                          {ms.date.slice(5)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Deliverable Picker (when project has deliverables) */}
            {selectedProject && selectedProject.deliverables.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setActivePopover(activePopover === 'deliverable' ? null : 'deliverable')}
                  className="flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    background: selectedDeliverable ? 'var(--accent-soft)' : 'var(--badge-bg)',
                    color: selectedDeliverable ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                  }}
                >
                  <PackageCheck size={12} />
                  <span className="max-w-[140px] truncate">
                    {selectedDeliverable ? selectedDeliverable.title : _t('支撑交付物')}
                  </span>
                </button>

                {activePopover === 'deliverable' && (
                  <div
                    className="absolute left-0 top-9 z-30 w-64 rounded-[var(--radius-lg)] p-1.5"
                    style={{
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--hairline-strong)',
                      boxShadow: 'var(--shadow-float)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setDeliverableId(null);
                        setActivePopover(null);
                      }}
                      className="flex w-full items-center rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      {_t('不关联交付物')}
                    </button>
                    {selectedProject.deliverables.map((del) => (
                      <button
                        key={del.id}
                        type="button"
                        onClick={() => {
                          setDeliverableId(del.id);
                          setActivePopover(null);
                        }}
                        className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs font-medium hover:bg-[var(--bg-hover)]"
                      >
                        <span className="truncate">{del.title}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Today Focus Toggle */}
            <button
              type="button"
              onClick={() => setIsFocus((v) => !v)}
              aria-pressed={isFocus}
              title={_t('今日主推排在首页「今天要做」前面，也是默认专注任务的优先候选')}
              className="flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-xs font-medium transition-colors"
              style={{
                background: isFocus ? 'var(--accent-soft)' : 'var(--badge-bg)',
                color: isFocus ? 'var(--accent-ink)' : 'var(--ink-secondary)',
              }}
            >
              <Star size={12} fill={isFocus ? 'currentColor' : 'none'} />
              <span>{isFocus ? _t('今日主推') : _t('常规队列')}</span>
            </button>

          </div>

          <div className="mt-4 flex flex-col gap-3 border-t border-[var(--hairline)] pt-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium text-[var(--ink-secondary)]">
                <Clock size={13} />{_t('安排时间')}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" aria-expanded={activePopover === 'schedule'}
                  onClick={() => setActivePopover(activePopover === 'schedule' ? null : 'schedule')}
                  className="sg-link font-mono-num mr-1 text-xs">
                  {scheduledStart ? scheduledStart + (scheduledEnd ? '–' + scheduledEnd : '') : _t('添加时段')}
                </button>
                {['今天', '明天'].map((label, index) => {
                  const date = index ? tomorrow : today;
                  return <button key={date} type="button" aria-label={_t('安排到') + label} aria-pressed={scheduledDate === date}
                    onClick={() => setScheduledDate(date)}
                    className={dateShortcut}>
                    {label}
                  </button>;
                })}
                <DateField label={_t('排期日期')} value={scheduledDate} onChange={value => {
                  setScheduledDate(value);
                  if (!value) { setScheduledStart(''); setScheduledEnd(''); }
                }} />
              </div>
            </div>
            {activePopover === 'schedule' && (
              <div className="grid grid-cols-2 gap-3 rounded-[var(--radius-md)] bg-[var(--badge-bg)] p-3">
                <div>
                  <label className="mb-1 block font-medium" style={{ color: 'var(--ink-muted)' }}>
                    {_t('开始时间')}
                  </label>
                  <TimeField
                    label={_t('开始时间')}
                    allowEmpty
                    value={scheduledStart}
                    onChange={(v) => {
                      setScheduledStart(v);
                      if (!v) setScheduledEnd('');
                      if (v && !scheduledDate) setScheduledDate(today);
                    }}
                    className="font-mono-num w-full rounded-[var(--radius-sm)] px-2 py-1 text-xs outline-none"
                    style={{ background: 'var(--bg-surface)', color: 'var(--ink-primary)' }}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium" style={{ color: 'var(--ink-muted)' }}>
                    {_t('结束时间')}
                  </label>
                  <TimeField
                    label={_t('结束时间')}
                    allowEmpty
                    value={scheduledEnd}
                    onChange={setScheduledEnd}
                    className="font-mono-num w-full rounded-[var(--radius-sm)] px-2 py-1 text-xs outline-none"
                    style={{ background: 'var(--bg-surface)', color: 'var(--ink-primary)' }}
                  />
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium text-[var(--ink-secondary)]">
                <Calendar size={13} />截止日期
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {[{ label: '今天', val: today }, { label: '明天', val: tomorrow }, { label: _t('一周后'), val: nextWeek }].map(opt => (
                  <button key={opt.label} type="button" aria-label={opt.label + _t('截止')} aria-pressed={dueDate === opt.val}
                    onClick={() => setDueDate(opt.val)}
                    className={dateShortcut}>
                    {opt.label}
                  </button>
                ))}
                <DateField label={_t('截止日期')} value={dueDate} onChange={setDueDate} />
              </div>
            </div>

            {/* Priority & Estimate */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--ink-muted)' }}>
                <Flag size={13} />
                {_t('优先级')}
              </span>
              <div className="flex gap-1.5">
                {PRIORITIES.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setPriority(p.key)}
                    className="flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1 font-medium transition-colors"
                    style={{
                      background: priority === p.key ? 'var(--accent-soft)' : 'var(--badge-bg)',
                      color: priority === p.key ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                    }}
                  >
                    <span className="h-1.5 w-1.5 rounded-[var(--radius-dot)]" style={{ background: p.dot }} />
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 低频属性：默认收起，只显示摘要 */}
            <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              aria-expanded={showMore}
              className="flex items-center justify-between gap-2 py-0.5 text-left"
              style={{ color: 'var(--ink-muted)' }}
            >
              <span className="flex items-center gap-1.5 font-medium">
                <ChevronDown size={13} className={`transition-transform ${showMore ? '' : '-rotate-90'}`} />
                {_t('更多属性')}
              </span>
              {!showMore && (
                <span className="font-mono-num truncate text-[11px]">
                  {TASK_BOARD_LABEL[boardStatus]} {_t('· 预估')} {estimatedMinutes}m · {RECURRENCES.find((x) => x.key === recurrence)?.label}
                </span>
              )}
            </button>
            {showMore && (
              <>
                <div className="grid gap-2">
                  <label htmlFor="task-waiting" className="sg-label">{_t('在等什么')}</label>
                  <WaitingField value={waitingFor} waitingOn={waitingOn} tasks={tasks} taskId={taskDialog.taskId}
                    projects={projects} currentProjectId={projectId} onChange={(text, on) => { setWaitingFor(text); setWaitingOn(on); }}
                    onOpen={on => void saveThen(savedId => {
                      const store = useSandglassStore.getState();
                      const link = store.tasks.find(t => t.id === savedId)?.waitingOn;
                      if (!link || link.kind !== on.kind || link.id !== on.id) return;
                      const origin = taskOrigin(savedId);
                      if (link.kind === 'task') store.openTaskDialog({ taskId: link.id, origin });
                      else store.openDeliverable(link.projectId, link.id, origin);
                    })}
                    onClear={() => { setWaitingFor(''); setWaitingOn(null); setFollowUpDate(''); }} />
                  {waitingFor.trim() && <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-secondary)]">{_t('哪天再问')}
                    <DateField label={_t('哪天再问')} value={followUpDate} onChange={setFollowUpDate} />
                  </div>}
                </div>
            {/* Board Column Status */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--ink-muted)' }}>
                <Columns3 size={13} />
                {_t('看板状态')}
              </span>
              <div className="flex gap-1.5">
                {BOARD_STATUSES.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setBoardStatus(st)}
                    className="rounded-[var(--radius-sm)] px-2.5 py-1 font-medium transition-colors"
                    style={{
                      background: boardStatus === st ? 'var(--accent-soft)' : 'var(--badge-bg)',
                      color: boardStatus === st ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                    }}
                  >
                    {TASK_BOARD_LABEL[st]}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--ink-muted)' }}>
                <Clock size={13} />
                {_t('预估耗时')}
              </span>
              <div className="font-mono-num flex gap-1.5">
                {ESTIMATE_PRESETS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setEstimatedMinutes(m)}
                    className="rounded-[var(--radius-sm)] px-2.5 py-1 font-medium transition-colors"
                    style={{
                      background: estimatedMinutes === m ? 'var(--accent-soft)' : 'var(--badge-bg)',
                      color: estimatedMinutes === m ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                    }}
                  >
                    {m}m
                  </button>
                ))}
                <label
                  className="flex items-center rounded-[var(--radius-sm)] px-2 py-1 font-medium"
                  style={ESTIMATE_PRESETS.includes(estimatedMinutes)
                    ? { background: 'var(--badge-bg)', color: 'var(--ink-secondary)' }
                    : { background: 'var(--accent-soft)', color: 'var(--accent-ink)' }}
                >
                  <input
                    value={estimateDraft ?? (ESTIMATE_PRESETS.includes(estimatedMinutes) ? '' : String(estimatedMinutes))}
                    onChange={(e) => {
                      const value = e.target.value.replace(/\D/g, '').slice(0, 3);
                      setEstimateDraft(value);
                      if (value) setEstimatedMinutes(clampEstimate(Number(value)));
                    }}
                    onBlur={() => setEstimateDraft(null)}
                    inputMode="numeric"
                    placeholder={_t('自填')}
                    aria-label={_t('自填预估分钟，5 到 480')}
                    title={_t('5 到 480 分钟')}
                    className="w-7 bg-transparent text-right outline-none placeholder:text-[var(--ink-muted)]"
                  />
                  m
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--ink-muted)' }}>
                <Repeat size={13} />
                {_t('重复频率')}
              </span>
              <div className="flex gap-1.5">
                {RECURRENCES.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    onClick={() => setRecurrence(r.key)}
                    className="rounded-[var(--radius-sm)] px-2.5 py-1 font-medium transition-colors"
                    style={{
                      background: recurrence === r.key ? 'var(--accent-soft)' : 'var(--badge-bg)',
                      color: recurrence === r.key ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                    }}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
              </>
            )}
          </div>

          {/* Subtasks */}
          <div className="mt-5 pt-4" style={{ borderTop: '1px solid var(--hairline)' }}>
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                {_t('子步骤')}
              </span>
              <span className="font-mono-num" style={{ color: 'var(--ink-muted)' }}>
                {subtasks.filter((s) => s.done).length}/{subtasks.length}
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              {subtasks.map((st) => (
                <div
                  key={st.id}
                  className="group flex items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 hover:bg-[var(--bg-hover)]"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSubtasks((prev) =>
                        prev.map((item) =>
                          item.id === st.id ? { ...item, done: !item.done } : item,
                        ),
                      )
                    }
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border"
                    style={{
                      borderColor: st.done ? 'var(--accent)' : 'var(--hairline-strong)',
                      background: st.done ? 'var(--accent)' : 'transparent',
                      color: 'var(--on-accent)',
                    }}
                  >
                    {st.done && <Check size={10} strokeWidth={3} />}
                  </button>
                  <span
                    className={`flex-1 text-xs ${st.done ? 'line-through opacity-60' : ''}`}
                    style={{ color: 'var(--ink-primary)' }}
                  >
                    {st.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSubtasks((prev) => prev.filter((item) => item.id !== st.id))}
                    className="rounded p-1 opacity-0 transition-opacity hover:bg-[var(--danger-soft)] group-hover:opacity-100"
                    style={{ color: 'var(--danger)' }}
                    aria-label={_t('移除子步骤')}
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}

              <div className="mt-1 flex items-center gap-2">
                <input
                  value={newSubText}
                  onChange={(e) => setNewSubText(e.target.value)}
                  onKeyDown={(e) => {
                    if (isImeKey(e.nativeEvent)) return;
                    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
                      e.preventDefault();
                      handleAddSubtask();
                    }
                  }}
                  placeholder={_t('添加可执行子步骤，回车添加…')}
                  className="flex-1 rounded-[var(--radius-sm)] px-3 py-1.5 text-xs outline-none"
                  style={{ background: 'var(--badge-bg)', color: 'var(--ink-primary)' }}
                />
                <button
                  type="button"
                  onClick={handleAddSubtask}
                  className="px-btn flex h-7 items-center gap-1 rounded-[var(--radius-sm)] px-2.5 text-xs font-medium"
                  style={{ background: 'var(--bg-surface)', color: 'var(--ink-secondary)' }}
                >
                  <Plus size={12} />
                  {_t('添加')}
                </button>
              </div>
            </div>

          {/* 相关笔记：编辑已有任务时显示（新建任务还没有 id 可关联） */}
          {editingTask && (
            <div className="mt-5 pt-4" style={{ borderTop: '1px solid var(--hairline)' }}>
              <RelatedNotes
                notes={linkedNotes}
                emptyText={_t('写实验记录或会议纪要时关联到这个任务，就会出现在这里')}
                onOpen={(id) => void saveThen(savedId => openNote(id, taskOrigin(savedId)))}
                onCreate={() =>
                  void saveThen(async savedId => {
                    const saved = useSandglassStore.getState().tasks.find(t => t.id === savedId);
                    if (!saved) return;
                    const created = await addNote('quick', {
                      projectId: saved.projectId,
                      refs: [{ kind: 'task', id: savedId }],
                      title: _t('笔记 · {0}', [saved.title]),
                    });
                    openNote(created.id, taskOrigin(savedId));
                  })
                }
              />
            </div>
          )}
          </div>
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-between px-6 py-3.5"
          style={{ borderTop: '1px solid var(--hairline)', background: 'var(--bg-elevated)' }}
        >
          <div>
            {editingTask && (
              <button
                type="button"
                onClick={async () => {
                  if (await deleteTask(editingTask.id)) {
                    showToast(_t('已删除任务'));
                    closeTaskDialog();
                  }
                }}
                className="flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--danger-soft)]"
                style={{ color: 'var(--danger)' }}
              >
                <Trash2 size={13} />
                {_t('删除任务')}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="font-mono-num hidden text-[11px] sm:inline" style={{ color: 'var(--ink-muted)' }}>
              {keys.submit} {_t('保存')}
            </span>
            <button
              type="button"
              onClick={cancelTask}
              className="rounded-[var(--radius-sm)] px-3.5 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--ink-secondary)' }}
            >
              {_t('取消')}
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              className="px-btn-primary rounded-[var(--radius-btn)] px-4 py-1.5 text-xs font-semibold"
              style={{ background: 'var(--accent)' }}
            >
              {taskDialog.taskId ? _t('保存修改') : _t('创建任务')}
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
