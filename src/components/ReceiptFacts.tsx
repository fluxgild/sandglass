import { MarkdownText } from './MarkdownText';
import { useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronRight, Circle, GitCompare, GitFork, RotateCcw } from 'lucide-react';
import type { DeliveryRecord, DeliveryTrace } from '../domain/types';
import { compareReceipts, deliveryTime } from '../domain/delivery';
import { useDialogEscape } from '../hooks/useDialogKeyboard';
import { useSandglassStore } from '../store/useSandglassStore';

import { t as _t } from '../i18n';
function Conditions({ record }: { record: DeliveryRecord }) {
  if (!record.criteria) return <p className="text-[var(--ink-muted)]">{_t('验收条件 · 当时未记录')}</p>;
  if (!record.criteria.length) return <p className="text-[var(--ink-muted)]">{_t('当时未设验收条件')}</p>;
  return <ul className="space-y-1.5">
    {record.criteria.map(c => <li key={c.id} className="flex items-start gap-2">
      {c.checkedOn ? <Check size={14} className="mt-px shrink-0 text-[var(--success)]"/> :
        <Circle size={12} className="mt-0.5 shrink-0 text-[var(--warning)]"/>}
      <span className="min-w-0 flex-1">{c.title}</span>
      <span className="shrink-0 text-[11px]" style={{ color: c.checkedOn ? 'var(--ink-muted)' : 'var(--warning)' }}>
        {c.checkedOn ? _t('已勾选 · ') + c.checkedOn : _t('未勾选')}
      </span>
    </li>)}
  </ul>;
}

function Comparison({ previous, record }: { previous: DeliveryRecord; record: DeliveryRecord }) {
  const { changes, known, unverified } = compareReceipts(previous, record);
  return <div className="space-y-2">
    <p className="text-[var(--ink-muted)]">{_t('上次 → 本次 ·')} {changes.length ? changes.length + _t(' 处变化') : _t('可对比的记录没有变化')}</p>
    {changes.map((c, i) => <div key={i}>
      <p className="mb-1 text-[11px] text-[var(--ink-muted)]">{c.field}</p>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 whitespace-pre-wrap">
        <span className="min-w-0">{c.before || '—'}</span><ArrowRight size={13} className="text-[var(--ink-muted)]"/>
        <span className="min-w-0 text-[var(--accent-ink)]">{c.after || '—'}</span>
      </div>
    </div>)}
    {!known && <p className="text-[var(--ink-muted)]">{_t('旧清单未记录验收条件，无法对比这一项')}</p>}
    {!!unverified && <p className="text-[var(--ink-muted)]">{unverified} {_t('份材料缺少文件摘要，只能对比引用，无法判断内容变化')}</p>}
    {!!(previous.notes.length || record.notes.length) && <p className="text-[var(--ink-muted)]">{_t('笔记只对比引用和标题')}</p>}
  </div>;
}

function Returns({ rows }: { rows: DeliveryTrace['returns'] }) {
  return rows.map((r, i) => <div key={i}>
    <p className="mb-1 flex items-center gap-1 text-[var(--ink-muted)]"><RotateCcw size={12}/>{_t('退回原因 ·')} {deliveryTime(r.at)}</p>
    <MarkdownText text={r.note || _t('当时没有填写原因')} />
  </div>);
}

