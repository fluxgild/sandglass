import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Plus, FolderKanban, PanelsTopLeft, Waypoints } from 'lucide-react';
import { computeProjectHealth } from '../domain/telemetry';
import { useLocalPref } from '../hooks/useLocalPref';
import { useTaskDefaults } from '../hooks/useTaskDefaults';
import { useSandglassStore } from '../store/useSandglassStore';
import type { OverviewReturn, ProjectTarget } from '../store/types';
import { isWidthIn } from '../utils/resizable';
import { ProjectTemplateDialog } from './projects/ProjectTemplateDialog';
import { PhasesPanel } from './projects/PhasesPanel';
import { PhaseStrip } from './projects/PhaseStrip';
import { DeliveryDrafts, useDeliveryDrafts } from './projects/useDeliveryDraft';
import { ProjectHeader, ProjectToolbar, type StudioTab } from './projects/ProjectHeader';
import { ProjectNotesPanel } from './projects/ProjectNotesPanel';
import { ProjectSettingsPanel } from './projects/ProjectSettingsPanel';
import { ProjectSidebar, type ProjectListLayout } from './projects/ProjectSidebar';
import { PROJECT_SIDEBAR, PROJECT_SIDEBAR_DEFAULT } from './projects/projectListPrefs';
import { ProjectSwitcherMenu } from './projects/ProjectTabs';
import { TaskBoard } from './projects/TaskBoard';
import { ResumePromptBand } from '../components/ResumePromptBand';
import { EmptyState } from '../components/EmptyState';
import { PageAction, PageActionButton, PageTitle } from '../components/PageHeaderSlots';
import { projectHeaderStatus } from '../domain/pageStatus';
import { todayIso } from '../utils/date';

import { t as _t } from '../i18n';
const overviewModes = [
  { mode: 'grid', label: _t('总览'), icon: PanelsTopLeft },
  { mode: 'relations', label: _t('关系图'), icon: Waypoints },
] as const;
const ProjectOverview = lazy(() => import('./projects/ProjectOverview'));
const isLayout = (v: unknown): v is ProjectListLayout => v === 'tabs' || v === 'sidebar';
const isWidth = isWidthIn(PROJECT_SIDEBAR);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
/** 每个项目记住自己的视角和阶段筛选（S3）；存在本机界面偏好里，读的时候再核对 */
type ProjectViewMemo = { tab?: unknown; phase?: unknown };
const isProjectViews = (v: unknown): v is Record<string, ProjectViewMemo> => !!v && typeof v === 'object' && !Array.isArray(v);
const STUDIO_TABS: StudioTab[] = ['board', 'milestones', 'notes', 'context'];
const entityTarget = (target: ProjectTarget | null) => target && (target.kind !== 'tab' || target.panorama) ? target : null;

/**
 * 项目工作台：页头「项目 › 名称」点名称下拉切换项目（可搜索、含已归档、新建项目）。
 * 喜欢一直看着列表的可以改竖排：左侧项目侧栏（上下拖动排序、可拖宽、可收起成窄条）。
 * 下面是一行项目头、一行工具栏（视角 + 阶段筛选），再下面是任务板、阶段与交付、笔记、资料与设置。各部分在 ./projects/ 里。
 */
