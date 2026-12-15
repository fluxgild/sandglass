import { MarkdownField } from '../../components/MarkdownField';
import { pathForDisplay } from '../../domain/localPath';
import { Mark } from '../../components/DeliveryMaterial';
import { imageType, materialDirectory } from '../../domain/delivery';
import { useDeliveryDraft } from './useDeliveryDraft';
import { isoDateOfTs } from '../../utils/date';
import { ProjectLinkKind } from '../../components/ProjectLinkKind';
import { TaskCheck } from './TaskCheck';
import { LocalMaterial } from './LocalMaterial';
import { MaterialReuse } from './MaterialReuse';
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Columns2, List, ChevronDown, ChevronRight, NotebookPen, Pencil, Trash2 } from 'lucide-react';
import { StatusMark } from '../../components/StatusMark';
import { countsForProgress, type ProjectWork } from '../../domain/workProgress';
import { waitersOf } from '../../domain/waiting';
import { Select } from '../../components/Select';
import { DELIVERABLE_OPTIONS } from '../../components/statusOptions';
import { deliverableMaterials, deliverableNotes, isNoteEvidence, type DeliverableInput } from '../../domain/deliverables';
import type { Deliverable, Project, Task } from '../../domain/types';
import { useSandglassStore } from '../../store/useSandglassStore';
import type { NavigationOrigin } from '../../store/types';
import { displayUrl, openMaterial } from './shared';

import { t as _t } from '../../i18n';
const iconButton = 'shrink-0 rounded-[var(--radius-sm)] p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-hover)]';
const item = 'flex min-w-0 items-center gap-2 py-1 text-[12.5px]';
const mmdd = (iso: string) => iso.slice(5);
const itemButton = 'flex min-w-0 items-center gap-2 text-left hover:text-[var(--accent-ink)]';

/** 卡内的小节：小号灰字标题，不加框；右侧是这一节的编辑入口 */
function Part({ label, action, children }: { label: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <section>
      <div className="flex items-center justify-between gap-2">
        <h4 className="sg-label">{label}</h4>
        {action}
      </div>
      {children}
    </section>
  );
}

function EvidenceTag() {
  return <span className="shrink-0 rounded-[var(--radius-sm)] bg-[var(--accent-soft)] px-1.5 text-[10.5px] leading-[18px] text-[var(--accent-ink)]">{_t('依据')}</span>;
}

