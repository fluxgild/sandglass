import { MarkdownField } from '../../components/MarkdownField';
import { PhaseBlockers } from './PhaseBlockers';
import { indexWaits, type WaitNode } from '../../domain/waiting';
import './workbench.css';
import { lazy, type ReactNode, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Segmented } from '../../components/Segmented';
import { useLocalPref } from '../../hooks/useLocalPref';
import type { PanoramaReturn } from '../../domain/panorama';
import { Check, ChevronDown, ChevronRight, Copy, Flag, History, Layers, PackageCheck, Pencil, Trash2, X, Milestone, Package } from 'lucide-react';
import { DateRangeField } from '../../components/DateField';
import { Dialog } from '../../components/Dialog';
import { MilestoneChip } from '../../components/EntityChip';
import { PixelMeter } from '../../components/PixelMeter';
import { RelatedNotes } from '../../components/RelatedNotes';
import { notesForPhase } from '../../domain/noteRefs';
import { phaseCode, phaseName, phaseOverdueDays } from '../../domain/phase';
import { projectWork, type ProjectWork } from '../../domain/workProgress';
import { StatusMark } from '../../components/StatusMark';
import { WorkSignals } from '../../components/WorkSignals';
import type { Deliverable, Milestone as Phase, Project, Task } from '../../domain/types';
import { DeliverableCard } from './DeliverableCard';
import { DeliverableEditor } from './DeliverableEditor';
import { PhaseReportButton } from '../../components/PhaseReportButton';
import { useSandglassStore } from '../../store/useSandglassStore';
import { shiftIso, todayIso } from '../../utils/date';
import { EmptyState } from '../../components/EmptyState';
import { isImeKey } from '../../utils/ime';
import { nextPhaseStart } from '../../domain/projectTemplates';
import { ProjectTemplateDialog } from './ProjectTemplateDialog';
import { PhaseDeadlineNotice } from './PhaseDeadlineNotice';

import { t as _t } from '../../i18n';
const Panorama = lazy(() => import('./panorama/Panorama'));
const modes = [{ key: 'list', label: _t('列表') }, { key: 'map', label: _t('全景') }] as const;
type Mode = typeof modes[number]['key'];
const validMode = (v: unknown): v is Mode => v === 'list' || v === 'map';

