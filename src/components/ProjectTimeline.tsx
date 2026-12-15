import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Bot, CalendarDays, Check, ChevronRight, CircleCheck, ClipboardList, FileImage, Flag, History, ListFilter, ListPlus, Pencil, RotateCcw, Send } from 'lucide-react';
import { projectTimeline, type Activity, type TimelineItem } from '../domain/activity';
import { deliverySize, imageType } from '../domain/delivery';
import type { Deliverable, DeliveryMaterial, DeliveryRecord, Project } from '../domain/types';
import { useDialogCancel } from '../hooks/useDialogKeyboard';
import { targetFor } from '../platform/delivery';
import { useSandglassStore } from '../store/useSandglassStore';
import { formatTimeHHMM, isoDateOfTs, todayIso } from '../utils/date';
import { Dialog } from './Dialog';
import { DeliveryClose, DeliveryPreview, FileLabel } from './DeliveryMaterial';
import { DeliveryHistory } from './DeliveryHistory';
import { useMaterialThumbnail } from './useMaterialThumbnail';
import { Segmented } from './Segmented';
import { Select } from './Select';

import { t as _t } from '../i18n';
const store = useSandglassStore.getState;
const names = { delivery: _t('交付物'), phase: _t('阶段'), project: _t('项目'), task: _t('任务'), note: _t('笔记'), review: _t('复盘'), focus: '专注' };
const titles = { submit: _t('提交验收'), resubmit: _t('再次提交'), reject: _t('退回修改'), deliver: _t('确认交付'), finish: _t('阶段收尾'),
  reopen: _t('重开阶段'), create: _t('新建'), edit: _t('修改'), remove: _t('删除'), steps: _t('追加子步骤') };
const all = { phase: '', object: '', type: '', source: '' };
type Filters = typeof all;
type Page = { projectId: string | null; filters: Filters; single: boolean; selected?: string; limit: number; start?: number; receipt?: string };
const batch = 40;
const source = (r: TimelineItem) => r.legacy ? _t('未知') : r.agent || _t('本人');
const day = (date: string) => !date ? _t('日期未知') : date + (date === todayIso() ? _t(' · 今天') : '');
const time = (r: TimelineItem) => r.at ? formatTimeHHMM(r.at) : _t('时间未知');
const objectKey = (r: Activity) => r.object + ':' + r.objectId;
function label(r: Activity) {
  if (r.action === 'deliver' && !r.recordId) return _t('标记为已交付');
  if (r.action === 'edit' && r.changes.length === 1) return _t('修改') + r.changes[0].field.split(' · ')[0];
  return titles[r.action] + (['edit', 'create', 'remove'].includes(r.action) ? names[r.object] : '');
}
function brief(r: TimelineItem, record?: DeliveryRecord) {
  if (r.note) return r.note;
  if (record) return record.materials[0]?.name || record.note || record.notes[0]?.title || _t('查看交付清单');
  if (r.action === 'reject') return _t('未记录退回原因');
  if (r.action === 'steps') return _t('新增 ') + r.changes.length + _t(' 个子步骤');
  const c = r.changes[0];
  if (!c) return r.legacy ? _t('仅保留了当时的状态') : '';
  return c.before + ' → ' + c.after + (r.changes.length > 1 ? _t(' 等 ') + r.changes.length + _t(' 项') : '');
}

function ReceiptPreview({ project, receipt, file }: { project: Project; receipt: DeliveryRecord; file: DeliveryMaterial }) {
  const copy = !!file.kept;
  const picture = !!imageType(file);
  const stamp = useMemo(() => copy && file.size != null && file.modified != null ? { size: file.size, modified: file.modified } : undefined, [copy, file]);
  const { ref, src, clear } = useMaterialThumbnail(project.id, picture ? file : undefined, stamp, !copy, receipt.id);
  return <div className="mt-3 space-y-2">
    {picture && <div className="relative aspect-video overflow-hidden rounded-[var(--radius-md)] bg-[var(--badge-bg)]">
      <DeliveryPreview kind={file.kind} label={copy ? _t('放大交付副本') : _t('预览当前原件')} target={targetFor(project.id, file, receipt.id, copy)}>
        <span ref={ref} className="flex h-full items-center justify-center text-[var(--ink-muted)]">
          {src ? <img className="h-full w-full object-contain" alt={file.name} src={src} onError={clear} /> : <FileImage size={25} />}
        </span>
      </DeliveryPreview>
    </div>}
    <FileLabel m={file} stamp={(file.size != null ? deliverySize(file.size) + ' · ' : '') +
      (copy ? _t('交付副本') : picture ? _t('预览为当前原件，未留副本') : _t('仅记引用'))} />
  </div>;
}