export function DeliverableCard({ project, item: d, tasks, work, waiting, target, edit, panoramaOrigin }: {
  work?: ProjectWork; waiting?: Task[];
  project: Project; item: Deliverable; tasks: Task[]; target?: { sourceId?: string };
  panoramaOrigin?: NavigationOrigin;
  edit: (section: 'title' | 'materials' | 'criteria', origin: HTMLElement) => void;
}) {
  const notes = useSandglassStore(s => s.notes);
  const store = useSandglassStore.getState;
  const [expanded, setExpanded] = useState(!!target || !!panoramaOrigin);
  const status = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const region = useId();
  const materials = deliverableMaterials(project, d);
  const draft = useDeliveryDraft(project.id, d);
  const picked = draft.ids(materials);
  const [grid, setGrid] = useState(false);
  const locals = materials.filter(m => m.kind !== 'link');
  const pictures = locals.filter(imageType);
  const showFiles = (d.status === 'review' && locals.length > 0) || (d.status !== 'delivered' && pictures.length > 0);
  const compare = pictures.length > 1 || new Set(locals.map(m => pathForDisplay(m.value).split('/').pop())).size < locals.length;
  const canReview = d.status === 'review' && project.status !== 'done';
  const compact = !expanded && !grid && materials.length > 3;
  const visibleMaterials = compact ? [...pictures, ...locals.filter(m => !imageType(m))].slice(0, 3) : materials;
  const projects = useSandglassStore(s => s.projects);
  const waiters = waiting ?? waitersOf('deliverable', d.id, tasks, project.id);
  const own = work?.deliveriesById.get(d.id) ?? tasks.filter(t => t.projectId === project.id && t.deliverableId === d.id);
  const counted = own.filter(countsForProgress);
  const blocked = own.find(t => work?.blockedIds.has(t.id));
  const relatedTasks = [...own.filter(t => !waiters.includes(t)), ...waiters];
  const relatedNotes = deliverableNotes(notes, project.id, d.id);
  const checked = d.criteria.filter(c => c.checkedOn).length;
  const latest = d.records?.at(-1);
  const evidence = latest ? latest.materials.length + latest.notes.length : materials.filter(m => m.evidence).length + relatedNotes.filter(n => isNoteEvidence(n, d.id)).length;
  const deliveredOn = latest?.confirmedAt ? isoDateOfTs(latest.confirmedAt) : d.statusHistory[d.statusHistory.length - 1]?.date;

  useLayoutEffect(() => { if (target) setExpanded(true); }, [target]);
  useLayoutEffect(() => {
    if (!target || !expanded) return;
    const entity = target.sourceId && Array.from(card.current?.querySelectorAll<HTMLElement>('[data-source]') ?? []).find(el => el.dataset.source === target.sourceId);
    const focus = entity || status.current || card.current?.querySelector<HTMLButtonElement>('[aria-expanded]');
    focus?.focus({ preventScroll: true });
    focus?.scrollIntoView({ block: 'nearest' });
  }, [target, expanded]);

  const write = (patch: DeliverableInput) => {
    void store().updateDeliverable(project.id, d.id, patch).catch(err => store().showToast(err instanceof Error ? err.message : String(err)));
  };
  const origin = (sourceId: string) => panoramaOrigin ?? { label: d.title, projectTarget: { kind: 'deliverable' as const, id: d.id, sourceId } };
  const check = (trigger: HTMLButtonElement, history = false) => {
    trigger.focus({ preventScroll: true });
    store().openDeliveryCheck(project.id, d.id, history, history ? undefined : picked);
  };
  const editLink = (part: 'materials' | 'criteria', empty: boolean) => (
    <button type="button" className="sg-link text-[11px]" onClick={e => edit(part, e.currentTarget)}>{empty ? _t('添加') : _t('编辑')}</button>
  );
  const summary = [
    counted.length ? _t('任务 {0}/{1}', [counted.filter(t => t.done).length, counted.length]) : '',
    !showFiles && d.criteria.length ? _t('条件 {0}/{1}', [checked, d.criteria.length]) : '',
    waiters.length ? _t('{0} 项在等', [waiters.length]) : '',
    !showFiles && materials.length ? _t('材料 {0}', [materials.length]) : '',
    d.targetDate ? mmdd(d.targetDate) : '',
  ].filter(Boolean).join(' · ');

  return (
    <div ref={card} className="sg-row @container min-w-0 py-1.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        {panoramaOrigin ? <h3 className="min-w-0 flex-1 break-words text-sm font-semibold">{d.title}</h3> :
        <button type="button" aria-expanded={expanded} aria-controls={region} onClick={() => setExpanded(!expanded)}
          className="flex min-w-0 flex-[1_1_120px] items-center gap-1.5 py-1 text-left text-[13px] font-semibold">
          {expanded ? <ChevronDown size={14} className="shrink-0 text-[var(--ink-muted)]" /> : <ChevronRight size={14} className="shrink-0 text-[var(--ink-muted)]" />}
          <span className="min-w-0 break-words">{d.title}</span>
        </button>}
        {summary && <span className={'font-mono-num text-[11px] text-[var(--ink-muted)] @max-[540px]:order-last @max-[540px]:basis-full' +
          (panoramaOrigin ? '' : ' @max-[540px]:pl-5')}>{summary}</span>}
        {blocked?.waitingOn && <button type="button" className="inline-flex max-w-40 items-center gap-1 text-[11px] text-[var(--danger)] hover:underline @max-[540px]:order-last"
          title={blocked.title + _t(' · 等返工 · ') + blocked.waitingFor} data-source={'blocked-' + blocked.id}
          onClick={() => store().openDeliverable(blocked.waitingOn!.projectId, blocked.waitingOn!.id, origin('blocked-' + blocked.id))}>
          <StatusMark status="blocked" size={12} /><span className="truncate">{_t('受阻 ·')} {blocked.waitingFor}</span>
        </button>}
        {(!!d.records?.length || d.status === 'delivered') && <button type="button"
          aria-label={_t('交付清单：') + d.title} className="sg-link text-xs"
          onClick={e => check(e.currentTarget, true)}>{_t('查看定稿')}{d.records && d.records.length > 1 ? ' · ' + d.records.length : ''}</button>}
        <button type="button" aria-label={_t('交付历程：') + d.title} className="sg-link text-xs"
          onClick={e => { e.currentTarget.focus({ preventScroll: true }); store().showTimeline({ projectId: project.id, cardId: d.id }); }}>历程</button>
        <Select ref={status} ariaLabel={_t('交付物验收状态：') + d.title} variant="chip" value={d.status} options={DELIVERABLE_OPTIONS}
          onChange={value => void store().chooseDeliverableStatus(project.id, d.id, value, picked)} />
        {canReview && !showFiles && <button type="button"
          aria-label={_t('验收交付物：') + d.title} className="sg-link text-xs"
          onClick={e => check(e.currentTarget)}>{_t('验收')}</button>}
      </div>

      {(expanded || showFiles) && <div className="py-1.5">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="sg-label">{canReview && showFiles ? _t('选择定稿') : d.status === 'delivered' ? _t('当前材料') : _t('交付材料')}</span>
          {compare && <button type="button" className="sg-link ml-auto inline-flex items-center gap-1 text-xs"
            aria-pressed={grid} onClick={() => setGrid(!grid)}>
            {grid ? <><List size={14}/>{_t('返回清单')}</> : <><Columns2 size={14}/>{_t('并排对照')}</>}
          </button>}
          {expanded && editLink('materials', !materials.length)}
        </div>
        <div className={'grid min-w-0 gap-2 ' + (compare && grid ? 'grid-cols-2' : 'grid-cols-1')}>
            {visibleMaterials.map(m => m.kind !== 'link' ? (
              <LocalMaterial key={m.id} preview={{ material: m, directory: materialDirectory(m, materials), grid: grid && compare,
                selected: draft.selected(m), toggle: canReview && draft.canPick ? () => draft.toggle(m) : undefined }} projectId={project.id} item={{ id: m.id, kind: m.kind, label: m.name, path: m.value }}>
                {m.evidence && <EvidenceTag />}
                <MaterialReuse projectId={project.id} kind={m.kind} value={m.value} origin={origin(m.id)} />
              </LocalMaterial>
            ) : (
              <div key={m.id} className={item}>
                <button type="button" className={itemButton} data-source={m.id} title={m.value} onClick={() => void openMaterial(project.id, m)}>
                  <span className="shrink-0 text-[var(--ink-muted)]">
                    <ProjectLinkKind kind={m.linkKind} />
                  </span>
                  <span className="min-w-0 truncate">{m.name}</span>
                  <span className="font-mono-num min-w-0 truncate text-[11px] text-[var(--ink-muted)]">{displayUrl(m.value)}</span>
                </button>
                {m.evidence && <EvidenceTag />}
                <MaterialReuse projectId={project.id} kind={m.kind} value={m.value} origin={origin(m.id)} />
              </div>
            ))}
        </div>
        {compact && <button type="button" onClick={() => setExpanded(true)} className="sg-link mt-2 text-xs">
          {_t('查看其余')} {materials.length - visibleMaterials.length} {_t('份材料')}
        </button>}
        {canReview && showFiles && <div className="mt-2 flex items-center justify-between gap-2 text-xs">
          <button type="button" className="sg-link" onClick={() => setExpanded(!expanded)}>
            {d.criteria.length ? _t('验收条件 ') + checked + '/' + d.criteria.length : _t('交付详情')}
          </button>
          {!!picked?.length && <span className="ml-auto text-[var(--ink-muted)]">{_t('已选 {0} 份', [picked.length])}</span>}
          <button type="button" className="px-btn-primary rounded-[var(--radius-btn)] bg-[var(--accent)] px-3 py-2 font-semibold"
            aria-label={_t('验收交付物：') + d.title} onClick={e => check(e.currentTarget)}>{_t('验收交付')}</button>
        </div>}
      </div>}
      {expanded && (
        <div id={region} role="region" aria-label={d.title + _t('验收')} className="space-y-3 pb-2 pl-5 pt-1.5">
          <Part label={d.criteria.length ? _t('验收条件 {0}/{1}', [checked, d.criteria.length]) : _t('验收条件')} action={editLink('criteria', !d.criteria.length)}>
            {d.criteria.map(c => (
              <button type="button" role="checkbox" aria-checked={!!c.checkedOn} key={c.id} className={item + ' w-full text-left'}
                onClick={() => write({ criteria: d.criteria.map(x => ({ id: x.id, title: x.title, checked: x.id === c.id ? !x.checkedOn : !!x.checkedOn })) })}>
                <Mark checked={!!c.checkedOn} />
                <span className="min-w-0 flex-1 break-words">{c.title}</span>
                {c.checkedOn && <time className="font-mono-num shrink-0 text-[11px] text-[var(--ink-muted)]" dateTime={c.checkedOn}>{mmdd(c.checkedOn)}</time>}
              </button>
            ))}
          </Part>

          {relatedTasks.length + relatedNotes.length > 0 && (
            <Part label={_t('相关任务和笔记')}>
              {relatedTasks.map(t => (
                <div key={t.id} className={item}>
                  {panoramaOrigin && !waiters.includes(t) && <TaskCheck task={t} />}
                  <button type="button" className={itemButton} data-source={t.id} onClick={() => store().openTaskDialog({ taskId: t.id, origin: origin(t.id) })}>
                    {(!panoramaOrigin || waiters.includes(t)) && <StatusMark status={t.boardStatus} />}
                    <span className={'min-w-0 truncate' + (t.done ? ' text-[var(--ink-muted)] line-through' : '')}>{t.title}</span>
                    {waiters.includes(t) && <span className="sg-chip text-[10.5px]">{_t('在等它')}</span>}
                    {t.projectId !== project.id && <span className="text-[11px] text-[var(--ink-muted)]">{projects.find(p => p.id === t.projectId)?.title}</span>}
                  </button>
                </div>
              ))}
              {relatedNotes.map(n => (
                <div key={n.id} className={item}>
                  <button type="button" className={itemButton} data-source={n.id} onClick={() => store().openNote(n.id, origin(n.id))}>
                    <NotebookPen size={14} className="shrink-0 text-[var(--ink-muted)]" />
                    <span className="min-w-0 truncate">{n.title || _t('未命名笔记')}</span>
                  </button>
                  {isNoteEvidence(n, d.id) && <EvidenceTag />}
                </div>
              ))}
            </Part>
          )}

          <Part label={_t('交付结果')}>
            <MarkdownField label={_t('交付结果')} value={d.outcomeNote} className="mt-1 text-xs"
              onChange={outcomeNote => write({ outcomeNote })} placeholder={_t('量化结果、验收反馈或交付去向')} />
          </Part>

          <div className="flex items-center gap-2 text-[11px] text-[var(--ink-muted)]">
            {d.status === 'delivered' && (
              <>
                <span>{deliveredOn ? mmdd(deliveredOn) + ' ' : ''}{_t('确认交付')}{evidence ? _t(' · 验收依据 {0} 项', [evidence]) : ''}</span>
                {project.status !== 'done' && <button type="button" className="sg-link text-[11px]" onClick={e => check(e.currentTarget)}>{_t('再次交付')}</button>}
              </>
            )}
            <div className="ml-auto flex items-center gap-0.5">
              <button type="button" aria-label={_t('编辑交付物：') + d.title} title={_t('改名称、阶段、日期、材料和条件')} onClick={e => edit('title', e.currentTarget)} className={iconButton}><Pencil size={13} /></button>
              <button type="button" aria-label={_t('删除交付物：') + d.title} title={_t('删除交付物')} onClick={() => void store().deleteDeliverable(project.id, d.id)} className={iconButton + ' hover:text-[var(--danger)]'}><Trash2 size={13} /></button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