function Source({ source }: { source: DeliveryTrace['sources'][number] }) {
  const record = useSandglassStore(s => s.projects.find(p => p.id === source.projectId)?.deliverables
    .find(d => d.id === source.cardId)?.records?.find(r => r.id === source.recordId));
  const [open, setOpen] = useState(false);
  const origin = useRef<HTMLButtonElement>(null);
  useDialogEscape(open && !!record, () => { setOpen(false); origin.current?.focus({ preventScroll: true }); });
  const label = source.projectTitle + ' › ' + source.title;
  return <div>
    <p className="text-[11px] text-[var(--ink-muted)]">「{source.taskTitle}{_t('」曾等待的上游交付')}</p>
    {record ? <button type="button" ref={origin} aria-expanded={open} className="sg-link flex items-center gap-1 py-1 text-left"
      onClick={() => setOpen(!open)}><span className="min-w-0">{label}</span>
        {record.confirmedAt != null && <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">{deliveryTime(record.confirmedAt)}</span>}
        {open ? <ChevronDown size={13}/> : <ChevronRight size={13}/>}</button>
      : <p className="mt-1">{label} {_t('· 上游清单已移除')}</p>}
    {open && record && <div className="mt-1 space-y-2 border-l-2 border-[var(--hairline-strong)] pl-3">
      <Returns rows={record.trace?.returns ?? []}/>
      <Conditions record={record}/>
      {record.materials.map(m => <p key={m.id}>{_t('材料 ·')} {m.name}</p>)}
      {record.notes.map(n => <p key={n.id}>{_t('笔记 ·')} {n.title || _t('未命名笔记')}</p>)}
      {record.note && <MarkdownText text={record.note} />}
    </div>}
  </div>;
}

function Trace({ trace }: { trace: DeliveryTrace }) {
  const tasks = useSandglassStore(s => s.tasks);
  const projects = useSandglassStore(s => s.projects);
  const current = new Map(tasks.map(t => [t.id, t]));
  const names = new Map(projects.map(p => [p.id, p.title]));
  return <div className="space-y-3">
    {trace.sources.map((source, i) => <Source key={i} source={source}/>)}
    <Returns rows={trace.returns}/>
    {!!trace.released.length && <div className="space-y-2">
      <p className="text-[var(--ink-muted)]">{_t('当时解除等待 · {0} 项', [trace.released.length])}</p>
      {trace.released.map(t => {
        const task = current.get(t.id);
        const now = task && (task.projectId && names.get(task.projectId) || _t('无项目')) + ' › ' + task.title;
        const then = t.projectTitle + ' › ' + t.title;
        return <div key={t.id} className="flex flex-wrap items-baseline justify-between gap-1">
          <span>{then}</span>
          <span className="text-[11px] text-[var(--ink-muted)]">{!task ? _t('任务已移除') :
            _t('当前 · ') + (now !== then ? now + ' · ' : '') + (task.done ? _t('已完成') : task.waitingFor ? _t('等待中') : _t('未完成'))}</span>
        </div>;
      })}
    </div>}
  </div>;
}

export function ReceiptFacts({ record, previous }: { record: DeliveryRecord; previous?: DeliveryRecord }) {
  const { criteria, trace } = record;
  const count = criteria?.filter(c => c.checkedOn).length ?? 0;
  const linked = trace && (trace.returns.length || trace.sources.length || trace.released.length);
  const [view, setView] = useState<'checks' | 'compare' | 'trace' | null>(criteria?.length && criteria.length <= 4 ? 'checks' : null);
  const btn = 'sg-link inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1.5 hover:bg-[var(--bg-hover)] aria-expanded:bg-[var(--accent-soft)] aria-expanded:text-[var(--accent-ink)]';
  return <section aria-label={_t('当次验收')} className="space-y-2 [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center gap-1">
      {criteria?.length ? <button type="button" className={btn} aria-expanded={view === 'checks'}
        onClick={() => setView(view === 'checks' ? null : 'checks')}>
        {view === 'checks' ? <ChevronDown size={13}/> : <ChevronRight size={13}/>}{_t('验收条件')} {count}/{criteria.length}
      </button> : <Conditions record={record}/>}
      {previous && <button type="button" className={btn} aria-expanded={view === 'compare'}
        onClick={() => setView(view === 'compare' ? null : 'compare')}><GitCompare size={13}/>{_t('对比上次')}</button>}
      {!!linked && <button type="button" className={btn} aria-expanded={view === 'trace'}
        onClick={() => setView(view === 'trace' ? null : 'trace')}><GitFork size={13}/>{_t('交付追溯')}</button>}
    </div>
    {view && <div className="select-text rounded-[var(--radius-md)] bg-[var(--bg-elevated)] p-3 leading-relaxed">
      {view === 'checks' && <Conditions record={record}/>}
      {view === 'compare' && previous && <Comparison previous={previous} record={record}/>}
      {view === 'trace' && trace && <Trace trace={trace}/>}
    </div>}
  </section>;
}