function Detail({ item: r, project, record, card, related, follow, receipt, close }: {
  item: TimelineItem; project?: Project; record?: DeliveryRecord; card?: Deliverable; related?: TimelineItem;
  follow: (row: TimelineItem) => void; receipt: () => void; close: () => void;
}) {
  const task = useSandglassStore(s => r.object === 'task' || r.object === 'focus' ? s.tasks.find(t => t.id === r.objectId) : undefined);
  const note = useSandglassStore(s => r.object === 'note' && s.notes.find(n => n.id === r.objectId));
  const phase = project?.milestones.find(m => m.id === r.phaseId);
  const file = record?.materials.find(imageType) ?? record?.materials[0];
  const link = 'sg-link inline-flex items-center gap-1 text-xs';
  return <section aria-live="polite" aria-label={_t('记录详情')} className="min-w-0 rounded-[var(--radius-lg)] bg-[var(--bg-elevated)] p-4 text-[13px] [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-base font-semibold">{label(r)}</h3>
      {r.agent && <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent-soft)] px-1.5 py-0.5 text-xs text-[var(--accent-ink)]"><Bot size={13}/>{r.agent}</span>}
    </div>
    <p className="mt-1 text-xs text-[var(--ink-muted)]">{r.date || _t('日期未知')} · {time(r)}{!r.agent && (r.legacy ? _t(' · 来源未知') : _t(' · 本人'))}</p>
    {r.object !== 'delivery' && <h4 className="mt-3 border-t border-[var(--hairline)] pt-3 text-sm font-semibold">{r.title}</h4>}
    {r.object === 'delivery' && <p className="mt-2 font-medium">{record?.title ?? r.title}</p>}
    {record && <p className="mt-1 text-xs text-[var(--ink-muted)]">{!record.criteria ? _t('验收条件 · 当时未记录') :
      record.criteria.length ? _t('当时勾选 ') + record.criteria.filter(c => c.checkedOn).length + '/' + record.criteria.length + _t(' 条验收条件') : _t('当时未设验收条件')}
      {!!record.trace?.released.length && _t(' · 解除等待 ') + record.trace.released.length + _t(' 项')}
    </p>}
    {file && record && project && <ReceiptPreview key={record.id} project={project} receipt={record} file={file} />}
    {(r.note || record?.note || r.action === 'reject') && <div className="mt-3">
      <p className="mb-1 text-xs text-[var(--ink-muted)]">{r.action === 'reject' ? _t('退回原因') : record ? _t('验收说明') : r.action === 'finish' ? _t('阶段进度') : _t('提交说明')}</p>
      <p className="select-text whitespace-pre-wrap leading-relaxed">{record?.note || r.note || _t('当时没有填写原因')}</p>
    </div>}
    {r.legacy && !record && <p className="mt-3 text-xs text-[var(--ink-muted)]">{_t('旧记录只保留了状态，缺失的信息无法还原。')}</p>}
    {r.changes.filter(c => c.field !== '状态' || r.object !== 'delivery' || r.action === 'edit').map((c, i) =>
      <div key={i} className="mt-3">
        <h4 className="mb-1 font-medium">{c.field}</h4>
        <div className="grid select-text grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-[var(--radius-md)] bg-[var(--bg-surface)] p-3">
          <div className="min-w-0"><p className="text-[11px] text-[var(--ink-muted)]">{_t('修改前')}</p>{c.before}</div>
          <ArrowRight size={15} className="text-[var(--ink-muted)]"/>
          <div className="min-w-0 font-medium text-[var(--accent-ink)]"><p className="text-[11px] font-normal text-[var(--ink-muted)]">{_t('修改后')}</p>{c.after}</div>
        </div>
      </div>)}
    {related && <button type="button" className="mt-4 flex w-full items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--hairline-strong)] p-2.5 text-left text-xs hover:bg-[var(--bg-hover)]"
      onClick={() => follow(related)}>
      <span className="min-w-0"><span className="text-[var(--ink-muted)]">{_t('后续改动 ·')} {related.date} {time(related)} · {source(related)}</span>
        <b className="mt-1 block truncate font-medium">{label(related)} · {brief(related)}</b></span><ChevronRight size={15} className="shrink-0"/>
    </button>}
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hairline)] pt-3 empty:hidden">
      {record && <button className="px-btn-primary flex items-center gap-1.5 rounded-[var(--radius-btn)] bg-[var(--accent)] px-3 py-2 text-xs" onClick={receipt}>
        <ClipboardList size={14}/>{_t('查看当次清单')}</button>}
      {project && card && <button className={link} onClick={() => { close(); store().openDeliverable(project.id, card.id); }}>{_t('回到交付物')}<ArrowUpRight size={14}/></button>}
      {task && <button className={link} onClick={() => store().openTaskDialog({ taskId: task.id })}>{_t('查看当前任务')}<ArrowUpRight size={14}/></button>}
      {task && <span className="text-xs text-[var(--ink-muted)]">{_t('当前截止日')} {task.dueDate ?? _t('未设置')}</span>}
      {note && <button className={link} onClick={() => { close(); store().openNote(note.id); }}>{_t('查看笔记')}<ArrowUpRight size={14}/></button>}
      {project && (r.object === 'project' || r.object === 'phase') &&
        <button className={link} onClick={() => { close(); store().openProject(project.id, phase?.id, 'milestones'); }}>{phase ? _t('回到阶段') : _t('回到项目')}<ArrowUpRight size={14}/></button>}
      {r.object === 'review' && <button className={link} onClick={() => { close(); store().setReviewTab('day'); store().jumpTo('telemetry'); store().openReview('day', r.objectId); }}>{_t('查看复盘')}<ArrowUpRight size={14}/></button>}
    </div>
  </section>;
}

