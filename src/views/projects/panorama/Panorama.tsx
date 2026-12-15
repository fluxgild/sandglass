import { useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, FolderKanban, SearchX } from 'lucide-react';
import { EmptyState } from '../../../components/EmptyState';
import { buildPanorama, deliveryKey, filterPanorama, focusBranch, focusChoices, initialBranches, type MapFocus, type MapSignal, type MapFilter, type MapLayout, type PanoramaReturn } from '../../../domain/panorama';
import type { Project } from '../../../domain/types';
import type { ProjectWork } from '../../../domain/workProgress';
import { indexWaits, waitTarget } from '../../../domain/waiting';
import { useDialogEscape } from '../../../hooks/useDialogKeyboard';
import { WaitPath } from '../WaitPath';
import { useLocalPref } from '../../../hooks/useLocalPref';
import { useReleasedTasks } from '../../../hooks/useReleasedTasks';
import { useToday } from '../../../hooks/useToday';
import { useSandglassStore } from '../../../store/useSandglassStore';
import type { NavigationOrigin } from '../../../store/types';
import { arrange } from './layout';
import { MapDetails, type Editors } from './MapDetails';
import { MapNode, type Inspect } from './MapNode';
import { MapFoot, MapTools } from './MapTools';
import { useMapViewport } from './useMapViewport';
import './panorama.css';

import { t } from '../../../i18n';
const isMapLayout = (v: unknown): v is MapLayout => v === 'down' || v === 'side' || v === 'outline' || v === 'across';

