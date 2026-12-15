import { MarkdownText } from './MarkdownText';
import { useState } from 'react';
import { ChevronLeft, ChevronRight, Copy } from 'lucide-react';
import type { Deliverable, NoteItem, Project } from '../domain/types';
import { deliverableMaterials, deliverableNotes, isNoteEvidence } from '../domain/deliverables';
import { deliveryTime } from '../domain/delivery';
import { targetFor } from '../platform/delivery';
import { deliveryMarkdown } from '../utils/artifactExport';
import { useSandglassStore } from '../store/useSandglassStore';
import { DeliveryClose, DeliveryPreview, FileLabel } from './DeliveryMaterial';
import { Segmented } from './Segmented';
import { ReceiptFacts } from './ReceiptFacts';
import { DeliveryVerification } from './DeliveryVerification';

import { t } from '../i18n';
export function DeliveryHistory({ project, card, notes, close, repeat, recordId, onTimeline }: {
  recordId?: string; onTimeline?: (id?: string) => void;
  project: Project; card: Deliverable; notes: NoteItem[]; close: () => void; repeat: () => void;
}) {
  const records = card.records ?? [];
  const [selected, select] = useState(recordId ?? records.at(-1)?.id);
  const index = selected ? records.findIndex(r => r.id === selected) : records.length - 1;
  const record = records[index];
  const items = record?.materials ?? deliverableMaterials(project, card).filter(m => m.evidence);
  const evidence = record?.notes ?? deliverableNotes(notes, project.id, card.id).filter(n => isNoteEvidence(n, card.id));
  const toast = useSandglassStore(s => s.showToast);
  async function copy() {
    try { await navigator.clipboard.writeText(deliveryMarkdown(record)); toast(t('已复制交付清单 · Markdown')); }
    catch { toast(t('无法写入剪贴板，请重试')); }
  }
  if (selected && !record) return <div className="flex items-center justify-between gap-3 p-5 text-sm">
    {t('当次清单已移除')}<DeliveryClose close={close}/>
  </div>;
  return <>
    <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
      <div className="min-w-0">
        <p className="truncate text-[11px] text-[var(--ink-muted)]">{project.title}</p>
        <h2 className="mt-1 break-words text-sm font-semibold">{t('交付清单「')}{record?.title ?? card.title}」</h2>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {onTimeline ? <Segmented label={t('交付详情')} value="清单" options={[{ key: '清单', label: '清单' }, { key: '历程', label: '历程' }]}
          onChange={v => { if (v === '历程') onTimeline(record?.id); }} /> :
          <button className="sg-link text-xs" onClick={close}>{t('返回历程')}</button>}
        <DeliveryClose close={close} />
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--badge-bg)] px-5 py-2 text-xs">
      <span>{record?.confirmedAt != null ? t('确认于 ') + deliveryTime(record.confirmedAt) : t('原有验收依据 · 未记录当时版本')}</span>
      {records.length > 1 && <div className="flex items-center gap-2">
        <button type="button" className="sg-menu-item" disabled={index === 0} onClick={() => select(records[index - 1].id)} aria-label={t('上次交付')}><ChevronLeft size={14} /></button>
        <span aria-live="polite">{t('第 {0} / {1} 次', [index + 1, records.length])}</span>
        <button type="button" className="sg-menu-item" disabled={index === records.length - 1} onClick={() => select(records[index + 1].id)} aria-label={t('下次交付')}><ChevronRight size={14} /></button>
      </div>}
    </div>
    <div key={record?.id} className="min-h-0 space-y-3 overflow-auto px-5 py-4 text-xs [overflow-wrap:anywhere]">
      {record ? <ReceiptFacts record={record} previous={records[index - 1]}/> :
        <p className="text-[var(--ink-muted)]">{t('验收条件 · 当时未记录')}</p>}
      {items.map(m => {
        const local = m.kind === 'file' || m.kind === 'path';
        const target = targetFor(project.id, m, record?.id);
        return <div key={m.id} className="space-y-2 rounded-[var(--radius-md)] border border-[var(--hairline)] p-3">
          <FileLabel m={m} stamp={m.sha256 ? { size: m.size!, modified: m.modified! } : local ? t('只记录了引用') : null} />
          {m.sha256 && <p title={m.sha256} className="select-text truncate font-mono text-[10px] text-[var(--ink-muted)]">SHA-256 · {m.sha256.slice(0, 12)}…{m.sha256.slice(-6)}</p>}
          {local && record && <DeliveryVerification projectId={project.id} receipt={record.id} material={m} />}
          <div className="flex flex-wrap items-center gap-3">
            <DeliveryPreview target={target} kind={m.kind} label={local ? t('当前原件') : m.kind === 'link' ? t('打开链接') : t('打开目录')} />
            {m.kept && <DeliveryPreview target={{ ...target, copy: true }} kind={m.kind} label={t('交付副本')} />}
          </div>
        </div>;
      })}
      {evidence.map(n => <p key={n.id}>{t('笔记《')}{n.title || t('未命名笔记')}》</p>)}
      {record?.note && <MarkdownText prefix={t('验收说明 · ')} text={record.note} />}
      {!items.length && !evidence.length && !record?.note && <p className="text-[var(--ink-muted)]">{t('本次未附材料或说明')}</p>}
    </div>
    <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--hairline)] px-5 py-3 text-xs">
      {record && <button type="button" className="sg-link flex items-center gap-1" onClick={() => void copy()}><Copy size={13} />{t('复制清单')}</button>}
      {project.status !== 'done' && <button type="button" className="px-btn-primary rounded-[var(--radius-btn)] bg-[var(--accent)] px-3 py-1.5" onClick={repeat}>{t('再次交付')}</button>}
    </div>
  </>;
}