/** 「阶段与交付」：每个阶段的起止、交付物、阶段目标和结论、相关笔记；新增 / 编辑阶段和交付物的弹窗 */
export function PhasesPanel({ project, projectTasks, toolbar, phaseNav, work = projectWork(project, projectTasks, useSandglassStore.getState().projects), focusedTarget, restore, milestoneFilter = 'all', setMilestoneFilter }: {
  toolbar?: ReactNode; phaseNav?: ReactNode; work?: ProjectWork;
  project: Project; projectTasks: Task[]; focusedTarget: { kind: 'milestone' | 'deliverable'; id: string; sourceId?: string } | null;
  restore?: PanoramaReturn; milestoneFilter?: string; setMilestoneFilter?: (id: string) => void;
}) {
  const [mode, saveMode] = useLocalPref('sandglass.phases.view.' + project.id, 'list', validMode);
  // 外部深链仍定位原列表的指定控件。返回全景时不改用户的视图偏好。
  const target = focusedTarget ?? restore;
  const [handled, setHandled] = useState<typeof target>();
  const captureMap = useRef<() => PanoramaReturn>(null);
  const [lastMap, setLastMap] = useState<{ phase: string; view?: PanoramaReturn }>();
  const savedMap = lastMap?.phase === milestoneFilter ? lastMap.view : undefined;
  const showMap = target && target !== handled ? !!restore : mode === 'map';
  const tasks = useSandglassStore(s => s.tasks);
  const [manage, setManage] = useState(false);
  const [writing, setWriting] = useState<string>();
  const projects = useSandglassStore(s => s.projects);
  const impact = useMemo(() => {
    if (!work.blocked || showMap) return;
    const nodes = indexWaits(projects, tasks);
    const groups = new Map<string, WaitNode[]>();
    for (const n of nodes.values()) {
      if (n.kind !== 'task' || n.project !== project || !n.target || !work.blockedIds.has(n.item.id)) continue;
      const id = n.item.milestoneId;
      if (!id) continue;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id)!.push(n);
    }
    return { nodes, groups };
  }, [work, tasks, projects, project, showMap]);
  const waitingByDelivery = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of tasks) {
      const on = t.waitingOn;
      if (t.done || on?.kind !== 'deliverable' || on.projectId !== project.id) continue;
      if (!map.has(on.id)) map.set(on.id, []);
      map.get(on.id)!.push(t);
    }
    return map;
  }, [project.id, tasks]);
  const current = project.status !== 'done' && project.milestones.find(m => !m.done);
  const allNotes = useSandglassStore(s => s.notes);
  const {
    addNote,
    openNote,
    openTaskDialog,
    addMilestone,
    updateMilestone,
    toggleMilestone,
    deleteMilestone,
    openDeliverable,
    saveProjectAsTemplate,
  } = useSandglassStore.getState();
  const phaseHeading = useRef<HTMLHeadingElement>(null);
  const [pendingDelivery, setPendingDelivery] = useState<string>();
  useEffect(() => {
    if (focusedTarget?.kind !== 'milestone') return;
    phaseHeading.current?.focus({ preventScroll: true });
    phaseHeading.current?.scrollIntoView({ block: 'center' });
  }, [focusedTarget]);

  // 「存为模板」的命名框
  const [templateDraft, setTemplateDraft] = useState<{ projectId: string; name: string } | null>(null);
  const [showAppend, setShowAppend] = useState(false);
  const appendButton = useRef<HTMLButtonElement>(null);

  // 阶段弹窗
  const [showAddMilestone, setShowAddMilestone] = useState(false);
  const [msTitle, setMsTitle] = useState('');
  const [msStart, setMsStart] = useState(todayIso());
  const [msEnd, setMsEnd] = useState(shiftIso(todayIso(), 7));
  const reversedDates = !!msStart && !!msEnd && msEnd < msStart;
  // 不为空时，阶段 / 交付物弹窗处于「编辑」状态
  const [editMsId, setEditMsId] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ id?: string; section: 'title' | 'materials' | 'criteria'; trigger: HTMLElement } | null>(null);
  const openPhaseSlip = useSandglassStore(s => s.openPhaseSlip);
  const today = todayIso();
  const editPhase = (ms: Phase) => {
    setEditMsId(ms.id);
    setMsTitle(ms.title);
    setMsStart(ms.startDate);
    setMsEnd(ms.date);
    setShowAddMilestone(true);
  };
  const editButton = (ms: Phase) => (
    <button type="button" onClick={() => editPhase(ms)} title={_t('改名称和起止日期')}
      aria-label={_t('编辑阶段：') + phaseName(ms.title)}
      className="rounded-[var(--radius-sm)] p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-hover)]">
      <Pencil size={13} />
    </button>
  );
  const renderDeliverable = (d: Deliverable) => (
    <DeliverableCard key={d.id} project={project} item={d} tasks={tasks} work={work} waiting={waitingByDelivery.get(d.id) ?? []}
      target={focusedTarget?.kind === 'deliverable' && focusedTarget.id === d.id ? focusedTarget : undefined}
      edit={(section, trigger) => setEditor({ id: d.id, section, trigger })}/>
  );

  return (
    <>
      <div className="sg-workbench" data-unsaved={templateDraft?.projectId === project.id &&
        !!templateDraft.name.trim() && templateDraft.name !== project.title || undefined}>
        <div className="sg-work-actions">
          {toolbar}
          <div className="flex items-center gap-3">
            <Segmented<Mode> label={_t('阶段视图')} options={[...modes]} value={showMap ? 'map' : 'list'}
              onChange={value => {
                if (showMap && value === 'list') setLastMap({ phase: milestoneFilter, view: captureMap.current?.() });
                setHandled(target);
                saveMode(value);
              }} />
          </div>
          <div className="sg-work-add flex flex-wrap items-center gap-2">
            <button type="button" aria-label={_t('项目历程')} title={_t('项目历程')} className="sg-menu-item"
              onClick={e => { e.currentTarget.focus({ preventScroll: true }); useSandglassStore.getState().showTimeline({ projectId: project.id }); }}><History size={15}/></button>
            <button
              type="button"
              onClick={e => setEditor({ section: 'title', trigger: e.currentTarget })}
              className="px-btn flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] px-3 text-xs font-semibold"
              style={{ background: 'var(--bg-surface)', color: 'var(--ink-primary)' }}
            >
              <PackageCheck size={13} />
              {_t('新增交付物')}
            </button>
            <button type="button" aria-expanded={manage} title={_t('新增阶段、管理模板和编辑阶段')}
              className="sg-link flex h-8 items-center gap-1 px-1 text-xs" onClick={() => setManage(!manage)}>
              {_t('阶段管理')}<ChevronDown size={14} className={manage ? 'rotate-180' : ''}/>
            </button>
          </div>
          {manage && <div className="flex w-full flex-wrap items-center justify-end gap-2">
            {project.milestones.length > 0 &&
              (templateDraft?.projectId !== project.id ? (
                <button
                  type="button"
                  onClick={() => setTemplateDraft({ projectId: project.id, name: project.title })}
                  title={_t('保存各阶段的名称、时长和交付物名称')}
                  className="px-btn flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] px-3 text-xs font-semibold"
                  style={{ background: 'var(--bg-surface)', color: 'var(--ink-primary)' }}
                >
                  <Copy size={13} />
                  {_t('存为模板')}
                </button>
              ) : (
                <form
                  className="flex h-8 items-center gap-1 rounded-[var(--radius-md)] pl-2.5 pr-1 text-xs"
                  style={{ background: 'var(--bg-surface)', border: '1px solid var(--accent)' }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void saveProjectAsTemplate(project.id, templateDraft.name);
                    setTemplateDraft(null);
                  }}
                >
                  <input
                    autoFocus
                    value={templateDraft.name}
                    onChange={(e) => setTemplateDraft({ projectId: project.id, name: e.target.value })}
                    onKeyDown={(e) => {
                      if (isImeKey(e.nativeEvent)) return;
                      if (e.key === 'Escape') setTemplateDraft(null);
                    }}
                    placeholder={_t('模板名称')}
                    aria-label={_t('模板名称')}
                    className="w-36 bg-transparent outline-none"
                    style={{ color: 'var(--ink-primary)' }}
                  />
                  <button type="submit" className="rounded-[var(--radius-sm)] px-2 py-1 font-semibold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
                    {_t('保存')}
                  </button>
                  <button type="button" onClick={() => setTemplateDraft(null)} className="rounded-[var(--radius-sm)] px-1.5 py-1" style={{ color: 'var(--ink-muted)' }}>
                    {_t('取消')}
                  </button>
                </form>
              ))}
            <button ref={appendButton} type="button" onClick={() => setShowAppend(true)}
              className="px-btn flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--bg-surface)] px-3 text-xs font-semibold">
              <Layers size={13} />{_t('从模板追加')}
            </button>
            <button
              type="button"
              onClick={() => {
                // 新阶段默认接在最后一个阶段后面（不早于今天），时长一周
                const start = nextPhaseStart(project.milestones);
                setEditMsId(null);
                setMsTitle('');
                setMsStart(start);
                setMsEnd(shiftIso(start, 7));
                setShowAddMilestone(true);
              }}
              className="px-btn-primary flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] px-3 text-xs font-semibold text-[var(--on-accent)]"
              style={{ background: 'var(--accent)' }}
            >
              <Flag size={13} />
              {_t('新增阶段')}
            </button>
          </div>}
        </div>

        <div className="sg-work-body" data-rail={!showMap && !!phaseNav && !!project.milestones.length}>
        {!showMap && phaseNav}
        <div className={showMap ? 'min-w-0' : 'sg-phase-list'}>
        {showMap ? <Suspense fallback={<p role="status" className="sg-label">{_t('正在载入全景…')}</p>}>
          <Panorama key={milestoneFilter} ref={captureMap} project={project} work={work} restore={target !== handled ? restore : savedMap}
            editPhase={editPhase} milestoneFilter={milestoneFilter} setMilestoneFilter={setMilestoneFilter}
            pendingDelivery={pendingDelivery} clearDelivery={() => setPendingDelivery(undefined)}
            editDelivery={(id, section, trigger) => setEditor({ id, section, trigger })} />
        </Suspense> : <>
        {project.milestones.map((ms, idx) => {
          if (milestoneFilter !== 'all' && ms.id !== milestoneFilter) return null;
          const row = work.phases.get(ms.id)!;
          const msDeliverables = row.items;
          const blockers = impact?.groups.get(ms.id);
          const notesOpen = writing === ms.id || (!toolbar || !msDeliverables.length);
          const ordered = toolbar ? [...msDeliverables].sort((a, b) =>
            Number(b.status === 'review') - Number(a.status === 'review') ||
            Number(a.status === 'delivered') - Number(b.status === 'delivered')) : msDeliverables;
          const focused = focusedTarget?.kind === 'milestone' ? focusedTarget.id === ms.id
            : focusedTarget?.kind === 'deliverable' && msDeliverables.some(d => d.id === focusedTarget.id);
          if (project.milestones.length > 7 && milestoneFilter === 'all' && setMilestoneFilter && !focused) {
            return <div key={ms.id} className="sg-row flex items-center gap-2">
              <button type="button" onClick={() => setMilestoneFilter(ms.id)}
                aria-label={_t('查看阶段：') + phaseName(ms.title)} title={phaseName(ms.title) + ' · ' + ms.startDate + ' ~ ' + ms.date}
                className="flex min-w-0 flex-1 items-center gap-2 py-3 text-left text-xs text-[var(--ink-muted)] hover:bg-[var(--bg-hover)]">
                <StatusMark status={ms.done ? 'done' : current === ms ? 'doing' : 'todo'} />
                <MilestoneChip label={phaseCode(idx)} color={project.color} />
                <strong className="min-w-0 flex-1 truncate text-[13px] text-[var(--ink-primary)]">{phaseName(ms.title)}</strong>
                {current === ms && <span className="text-[var(--progress)]">{_t('当前')}</span>}
                {row.total > 0 && <span>{_t('任务')} {row.done}/{row.total}</span>}
                {row.deliveries > 0 && <span>{_t('交付')} {row.delivered}/{row.deliveries}</span>}
                <WorkSignals row={row} compact />
                <ChevronRight size={14} />
              </button>
              {editButton(ms)}
            </div>;
          }

          return (
            <div
              key={ms.id}
              className="sg-row sg-phase-content py-5"
              style={{ opacity: ms.done ? 0.78 : 1 }}
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void toggleMilestone(project.id, ms.id)}
                    aria-label={ms.done ? _t('标记阶段未完成') : _t('标记阶段完成')}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border-[1.5px]"
                    style={{
                      borderColor: ms.done ? 'var(--success)' : 'var(--hairline-strong)',
                      background: ms.done ? 'var(--success)' : 'transparent',
                      color: 'var(--bg-surface)',
                    }}
                  >
                    {ms.done && <Check size={11} strokeWidth={3} />}
                  </button>
                  <h3 tabIndex={-1} ref={focusedTarget?.kind === 'milestone' && focusedTarget.id === ms.id ? phaseHeading : undefined} className="sg-display min-w-0 break-words text-[23px]">{phaseName(ms.title)}</h3>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono-num" style={{ color: 'var(--ink-muted)' }}>
                    {ms.startDate} ~ {ms.date}
                  </span>
                  {phaseOverdueDays(ms, today) > 0 && (
                    <button
                      type="button"
                      onClick={() => openPhaseSlip(project.id, ms.id)}
                      className="font-mono-num rounded-[var(--radius-sm)] px-2 py-1 font-medium hover:opacity-80"
                      style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}
                      title={_t('过了截止日还没完成：延期，或者收尾把剩下的任务移走')}
                    >
                      {_t('超期')} {phaseOverdueDays(ms, today)} {_t('天 · 处理')}
                    </button>
                  )}
                  {manage && <>
                  {project.status !== 'done' && <button
                    type="button"
                    onClick={() =>
                      openTaskDialog({
                        defaultProjectId: project.id,
                        defaultMilestoneId: ms.id,
                      })
                    }
                    className="rounded-[var(--radius-sm)] px-2 py-1 font-medium hover:bg-[var(--bg-hover)]"
                    style={{ background: 'var(--badge-bg)', color: 'var(--ink-primary)' }}
                  >
                    {_t('+ 添加任务')}
                  </button>}
                  <PhaseReportButton project={project} milestoneId={ms.id}
                    className="flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 font-medium hover:bg-[var(--accent-soft)]"
                    style={{ background: 'var(--accent-soft)', color: 'var(--accent-ink)' }}
                  >
                    <Copy size={11} />
                    {_t('阶段汇报')}
                  </PhaseReportButton>
                  {editButton(ms)}
                  <button
                    type="button"
                    onClick={() => void deleteMilestone(project.id, ms.id)}
                    className="rounded-[var(--radius-sm)] p-1 hover:bg-[var(--danger-soft)]"
                    style={{ color: 'var(--danger)' }}
                    aria-label={_t('删除阶段')}
                  >
                    <Trash2 size={13} />
                  </button>
                  </>}
                </div>
              </div>

              {(row.total > 0 || row.deliveries > 0 || row.blocked > 0) && <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-secondary)]">
                {row.total > 0 && <div className="inline-flex items-center gap-2">
                  <PixelMeter dots blocks={Math.min(20, row.total)} height={6}
                    value={100 * row.done / row.total} color={ms.done ? 'var(--success)' : 'var(--progress)'} />
                  {_t('任务')} {row.done}/{row.total}
                </div>}
                {row.deliveries > 0 && <span>{_t('交付')} {row.delivered}/{row.deliveries}</span>}
                {!blockers && <WorkSignals row={row} />}
              </div>}

              {impact && blockers && <PhaseBlockers project={project} nodes={impact.nodes} blockers={blockers} phase={milestoneFilter} />}
              <div className="grid min-w-0 grid-cols-1 gap-3">
                {/* Phase Deliverables */}
                <div>
                  {msDeliverables.length === 0 ? (
                    <EmptyState icon={Package} className="py-1">
                      {_t('暂无挂接交付物，可点击右上角「新增交付物」明确该阶段要交付的文档、代码或报告')}
                    </EmptyState>
                  ) : (
                    <div className="flex flex-col gap-2.5">
                      {ordered.map(renderDeliverable)}
                    </div>
                  )}
                </div>

                {/* 阶段目标在上，收尾时写的结论在下；都是边写边存 */}
                {toolbar && msDeliverables.length > 0 && <button type="button" className="sg-link flex items-center gap-1 justify-self-start text-xs"
                  aria-expanded={notesOpen} onClick={() => setWriting(notesOpen ? undefined : ms.id)}>
                  {notesOpen ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}{_t('阶段目标、结论与笔记')}
                </button>}
                {notesOpen && <div>
                  <div className="sg-label mb-2">{_t('阶段目标')}</div>
                  <MarkdownField label={_t('阶段目标')} value={ms.goal} className="mb-3 text-xs"
                    onChange={goal => void updateMilestone(project.id, ms.id, { goal })}
                    placeholder={_t('这个阶段要达成什么，背景和范围…')} />
                  <div className="sg-label mb-2">{_t('阶段结论')}</div>
                  <MarkdownField label={_t('阶段结论')} value={ms.summary} rows={4}
                    onChange={summary => void updateMilestone(project.id, ms.id, { summary })}
                    placeholder={_t('记录本阶段的关键结论、实验数据变化、客户反馈或遗留卡点…')} />
                  {/* 本阶段相关笔记：直接关联到阶段，或关联到本阶段的任务 / 交付物 */}
                  <div className="mt-4">
                    <RelatedNotes
                      notes={notesForPhase(allNotes, project, tasks, ms.id)}
                      emptyText={_t('实验记录、会议纪要关联到本阶段（或它的任务 / 交付物）后会汇总在这里，阶段汇报也会带上')}
                      onOpen={openNote}
                      onCreate={async () => {
                        const created = await addNote('quick', {
                          projectId: project.id,
                          refs: [{ kind: 'milestone', id: ms.id }],
                          title: _t('{0} · {1} 笔记', [phaseCode(idx), phaseName(ms.title)]),
                        });
                        openNote(created.id);
                      }}
                    />
                  </div>
                </div>}
              </div>
            </div>
          );
        })}

        {(() => {
          if (milestoneFilter !== 'all') return null;
          const ids = new Set(project.milestones.map((m) => m.id));
          const loose = project.deliverables.filter((d) => !d.milestoneId || !ids.has(d.milestoneId));
          if (loose.length === 0) return null;
          return (
            <div className="sg-row sg-phase-content py-5">
              <div className="sg-label mb-2">{_t('未归属阶段的交付物')} {loose.length}</div>
              <div className="flex max-w-2xl flex-col gap-2.5">{loose.map(renderDeliverable)}</div>
            </div>
          );
        })()}
        {project.milestones.length === 0 && project.deliverables.length === 0 && (
          <EmptyState icon={Milestone} className="py-4">
            {_t('可以新增一个阶段，也可以从模板追加一组阶段和交付物。')}
          </EmptyState>
        )}
        </>}
        </div>
        </div>
      </div>

      {showAppend && <ProjectTemplateDialog project={project} onClose={() => {
        setShowAppend(false);
        appendButton.current?.focus();
      }} />}
      <Dialog
        open={showAddMilestone}
        onClose={() => {
          setShowAddMilestone(false);
          setEditMsId(null);
        }}
        size="sm"
        ariaLabel={editMsId ? _t('编辑阶段') : _t('新增阶段')}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!project || !msTitle.trim() || !msStart || !msEnd || reversedDates) return;
            if (editMsId) {
              void updateMilestone(project.id, editMsId, { title: msTitle.trim(), startDate: msStart, date: msEnd });
            } else {
              void addMilestone(project.id, msTitle, msEnd, msStart);
              if (milestoneFilter !== 'all') setMilestoneFilter?.('all');
            }
            setMsTitle('');
            setEditMsId(null);
            setShowAddMilestone(false);
          }}
          className="flex flex-col"
        >
          <div className="flex items-center justify-between px-6 pb-2 pt-5">
            <h2 className="sg-section-title">{editMsId ? _t('编辑阶段') : _t('新增阶段')}</h2>
            <button type="button" onClick={() => setShowAddMilestone(false)} aria-label={_t('关闭弹窗')}>
              <X size={16} />
            </button>
          </div>
          <div className="flex flex-col gap-3 px-6 pb-5 pt-1 text-xs">
            <input
              required
              autoFocus
              value={msTitle}
              onChange={(e) => setMsTitle(e.target.value)}
              placeholder={_t('阶段名称，如：阶段四：客户上线培训与交付收口')}
              className="w-full rounded-[var(--radius-md)] px-3 py-2 text-sm font-semibold outline-none"
              style={{ background: 'var(--badge-bg)', color: 'var(--ink-primary)' }}
            />
            <div>
              <span className="mb-1 block" style={{ color: 'var(--ink-muted)' }}>{_t('阶段起止')}</span>
              <DateRangeField from={msStart} to={msEnd} labels={[_t('阶段开始'), _t('阶段截止')]}
                onChange={(from, to) => {
                  setMsStart(from);
                  setMsEnd(to);
                }}
                invalid={reversedDates} describedBy={reversedDates ? 'phase-date-error' : undefined} />
            </div>
            {reversedDates ? <p id="phase-date-error" role="alert" className="text-[var(--danger)]">{_t('阶段截止日期须等于或晚于开始日期')}</p>
              : msStart && <PhaseDeadlineNotice end={msEnd} deadline={project.deadline} />}
          </div>
          <div
            className="flex justify-end gap-2 px-6 py-3.5"
            style={{ borderTop: '1px solid var(--hairline)', background: 'var(--bg-elevated)' }}
          >
            <button type="button" onClick={() => setShowAddMilestone(false)} className="rounded-[var(--radius-sm)] px-3 py-1.5 text-xs">
              {_t('取消')}
            </button>
            <button
              type="submit"
              disabled={reversedDates}
              className="px-btn-primary rounded-[var(--radius-sm)] px-4 py-1.5 text-xs font-semibold text-[var(--on-accent)] disabled:opacity-40"
              style={{ background: 'var(--accent)' }}
            >
              {editMsId ? _t('保存修改') : _t('添加阶段')}
            </button>
          </div>
        </form>
      </Dialog>

      {editor && <DeliverableEditor project={project} item={project.deliverables.find(d => d.id === editor.id)} section={editor.section}
        defaultMilestoneId={milestoneFilter === 'all' ? undefined : milestoneFilter}
        onClose={savedId => {
          setEditor(null);
          if (savedId && milestoneFilter !== 'all') {
            const saved = useSandglassStore.getState().projects.find(p => p.id === project.id)?.deliverables.find(d => d.id === savedId);
            if (saved && saved.milestoneId !== milestoneFilter) setMilestoneFilter?.(saved.milestoneId ?? 'all');
          }
          if (savedId && !editor.id && showMap) setPendingDelivery(savedId);
          else if (savedId && !editor.id) openDeliverable(project.id, savedId);
          else editor.trigger.focus({ preventScroll: true });
        }}/>}
    </>
  );
}