export default function Panorama({ ref, project, work, restore, milestoneFilter, setMilestoneFilter, pendingDelivery, clearDelivery, ...editors }: Editors & {
  work: ProjectWork;
  ref: React.Ref<() => PanoramaReturn>;
  setMilestoneFilter?: (id: string) => void;
  project: Project; restore?: PanoramaReturn; milestoneFilter: string; pendingDelivery?: string; clearDelivery: () => void;
}) {
  const tasks = useSandglassStore(s => s.tasks);
  const projects = useSandglassStore(s => s.projects);
  const ready = useReleasedTasks(project.id);
  const today = useToday();
  const allPhases = useMemo(() => buildPanorama(project, projects, tasks, work), [project, projects, tasks, work]);
  const phases = useMemo(() => milestoneFilter === 'all' ? allPhases :
    allPhases.filter(p => p.phase?.id === milestoneFilter), [allPhases, milestoneFilter]);
  const [preference, saveLayout] = useLocalPref('sandglass.phases.layout', 'down', isMapLayout);
  const [layout, setLayout] = useState(restore?.layout ?? preference);
  const [expanded, setExpanded] = useState(() => new Set(restore?.expanded ?? initialBranches(phases)));
  const [filter, setFilter] = useState<MapFilter>(restore?.filter ?? 'all');
  const [query, setQuery] = useState(restore?.query ?? '');
  const [detail, setDetail] = useState<string>();
  const [filteredOpen, setFilteredOpen] = useState(() => restore?.filteredOpen && new Set(restore.filteredOpen));
  const canvas = useMapViewport(restore);
  const marker = useId();
  const [focus, setFocus] = useState(restore?.focus);
  const focusKey = focus?.key;
  const tracing = !!focus;
  const branch = useMemo(() => focusKey ? focusBranch(phases, focusKey, project.id) : undefined, [phases, focusKey, project.id]);
  const phase = branch?.source;
  const choices = useMemo(() => phase && focus?.signal ? focusChoices(phase, focus.signal) : [], [phase, focus?.signal]);
  const waits = useMemo(() => tracing || work.blocked ? indexWaits(projects, tasks) : undefined, [tracing, work.blocked, projects, tasks]);
  const direct = focus && focus.steps.length === 1 && focus.back.source !== focus.key && !focus.signal
    ? waits?.get(focus.steps[0].key)?.target : undefined;
  const shown = useMemo(() => branch ? [branch.phase] : filterPanorama(phases, filter, query), [branch, phases, filter, query]);
  const allKeys = useMemo(() => shown.flatMap(p => [p.key, ...p.children.map(g => g.key)]), [shown]);
  const allOpen = useMemo(() => new Set(allKeys), [allKeys]);
  const filtering = filter !== 'all' || !!query.trim();
  const open = branch ? allOpen : filtering ? filteredOpen ?? allOpen : expanded;
  const changeOpen = filtering ? setFilteredOpen : setExpanded;
  const graph = useMemo(() => arrange(shown, open, layout, canvas.width), [shown, open, layout, canvas.width]);
  const current = allPhases.find(p => p.current);
  const selected = detail && (phases.find(p => p.key === detail) ?? phases.flatMap(p => p.children).find(g => g.key === detail)
    ?? graph.byKey.get(detail)?.item);
  const focusNext = useRef<string | null>(null);
  const scrollBack = useRef<Pick<PanoramaReturn, 'left' | 'top' | 'source' | 'traceSource'> & { selector?: string } | undefined>(restore);
  const focusPath = useRef(false);
  const resetTop = useRef(false);
  const firstView = useRef(!restore);
  const keep = useRef<{ key: string; x: number; y: number } | null>(null);
  const beforeSearch = useRef(restore?.beforeSearch);
  const source = useRef<HTMLElement | null>(null);
  const store = useSandglassStore.getState;

  const setZoom = canvas.setZoom;
  useLayoutEffect(() => {
    if (!focus || branch) return;
    scrollBack.current = focus.back;
    setLayout(focus.back.layout);
    setZoom(focus.back.zoom);
    setFocus(undefined);
  }, [focus, branch, setZoom]);

  useLayoutEffect(() => {
    if (focus && !branch) return;
    const el = canvas.viewport.current!;
    const back = scrollBack.current;
    if (el.clientWidth && canvas.width !== el.clientWidth) return;
    if (back) {
      el.scrollLeft = back.left;
      el.scrollTop = back.top;
      const original = back.traceSource && el.querySelector<HTMLElement>('[data-trace-source]');
      if (original) original.focus({ preventScroll: true });
      else if (back.source) canvas.focusNode(back.source, back.selector);
      scrollBack.current = undefined;
    } else if (focusPath.current && focus) {
      const box = graph.byKey.get(focus.key);
      if (box) {
        canvas.locate(box);
        // 给下方的第一跳留出空间，窄窗口也能直接看到来源。
        el.scrollTop = Math.max(0, box.y * canvas.zoom - Math.max(4, el.clientHeight - 244));
        if (focus.steps.length > 1 || direct) {
          el.scrollTop = graph.height * canvas.zoom;
          el.querySelector<HTMLElement>(t('[aria-label="等待路径"] button'))?.focus({ preventScroll: true });
        }
      }
      focusPath.current = false;
    } else if (keep.current) {
      const { key, x, y } = keep.current;
      const box = graph.byKey.get(key);
      if (box) {
        el.scrollLeft = (box.x + box.w / 2) * canvas.zoom - x;
        el.scrollTop = box.y * canvas.zoom - y;
      }
      keep.current = null;
    } else if (focusNext.current) {
      const box = graph.byKey.get(focusNext.current);
      if (box) canvas.locate(box);
      focusNext.current = null;
    } else if (resetTop.current) {
      el.scrollTop = filtering ? 0 : beforeSearch.current?.top ?? 0;
      el.scrollLeft = filtering ? 0 : beforeSearch.current?.left ?? 0;
      resetTop.current = false;
    } else if (firstView.current && el.clientHeight) {
      const box = current && graph.byKey.get(current.key);
      if (box && (box.y > el.clientHeight * 0.45 || box.x + box.w > el.clientWidth || el.clientHeight < 330)) {
        el.scrollTop = Math.max(0, box.y - 24);
        el.scrollLeft = box.x + box.w / 2 - el.clientWidth / 2;
      }
      firstView.current = false;
    }
  });

  useLayoutEffect(() => {
    if (!pendingDelivery) return;
    clearDelivery();
    setFocus(undefined);
    const key = deliveryKey(pendingDelivery);
    const phase = phases.find(p => p.children.some(g => g.key === key));
    if (!phase) return;
    setQuery('');
    setFilter('all');
    setExpanded(previous => new Set([...previous, phase.key]));
    focusNext.current = key;
  }, [pendingDelivery, clearDelivery, phases]);

  // 批量展开或切换排布时优先保留正在看的阶段，单点操作则固定被点击的节点。
  function preserve(key?: string) {
    const el = canvas.viewport.current!;
    const zoom = canvas.zoom;
    const position = (b: typeof graph.boxes[number]) => ({
      key: b.item.key, x: (b.x + b.w / 2) * zoom - el.scrollLeft, y: b.y * zoom - el.scrollTop,
    });
    if (key) {
      keep.current = position(graph.byKey.get(key)!);
      return;
    }
    let nearest, distance = Infinity;
    for (const box of graph.boxes) {
      if (box.item.kind !== 'phase') continue;
      const point = position(box);
      const visible = point.y >= 0 && point.y < el.clientHeight && point.x >= 0 && point.x < el.clientWidth;
      if (box.item.current && visible) { nearest = point; break; }
      const d = Math.abs(point.y) + Math.abs(point.x - el.clientWidth / 2);
      if (d < distance) { nearest = point; distance = d; }
    }
    if (nearest) keep.current = { ...nearest, y: Math.max(0, Math.min(nearest.y, el.clientHeight - 60)) };
  }

  // 只在离开全景时读取滚动位置，切换列表和跨项目跳转共用同一份视角。
  function snapshot(source?: string): PanoramaReturn {
    const el = canvas.viewport.current!;
    return {
      layout, focus, expanded: [...expanded], filteredOpen: filteredOpen && [...filteredOpen], filter, query,
      zoom: canvas.zoom, left: el.scrollLeft, top: el.scrollTop, source,
      beforeSearch: filtering ? beforeSearch.current : undefined,
    };
  }
  useImperativeHandle(ref, () => snapshot);
  function origin(key: string, traceSource?: string): NavigationOrigin {
    return { label: t('全景'), projectTarget: { kind: 'tab', tab: 'milestones', phase: milestoneFilter, panorama: { ...snapshot(key), traceSource } } };
  }
  function showDetails(key: string, trigger: HTMLButtonElement) {
    source.current = trigger;
    setDetail(key);
  }
  const inspect: Inspect = (item, trigger, action) => {
    if (item.kind !== 'task') return showDetails(item.key, trigger);
    const on = item.task.waitingOn;
    const from = origin(item.key);
    if (action === 'wait' && on && waitTarget(on, tasks, projects)) {
      if (on.kind === 'deliverable') return store().openDeliverable(on.projectId, on.id, from);
      return store().openTaskDialog({ taskId: on.id, origin: from });
    }
    store().openTaskDialog({ taskId: item.task.id, origin: from });
  };
  function close() {
    setDetail(undefined);
    if (source.current?.isConnected) source.current.focus({ preventScroll: true });
    else if (detail) canvas.focusNode(detail);
  }
  function search(f: MapFilter, q: string) {
    const el = canvas.viewport.current!;
    if (!filtering) beforeSearch.current = { top: el.scrollTop, left: el.scrollLeft };
    resetTop.current = true;
    setFilteredOpen(undefined);
    setFilter(f);
    setQuery(q);
  }
  function jump() {
    const term = query.trim().toLocaleLowerCase();
    const matches = (s: string) => s.toLocaleLowerCase().includes(term);
    for (const phase of shown) {
      if (matches(phase.title)) return canvas.locate(graph.byKey.get(phase.key)!);
      for (const group of phase.children) {
        const hit = matches(group.title) ? group : group.children.find(l =>
          matches(l.title) || (l.kind === 'task' && matches(l.task.waitingFor ?? '')));
        if (!hit) continue;
        const box = graph.byKey.get(hit.key);
        if (box) return canvas.locate(box);
        focusNext.current = hit.key;
        const next = new Set(open).add(phase.key);
        if (hit !== group) next.add(group.key);
        return changeOpen(next);
      }
    }
    if (graph.boxes.length) canvas.locate(graph.boxes[0]);
  }
  function toggle(key: string) {
    preserve(key);
    const next = new Set(open);
    if (next.has(key)) next.delete(key); else next.add(key);
    changeOpen(next);
  }
  function start(key: string, signal?: MapSignal | 'impact', triggerKey?: string) {
    const pick = signal && signal !== 'impact' ? signal : undefined;
    const from = pick && phases.find(p => p.key === key);
    const selected = pick && from ? focusChoices(from, pick)[0] : key;
    const path = focusBranch(phases, selected, project.id);
    if (!path) return;
    const step = signal === 'impact' ? { key: path.step.key, direction: 'impact' as const } : path.step;
    if (signal === 'impact' && focus?.key === key) {
      // 点击起点是返回这条分支，不是一条新的依赖边。
      const previous = focus.steps.findIndex(s => s.key === step.key && s.direction === 'impact');
      return selectPath({ ...focus, steps: previous < 0 ? [focus.steps[0], step] : focus.steps.slice(0, previous + 1) });
    }
    const el = canvas.viewport.current!;
    const back = focus?.back ?? { source: triggerKey ?? key, selector: '[data-signal="' + (signal ?? 'wait') + '"]',
      left: el.scrollLeft, top: el.scrollTop, zoom: canvas.zoom, layout };
    selectPath({ signal: pick, key: selected, back, steps: [step] });
    if (!focus && (canvas.zoom < .75 || canvas.zoom > 1.25)) canvas.setZoom(1);
  }
  function selectPath(next: MapFocus) {
    focusPath.current = true;
    setFocus(next);
  }
  function back() {
    if (!focus) return;
    if (focus.steps.length > 1) return selectPath({ ...focus, steps: focus.steps.slice(0, -1) });
    scrollBack.current = focus.back;
    setLayout(focus.back.layout);
    canvas.setZoom(focus.back.zoom);
    setFocus(undefined);
  }
  useDialogEscape(!!focus, back);
  const index = focus ? choices.indexOf(focus.key) : -1;
  function move(delta: number) {
    if (!focus || !phase) return;
    const key = choices[(Math.max(index, 0) + delta + choices.length) % choices.length];
    const path = focusBranch([phase], key, project.id);
    if (path) selectPath({ ...focus, key, steps: [path.step] });
  }
  const breadcrumb = focus && [project.title, phase?.title ?? t('阶段已变动'),
    ...focus.steps.slice(0, -1).map(step => waits?.get(step.key)?.item.title ?? t('已移除'))].join(' / ');
  const zoom = canvas.zoom;
  const anchor = focus && graph.byKey.get(focus.key);
  // 侧向树的任务在右边，单列横排在左边。来源跟随任务所在列，避免接在无关节点下方。
  const offset = anchor && (layout === 'side' || layout === 'across')
    ? (anchor.x + anchor.w / 2 - graph.width / 2) * zoom : 0;
  const pathWidth = Math.min(canvas.width, direct ? 760 : offset ? 396 : 504);
  const pathLeft = Math.min(canvas.width - pathWidth, Math.max(0, (canvas.width - pathWidth) / 2 + offset));
  return <section className="sg-panorama" aria-label={t('阶段全景图')} data-map-layout={layout}>
    <MapTools layout={layout} setLayout={next => {
      if (layout === next) return;
      if (focus) focusPath.current = true;
      else { preserve(); saveLayout(next); }
      setLayout(next);
    }} filter={filter} setFilter={f => search(f, query)} query={query} setQuery={q => search(filter, q)} jump={jump}
      focusTools={focus && <>
        <button type="button" className="sg-map-icon sg-link" onClick={back} title={t('Esc 逐层返回')}>
          <ArrowLeft size={14}/>{focus.steps.length > 1 ? t('返回上一步') : t('返回全景')}</button>
        <span className="min-w-16 flex-1 truncate" title={breadcrumb}>{breadcrumb}</span>
        {choices.length > (index < 0 ? 0 : 1) && <>
          <button type="button" className="sg-map-icon" aria-label={t('上一项')} onClick={() => move(-1)}><ChevronLeft size={14}/></button>
          <span className="font-mono-num" aria-live="polite">{index + 1} / {choices.length}</span>
          <button type="button" className="sg-map-icon" aria-label={t('下一项')} onClick={() => move(index < 0 ? 0 : 1)}><ChevronRight size={14}/></button>
        </>}
      </>}
      ready={ready.length} showReady={trigger => showDetails('ready', trigger)}
      current={current && (() => {
        if (milestoneFilter !== 'all' && current.phase && current.phase.id !== milestoneFilter) {
          setMilestoneFilter?.(current.phase.id);
          return;
        }
        search('all', '');
        resetTop.current = false;
        setExpanded(new Set([...expanded, current.key]));
        focusNext.current = current.key;
      })}
      level={level => {
        if (level === 'default') focusNext.current = initialBranches(shown)[0] ?? null;
        else preserve();
        changeOpen(new Set(level === 'all' ? allKeys : level === 'group' ? shown.map(p => p.key) :
          level === 'default' ? initialBranches(shown) : []));
      }}/>
    <div ref={canvas.viewport} className="sg-map-viewport" tabIndex={0} aria-label={t('全景画布')} role="region" {...canvas.dragProps}>
      {!shown.length ? <EmptyState icon={filtering ? SearchX : FolderKanban} className="py-16">
        {filtering ? <>{t('未找到符合条件的内容')}<button type="button" className="sg-link ml-2" onClick={() => search('all', '')}>{t('显示全部')}</button></> :
          t('可以新增阶段或交付物，也可以从模板追加')}
      </EmptyState> :
      <div className="mx-auto overflow-hidden" style={{ width: graph.width * zoom, height: graph.height * zoom }}>
        <div className="sg-map-world" style={{ width: graph.width, height: graph.height, transform: 'scale(' + zoom + ')' }}>
          <svg aria-hidden="true" className="pointer-events-none absolute inset-0" width={graph.width} height={graph.height}>
            <defs><marker id={marker} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
              <path d="M0 0 L6 3 L0 6" fill="var(--warning)"/>
            </marker></defs>
            {graph.edges.map((edge, i) => <path key={i} className="sg-map-wire" data-tone={edge.tone} d={edge.d}
              markerEnd={edge.tone === 'wait' ? 'url(#' + marker + ')' : undefined}/>)}
          </svg>
          {graph.root && <div className="sg-map-root" style={{ left: graph.root.x, top: graph.root.y, width: graph.root.w }}>
            <FolderKanban size={15} className="shrink-0" />
            <strong className="min-w-0 truncate" title={project.title}>{project.title}</strong>
          </div>}
          {graph.boxes.map(box => <MapNode key={box.item.key} waits={waits} projectId={project.id} projects={projects} today={today} box={box} open={open.has(box.item.key)}
            toggle={() => toggle(box.item.key)} inspect={inspect} focused={!!branch} focus={start}/>)}
        </div>
      </div>}
      {focus && waits && <div className="sticky cursor-auto px-3 pb-4" style={{ width: pathWidth, left: pathLeft, marginLeft: pathLeft }}>
        {direct ? <div className="sg-impact">
          <WaitPath summary nodes={waits} steps={[{ key: direct.key, direction: 'impact' }]} traceSource={restore?.traceSource}
            origin={key => origin(focus.key, key)} />
        </div> : branch?.group.delivery && focus.key === branch.group.key && focus.steps.length === 1 && focus.steps[0].direction === 'wait' ?
          <div className="flex flex-wrap justify-center gap-4 text-xs">
            <button type="button" className="sg-link" onClick={e => showDetails(focus.key, e.currentTarget)}>{t('查看验收与交付')}</button>
            {!!branch.group.waiters.length && <button type="button" className="sg-link"
              onClick={() => start(focus.key, 'impact')}>
              {t('谁在等它 ·')} {branch.group.waiters.length}</button>}
          </div> : <WaitPath attached={!!branch} nodes={waits} steps={focus.steps} traceSource={restore?.traceSource} origin={key => origin(focus.key, key)}
          advance={step => selectPath({ ...focus, steps: [...focus.steps, step] })}/>}
      </div>}
    </div>
    <MapFoot zoom={zoom} scale={canvas.scale} fit={() => canvas.fit(graph.width, graph.height)}
      branches={shown.filter(p => p.children.length && open.has(p.key)).length} total={shown.length}/>
    {detail && (selected || detail === 'ready') && <MapDetails {...editors} project={project} item={selected || undefined}
      ready={detail === 'ready' ? ready : undefined} origin={origin(detail)} close={close}/>}
  </section>;
}