function TimelineFilters({ rows, project, filters, apply }: {
  rows: TimelineItem[]; project?: Project; filters: Filters; apply: (f: Filters) => void;
}) {
  const fields = useMemo(() => ({
    phase: new Map([['', _t('全部阶段')], ...project?.milestones.map(m => [m.id, m.title] as const) ?? []]),
    object: new Map([['', _t('全部对象')], ...rows.slice().reverse().map(r => [objectKey(r), r.title] as const)]),
    type: new Map([['', _t('全部类型')], ...rows.map(r => [r.action, titles[r.action]] as const)]),
    source: new Map([['', _t('全部来源')], ['user', _t('本人')], ['legacy', _t('来源未知')], ...(rows.some(r => r.agent) ? [['agent', _t('本地 Agent')] as const] : [])]),
  }), [rows, project]);
  return <>
    {(Object.keys(fields) as (keyof Filters)[]).map(k => <Select key={k} className="max-w-40" variant="chip" ariaLabel={fields[k].get('')!}
      value={filters[k]} options={Array.from(fields[k], ([value, label]) => ({ value, label }))}
      onChange={v => apply({ ...filters, [k]: v })}/>)}
    {Object.values(filters).some(Boolean) && <button className="sg-link text-xs" onClick={() => apply(all)}>{_t('清除筛选')}</button>}
  </>;
}


type Target = NonNullable<ReturnType<typeof store>['timeline']>;
export function ProjectTimeline() {
  const target = useSandglassStore(s => s.timeline);
  const close = useDialogCancel(!!target, () => store().showTimeline(null));
  return target && <Timeline key={target.agentId ?? target.cardId ?? target.projectId} target={target} close={close} />;
}