export function ProjectsView() {
  const drafts = useDeliveryDrafts();
  const projects = useSandglassStore((s) => s.projects);
  const tasks = useSandglassStore((s) => s.tasks);
  const focusSessions = useSandglassStore((s) => s.focusSessions);
  const notes = useSandglassStore((s) => s.notes);
  const selectedProjectId = useSandglassStore((s) => s.selectedProjectId);
  const setSelectedProjectId = useSandglassStore((s) => s.setSelectedProjectId);
  const moveProject = useSandglassStore((s) => s.moveProject);
  const openTaskDialog = useSandglassStore((s) => s.openTaskDialog);

  const pendingTarget = useSandglassStore((s) => s.pendingProjectTarget);
  const consumeProjectTarget = useSandglassStore((s) => s.consumeProjectTarget);
  const [projectViews, setProjectViews] = useLocalPref<Record<string, ProjectViewMemo>>('sandglass.projects.views', {}, isProjectViews);
  const [focusedTarget, setFocusedTarget] = useState(entityTarget(pendingTarget));
  const overviewButton = useRef<HTMLButtonElement>(null);
  const [overview, setOverview] = useState<OverviewReturn>();
  const [showCreateProject, setShowCreateProject] = useState(false);
  const [layout, setLayout] = useLocalPref<ProjectListLayout>('sandglass.projects.layout', 'tabs', isLayout);
  const [sidebarWidth, setSidebarWidth] = useLocalPref('sandglass.projects.sidebarWidth', PROJECT_SIDEBAR_DEFAULT, isWidth);
  const [sidebarCollapsed, setSidebarCollapsed] = useLocalPref('sandglass.projects.sidebarCollapsed', false, isBool);
  const healthList = useMemo(
    () => computeProjectHealth(projects, tasks, focusSessions),
    [focusSessions, projects, tasks],
  );

  const sidebarMode = layout === 'sidebar' && healthList.length > 0;
  // 已完成的项目收进「已归档」，排在切换菜单和侧栏的最后
  const openHealth = useMemo(() => healthList.filter((h) => h.project.status !== 'done'), [healthList]);
  const archivedHealth = useMemo(
    () =>
      healthList
        .filter((h) => h.project.status === 'done')
        .sort((a, b) => (b.project.completedAt ?? 0) - (a.project.completedAt ?? 0)),
    [healthList],
  );
  const activeHealth =
    healthList.find((h) => h.project.id === selectedProjectId) ?? openHealth[0] ?? healthList[0] ?? null;
  const activeProject = activeHealth?.project ?? null;
  const activeId = activeProject?.id;
  useLayoutEffect(() => {
    if (activeId) setSelectedProjectId(activeId);
  }, [activeId, setSelectedProjectId]);

  const projectTasks = useMemo(
    () => (activeProject ? tasks.filter((t) => t.projectId === activeProject.id) : []),
    [activeProject, tasks],
  );
  const projectNotes = useMemo(
    () => activeProject ? notes.filter((note) => note.projectId === activeProject.id).sort((a, b) => b.updatedAt - a.updatedAt) : [],
    [activeProject, notes],
  );

  // 当前项目记住的视角和阶段筛选；阶段删掉了就回到全部
  // 返回来源时先挂载目标页签，布局阶段才能把焦点还给原来的链接。
  const memo = pendingTarget?.kind === 'tab' ? pendingTarget : activeProject ? projectViews[activeProject.id] : undefined;
  const currentPhase = activeProject?.status !== 'done' && activeProject?.milestones.find(m => !m.done);
  const studioTab: StudioTab = STUDIO_TABS.includes(memo?.tab as StudioTab) ? (memo!.tab as StudioTab) :
    currentPhase ? 'milestones' : 'board';
  const milestoneFilter =
    typeof memo?.phase === 'string' && activeProject?.milestones.some((m) => m.id === memo.phase) ? memo.phase :
      !memo && currentPhase ? currentPhase.id : 'all';
  useTaskDefaults(activeId ?? null, milestoneFilter === 'all' ? undefined : milestoneFilter);
  const remember = (projectId: string, next: { tab: StudioTab; phase: string }) =>
    setProjectViews({ ...projectViews, [projectId]: next });

  // 从别的页带着目标跳过来：在首次绘制前选好视角和筛选，并记成这个项目的视角
  useLayoutEffect(() => {
    if (!pendingTarget || !activeProject) return;
    const inScope = pendingTarget.kind === 'deliverable' &&
      activeProject.deliverables.some(d => d.id === pendingTarget.id && d.milestoneId === milestoneFilter);
    remember(activeProject.id, pendingTarget.kind === 'tab' ? { tab: pendingTarget.tab, phase: pendingTarget.phase } : pendingTarget.kind === 'context' ? { tab: 'context', phase: milestoneFilter } : {
      tab: pendingTarget.kind === 'deliverable' ? 'milestones' : pendingTarget.tab ?? 'board',
      phase: pendingTarget.kind === 'milestone' ? pendingTarget.id : inScope ? milestoneFilter : 'all',
    });
    // 从关联任务逐层返回时，先恢复上一层任务，直到关闭最后一个弹窗再回到关系图。
    setOverview(pendingTarget.kind === 'tab' && !useSandglassStore.getState().taskDialog.open ? pendingTarget.overview : undefined);
    setFocusedTarget(entityTarget(pendingTarget));
    consumeProjectTarget();
    if (pendingTarget.kind === 'tab' && pendingTarget.sourceId) document.getElementById(pendingTarget.sourceId)?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在收到新的跳转目标时处理一次
  }, [consumeProjectTarget, pendingTarget]);

  const changeStudioTab = (tab: StudioTab) => {
    if (activeProject) remember(activeProject.id, { tab, phase: milestoneFilter });
    setFocusedTarget(null);
  };
  const setMilestoneFilter = (phase: string) => {
    if (activeProject) remember(activeProject.id, { tab: studioTab, phase });
  };

  const selectProject = (id: string) => {
    setSelectedProjectId(id);
    setFocusedTarget(null);
  };

  const toolbar = activeProject && (
    <ProjectToolbar
      project={activeProject}
      studioTab={studioTab}
      setStudioTab={changeStudioTab}
      taskCount={projectTasks.length}
      noteCount={projectNotes.length}
      milestoneFilter={milestoneFilter}
      setMilestoneFilter={setMilestoneFilter}
      onSidebarLayout={sidebarMode ? undefined : () => setLayout('sidebar')}
    />
  );

  const projectContent = (
    <>
      {!activeProject || !activeHealth ? (
        <EmptyState icon={FolderKanban} center className="py-20">
          {_t('还没有项目。一个长期目标（一篇论文、一次交付、一门课）就是一条项目轨道。')}
          <button
            type="button"
            onClick={() => setShowCreateProject(true)}
            className="px-btn-primary mx-auto mt-3 flex h-9 items-center gap-1.5 rounded-[var(--radius-btn)] px-4 text-xs font-semibold"
            style={{ background: 'var(--accent)' }}
          >
            <Plus size={14} />
            {_t('新建第一个项目')}
          </button>
        </EmptyState>
      ) : (
        <>
          <ProjectHeader key={'header-' + activeProject.id} compact={studioTab === 'milestones'} health={activeHealth} onOpenContext={() => changeStudioTab('context')}
            resourceOrigin={{ label: activeProject.title, projectTarget: { kind: 'tab', tab: studioTab, phase: milestoneFilter } }} />
          <ResumePromptBand />
          {studioTab !== 'milestones' && toolbar}
          {studioTab === 'board' && (
            <PhaseStrip health={activeHealth} board value={milestoneFilter} onChange={setMilestoneFilter} />
          )}
          {studioTab === 'board' && (
            <TaskBoard key={activeProject.id} project={activeProject} projectTasks={projectTasks} milestoneFilter={milestoneFilter} />
          )}
          {/* 按项目重置弹窗与表单的草稿 */}
          {studioTab === 'milestones' && (
            <DeliveryDrafts.Provider value={drafts}>
              <PhasesPanel key={activeProject.id} project={activeProject} projectTasks={projectTasks} work={activeHealth.work}
                toolbar={toolbar} phaseNav={<PhaseStrip health={activeHealth} board={false} value={milestoneFilter} onChange={setMilestoneFilter} />}
                milestoneFilter={milestoneFilter} setMilestoneFilter={setMilestoneFilter}
                restore={focusedTarget?.kind === 'tab' && focusedTarget.phase === milestoneFilter ? focusedTarget.panorama : undefined}
                focusedTarget={focusedTarget?.kind === 'context' || focusedTarget?.kind === 'tab' ? null : focusedTarget} />
            </DeliveryDrafts.Provider>
          )}
          {studioTab === 'notes' && <ProjectNotesPanel key={activeProject.id} projectId={activeProject.id} notes={projectNotes} phase={milestoneFilter} />}
          {studioTab === 'context' && <ProjectSettingsPanel key={activeProject.id} project={activeProject} focusSource={focusedTarget?.kind === 'context' ? focusedTarget : null} />}
        </>
      )}
    </>
  );

  const headerStatus = activeProject ? projectHeaderStatus(activeProject, todayIso()) : '';
  const boardHeight = studioTab === 'board' ? ' h-full' : '';

  return (
    <motion.div className={(sidebarMode ? 'flex items-start gap-5' : 'flex flex-col gap-4') + boardHeight}>
      {activeHealth && (
        <PageTitle>
          {/* 窄窗保留总览与关系图的文字，阶段进度在下方项目头也能看见 */}
          <h1 className="flex min-w-0 items-baseline gap-2">
            <span className="hidden shrink-0 text-sm @xl:inline" style={{ color: 'var(--ink-muted)' }}>
              {_t('项目 ›')}
            </span>
            <ProjectSwitcherMenu
              current={activeHealth}
              open={openHealth}
              archived={archivedHealth}
              onSelect={selectProject}
              onMove={(a, o) => void moveProject(a, o)}
              onCreate={() => setShowCreateProject(true)}
            />
          </h1>
          {!sidebarMode && (
            <button type="button" aria-label={_t('新建项目')} title={_t('新建项目')} onClick={() => setShowCreateProject(true)}
              className="-mx-1 flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-btn)] px-2 text-xs text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] @sm:mx-0">
              <Plus size={13} /><span className="hidden @lg:inline">{_t('新建项目')}</span>
            </button>
          )}
          {openHealth.length > 0 && (
            <div className="flex h-7 shrink-0 items-stretch divide-x divide-[var(--hairline)] overflow-hidden rounded-[var(--radius-btn)] border border-[var(--hairline-strong)] bg-[var(--bg-surface)] text-xs text-[var(--ink-secondary)]">
              {overviewModes.map(({ mode, label, icon: Icon }) => (
                <button key={mode} type="button" aria-label={_t('项目') + label} aria-haspopup="dialog"
                  className="flex items-center gap-1 px-2 hover:bg-[var(--bg-hover)] focus-visible:-outline-offset-2"
                  onClick={e => {
                    overviewButton.current = e.currentTarget;
                    setOverview({ center: activeHealth.project.status === 'done' ? openHealth[0].project.id : activeHealth.project.id, mode, filter: 'all' });
                  }}>
                  <Icon size={14} className="hidden @sm:block" /><span><span className="hidden @sm:inline">{_t('项目')}</span>{label}</span>
                </button>
              ))}
            </div>
          )}
          {headerStatus && (
            <span className="hidden shrink-0 text-xs @2xl:inline" title={headerStatus} style={{ color: 'var(--ink-muted)' }}>
              {headerStatus}
            </span>
          )}
        </PageTitle>
      )}
      {activeProject?.status !== 'done' && <PageAction>
        <PageActionButton icon={Plus} label={_t('新建任务')} onClick={() => openTaskDialog()} />
      </PageAction>}
      {sidebarMode ? (
        <>
          <ProjectSidebar
            open={openHealth}
            archived={archivedHealth}
            selectedId={activeProject?.id ?? null}
            width={sidebarWidth}
            collapsed={sidebarCollapsed}
            onSelect={selectProject}
            onMove={(a, o) => void moveProject(a, o)}
            onCreate={() => setShowCreateProject(true)}
            onWidthChange={setSidebarWidth}
            onCollapsedChange={setSidebarCollapsed}
            onLayoutChange={setLayout}
          />
          <div className={'flex min-w-0 flex-1 flex-col gap-4' + boardHeight}>{projectContent}</div>
        </>
      ) : (
        projectContent
      )}

      {overview && openHealth.length > 0 && <Suspense fallback={null}>
        <ProjectOverview initial={overview} health={openHealth} tasks={tasks}
          onClose={() => { setOverview(undefined); overviewButton.current?.focus({ preventScroll: true }); }}
          origin={state => {
            setOverview(undefined);
            return { label: state.mode === 'grid' ? _t('多项目总览') : _t('项目关系'),
              projectTarget: { kind: 'tab', tab: studioTab, phase: milestoneFilter, overview: state } };
          }} onProject={(id, source) => {
            remember(id, { tab: 'milestones', phase: 'all' });
            setFocusedTarget(null);
            useSandglassStore.getState().openProject(id, null, 'milestones', source);
          }} />
      </Suspense>}

      {showCreateProject && <ProjectTemplateDialog onClose={() => setShowCreateProject(false)}
        onCreated={(p) => {
          selectProject(p.id);
          remember(p.id, { tab: p.milestones.length ? 'milestones' : 'board', phase: 'all' });
        }} />}
    </motion.div>
  );
}