function Timeline({ target, close }: { target: Target; close: () => void }) {
  const saved = useSandglassStore(s => s.activity);
  const pending = useSandglassStore(s => s.pendingActivity);
  const notes = useSandglassStore(s => s.notes);
  const [page, setPage] = useState<Page>({ projectId: target.projectId, filters: { ...all, type: target.rejected ? 'reject' : '', source: target.agentId ? 'agent' : '' },
    single: !!target.cardId, selected: target.agentId, limit: batch });
  const project = useSandglassStore(s => s.projects.find(p => p.id === page.projectId));
  const initial = project?.deliverables.find(d => d.id === target.cardId);
  const [previous, setPrevious] = useState<Page[]>([]);
  const [narrow, setNarrow] = useState(() => window.innerWidth < 626);
  useLayoutEffect(() => {
    const resize = () => setNarrow(window.innerWidth < 626);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const list = useRef<HTMLDivElement>(null);
  const selectedButton = useRef<HTMLButtonElement>(null);
  const detailBox = useRef<HTMLDivElement>(null);
  const restore = useRef<{ scroll: number; control?: HTMLElement }[]>([]);
  function push(patch: Partial<Page>) {
    restore.current.push({ scroll: list.current?.scrollTop ?? 0, control: document.activeElement as HTMLElement });
    setPrevious(pages => [...pages, { ...page, start, selected: current?.id }]);
    setPage({ ...page, selected: current?.id, start, ...patch });
  }
  const back = () => returnToVersion();
  function returnToVersion(recordId?: string) {
    const last = previous.at(-1);
    if (!last) return close();
    // 点击页签跟随清单里选中的版本；Esc 则保持原来的筛选、滚动和选中行。
    const row = recordId && recordId !== current?.recordId ? entries.find(e => e.recordId === recordId) : undefined;
    setPage(row ? { ...last, selected: row.id, start: undefined, filters: filtered.includes(row) ? last.filters : all } : last);
    setPrevious(previous.slice(0, -1));
    const origin = restore.current.pop();
    requestAnimationFrame(() => {
      if (!row && origin && list.current) list.current.scrollTop = origin.scroll;
      (origin?.control?.isConnected ? origin.control : selectedButton.current)?.focus({ preventScroll: true });
    });
  }
  const rows = useMemo<TimelineItem[]>(() => project ? projectTimeline(project, saved, pending) :
    saved.filter(e => !e.projectId).map(e => ({ ...e, date: isoDateOfTs(e.at) })), [project, saved, pending]);
  const entries = useMemo(() => rows.filter(r => r.object === 'delivery' && r.objectId === target.cardId), [rows, target.cardId]);
  const { phase, object, type, source: by } = page.filters;
  const filtered = useMemo(() => (page.single ? entries : rows).filter((r: TimelineItem) =>
    (!phase || r.phaseId === phase) && (!object || objectKey(r) === object) && (!type || r.action === type) &&
    (!by || by === (r.legacy ? 'legacy' : r.agent ? 'agent' : 'user'))), [rows, entries, phase, object, type, by, page.single]);
  const selected = filtered.findIndex(r => page.selected ? r.id === page.selected :
    page.single && page.start === undefined && !!target.recordId && r.recordId === target.recordId);
  const current = filtered[Math.max(selected, 0)];
  const start = page.start ?? Math.floor(Math.max(0, selected) / batch) * batch;
  const count = start + page.limit;
  const visible = filtered.slice(start, count);
  let related: TimelineItem | undefined;
  // 任务可以迁移或解除项目归属。只在追查时跨出当前项目，仍按落盘顺序逐条前进。
  if (current?.object === 'task') {
    for (let i = saved.findIndex(e => e.id === current.id) - 1; i >= 0; i--) {
      const next = saved[i];
      if (next.object !== 'task' || next.objectId !== current.objectId) continue;
      related = rows.find(row => row.id === next.id) ?? { ...next, date: isoDateOfTs(next.at) };
      break;
    }
  } else {
    for (let i = rows.indexOf(current) - 1; i >= 0; i--) {
      const next = rows[i];
      if (!current.date || objectKey(next) !== objectKey(current)) continue;
      if (next.object === 'delivery' || next.changes.some(c => current.changes.some(a =>
        a.field.split(' · ')[0] === c.field.split(' · ')[0]))) {
        related = next;
        break;
      }
    }
  }
  const cards = useMemo(() => new Map(project?.deliverables.map(d => [d.id, d])), [project]);
  const records = useMemo(() => new Map(project?.deliverables.flatMap(d => (d.records ?? []).map(r => [r.id, r] as const))), [project]);
  const card = current?.object === 'delivery' ? cards.get(current.objectId) : undefined;
  const record = current?.recordId ? records.get(current.recordId) : undefined;
  const receiptCard = page.receipt && (page.receipt === 'latest' ? initial : card);
  const showing = receiptCard && project;
  const rejected = entries.filter(r => r.action === 'reject').length;
  function apply(filters: Filters) {
    setPage({ ...page, filters, selected: undefined, start: 0, limit: batch });
    if (list.current) list.current.scrollTop = 0;
  }
  useLayoutEffect(() => {
    const el = selectedButton.current;
    if (el && list.current) {
      const parent = list.current.getBoundingClientRect(), row = el.getBoundingClientRect();
      if (row.top < parent.top || row.bottom > parent.bottom) el.scrollIntoView({ block: 'nearest' });
    }
    if (detailBox.current) detailBox.current.scrollTop = 0;
  }, [current?.id, page.receipt]);
  const tabs = page.single && (initial?.records?.length || initial?.status === 'delivered') ?
    <Segmented label={_t('交付详情')} value="历程"
      options={[{ key: '清单', label: '清单' }, { key: '历程', label: '历程' }]}
      onChange={v => { if (v === '清单') push({ receipt: current?.recordId ?? 'latest' }); }} /> : null;
  const title = page.single ? initial?.title : project ? _t('项目历程') : _t('本地 Agent 改动');
  const details = current && <Detail key={current.id} item={current} project={project} card={card} record={record} related={related} close={close}
    follow={row => {
      if (filtered.includes(row)) setPage({ ...page, selected: row.id, start: visible.includes(row) ? start : undefined });
      else push({ projectId: row.projectId, selected: row.id, start: undefined, filters: { ...all, object: objectKey(row) }, limit: batch });
    }} receipt={() => push({ receipt: current.recordId })} />;
  return <Dialog open containFocus size="lg" ariaLabel={showing ? _t('交付清单') : page.single ? _t('交付历程') : title} onClose={back}>
    {receiptCard && project ? <DeliveryHistory card={receiptCard} project={project} notes={notes} close={back}
      recordId={page.receipt === 'latest' ? undefined : page.receipt} onTimeline={tabs ? returnToVersion : undefined}
      repeat={() => { close(); store().openDeliveryCheck(project.id, receiptCard.id); }} /> :
      <div className="flex min-h-0 flex-col gap-3 p-4 @container min-[626px]:h-[min(80vh,638px)]">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
              <span className="size-2 shrink-0 rounded-[var(--radius-bar)]" style={{ background: project?.color ?? 'var(--accent)' }}/>
              <span className="truncate">{project?.title ?? (current?.object === 'task' ? _t('无项目') : _t('设置'))}{page.single && current?.phaseId ? ' › ' + (project?.milestones.find(m => m.id === current.phaseId)?.title ?? _t('原阶段已移除')) : ''}</span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <h2 className="truncate text-[22px] font-bold" style={{ fontFamily: 'var(--font-display)' }} title={title}>{title}</h2>
              {page.single && initial?.status === 'delivered' && <span className="flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--success-soft)] px-1.5 py-0.5 text-xs text-[var(--success)]"><CircleCheck size={13}/>{_t('已交付')}</span>}
            </div>
          </div>
          {previous.length > 0 && <button className="sg-link flex items-center gap-1 text-xs" onClick={back}><ArrowLeft size={14}/>{_t('返回')}</button>}
          {tabs}<DeliveryClose close={close}/>
        </header>
        <div className="flex flex-wrap items-center gap-2 border-y border-[var(--hairline)] py-2 text-xs">
          {page.single ? <>
            <button aria-pressed={!type} className="rounded-[var(--radius-sm)] bg-[var(--badge-bg)] px-2 py-1.5 aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent-ink)]" onClick={() => apply(all)}>全部 {entries.length}</button>
            {!!rejected && <button aria-pressed={type === 'reject'} className="flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--badge-bg)] px-2 py-1.5 aria-pressed:bg-[var(--danger-soft)] aria-pressed:text-[var(--danger)]"
              onClick={() => apply({ ...all, type: 'reject' })}><RotateCcw size={13}/>{_t('只看退回')} {rejected}</button>}
            <button className="sg-link ml-auto flex items-center gap-1" onClick={() => push({ single: false, filters: all, selected: current?.id, start: undefined, limit: batch })}><ListFilter size={14}/>{_t('整个项目')}<ChevronRight size={13}/></button>
          </> : <><TimelineFilters rows={rows} project={project} filters={page.filters} apply={apply}/><span className="ml-auto text-[var(--ink-muted)]">{_t('{0} 条', [filtered.length])}</span></>}
        </div>
        {!current ? <div className="my-auto py-10 text-center text-sm text-[var(--ink-muted)]">
          {rows.length && !page.single ? _t('没有符合筛选条件的记录') : _t('还没有可查看的记录')}
          {pending.length > 0 && <p className="mt-2 text-xs">{_t('改动保存成功后会显示在这里')}</p>}
        </div> : <div className="grid min-h-0 flex-1 gap-3 overflow-auto @min-[560px]:grid-cols-2 @min-[560px]:overflow-hidden">
          <div className="min-h-0 min-w-0 space-y-1 @min-[560px]:max-h-[510px] @min-[560px]:overflow-auto" ref={list}>
            {start > 0 && <button className="sg-link w-full py-2 text-xs" onClick={() => setPage({ ...page, start: start - batch, limit: page.limit + batch })}>{_t('加载较新记录（剩余')} {start}）</button>}
            {visible.map((r, i) => {
              const selected = current === r;
              const reject = r.action === 'reject', done = r.action === 'deliver' || r.action === 'finish';
              const sent = r.action === 'submit' || r.action === 'resubmit';
              const Icon = r.agent ? Bot : reject ? RotateCcw : sent ? Send : done ? (r.object === 'phase' ? Flag : Check) : r.action === 'steps' ? ListPlus :
                r.legacy ? History : r.changes[0]?.field === '截止日期' ? CalendarDays : Pencil;
              const summary = brief(r, r.recordId ? records.get(r.recordId) : undefined);
              return <div key={r.id}>
                {(!i || visible[i - 1].date !== r.date) && <div className="flex items-center gap-2 py-1.5 text-xs font-medium text-[var(--ink-muted)]">{day(r.date)}<span className="h-px flex-1 bg-[var(--hairline)]"/></div>}
                <div className="relative flex items-start gap-1.5">
                  {visible[i + 1]?.date === r.date && <span className="absolute -bottom-4 left-3 top-6 w-px bg-[var(--hairline-strong)]"/>}
                  <span className={'relative mt-2.5 grid size-6 shrink-0 place-items-center rounded-full ' + (reject ? 'bg-[var(--danger-soft)] text-[var(--danger)]' : done ? 'bg-[var(--accent)] text-[var(--on-accent)]' : sent ? 'bg-[var(--bg-elevated)] text-[var(--progress)]' : 'bg-[var(--bg-elevated)] text-[var(--accent-ink)]')}><Icon size={14}/></span>
                  <button type="button" aria-pressed={selected} ref={selected ? selectedButton : undefined}
                    className={'min-w-0 flex-1 rounded-[var(--radius-md)] px-2.5 py-2 text-left hover:bg-[var(--bg-hover)] ' + (selected ? reject ? 'bg-[var(--danger-soft)]' : 'bg-[var(--accent-soft)]' : '')}
                    onClick={() => setPage({ ...page, start, selected: r.id })}>
                    <span className="flex items-center justify-between gap-1 text-[13px]"><b className={'truncate font-semibold ' + (reject ? 'text-[var(--danger)]' : '')}>{label(r)}</b>
                      <span className="shrink-0 text-[11px] tabular-nums text-[var(--ink-muted)]">{!page.single && source(r) + '  '}{time(r)}</span></span>
                    <span className="mt-0.5 block truncate text-xs text-[var(--ink-secondary)]" title={summary}>{!page.single && r.title + ' · '}{summary}</span>
                  </button>
                </div>
                {selected && narrow && <div className="ml-7 mt-2">{details}</div>}
              </div>;
            })}
            {count < filtered.length && <button className="sg-link w-full py-2 text-xs" onClick={() => setPage({ ...page, start, limit: page.limit + batch })}>{_t('加载更早记录（剩余')} {filtered.length - count}）</button>}
          </div>
          {!narrow && <div className="min-w-0 overflow-auto" ref={detailBox}>{details}</div>}
        </div>}
      </div>}
  </Dialog>;
}


export function AgentHistory() {
  const saved = useSandglassStore(s => s.activity);
  const projects = useSandglassStore(s => s.projects);
  const [limit, setLimit] = useState(4);
  const rows = useMemo(() => saved.filter(e => e.agent), [saved]);
  if (!rows.length) return null;
  return <section className="mb-4 mt-2 rounded-[var(--radius-lg)] bg-[var(--bg-elevated)] p-3 text-xs">
    <h3 className="mb-2 font-semibold">{_t('最近改动')}</h3>
    {rows.slice(0, limit).map(r => <button type="button" key={r.id} className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-2 text-left hover:bg-[var(--bg-hover)]"
      onClick={e => { e.currentTarget.focus({ preventScroll: true }); store().showTimeline({ projectId: r.projectId, agentId: r.id }); }}>
      <Bot size={15}/><span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{label(r)} · {r.title}</span>
        <span className="mt-1 block truncate text-[var(--ink-muted)]">{r.agent} · {projects.find(p => p.id === r.projectId)?.title ?? _t('无所属项目')}</span>
      </span>
      <span className="text-[var(--ink-muted)]">{isoDateOfTs(r.at)} · {formatTimeHHMM(r.at)}</span><ChevronRight size={14}/>
    </button>)}
    {rows.length > 4 && <button type="button" className="sg-link mt-2" onClick={() => setLimit(limit >= rows.length ? 4 : limit + 20)}>{limit >= rows.length ? _t('收起') : _t('查看更多')}</button>}
  </section>;
}
