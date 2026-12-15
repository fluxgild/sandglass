import { MarkdownField } from './MarkdownField';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AlertTriangle, NotebookPen } from 'lucide-react';
import { Dialog } from './Dialog';
import { Segmented } from './Segmented';
import { DeliveryHistory } from './DeliveryHistory';
import { DeliveryChoice, DeliveryClose, Mark } from './DeliveryMaterial';
import { useDialogCancel } from '../hooks/useDialogKeyboard';
import { isTauriRuntime } from '../data/repository';
import { deliverySize, imageType, retainedFiles } from '../domain/delivery';
import { deliverableMaterials, deliverableNotes, isNoteEvidence, materialName } from '../domain/deliverables';
import type { Deliverable, FileStamp, NoteItem, Project } from '../domain/types';
import { captureDelivery, cleanCopies, fileStamp, targetFor } from '../platform/delivery';
import { materialMessage } from '../platform/materials';
import { useSandglassStore } from '../store/useSandglassStore';

import { t } from '../i18n';
export function DeliveryCheckDialog() {
  const check = useSandglassStore(s => s.deliveryCheck);
  const closeCheck = useSandglassStore(s => s.closeDeliveryCheck);
  const notes = useSandglassStore(s => s.notes);
  const project = useSandglassStore(s => check && s.projects.find(p => p.id === check.projectId));
  const card = project?.deliverables.find(d => d.id === check?.deliverableId);
  const close = useDialogCancel(!!card, closeCheck);
  const operation = useRef<AbortController | null>(null);
  function dismiss() {
    if (operation.current) operation.current.abort();
    else close();
  }
  if (card && project && check?.transition) {
    const reject = check.transition === 'rework';
    const title = reject ? t('退回修改') : t('再次提交');
    return <TransitionNote key={card.id + check.transition} project={project} card={card} reject={reject} title={title} close={close} />;
  }
  return <Dialog open={!!card} onClose={dismiss} size={card?.materialRefs.length || check?.history ? 'lg' : 'sm'}
    containFocus ariaLabel={check?.history ? t('交付清单') : t('确认交付')}>
    {project && card && (check?.history
      ? <DeliveryHistory key={card.id} project={project} card={card} notes={notes} close={close}
          onTimeline={recordId => {
            close();
            useSandglassStore.getState().showTimeline({ projectId: project.id, cardId: card.id, recordId });
          }}
          repeat={() => useSandglassStore.getState().openDeliveryCheck(project.id, card.id)} />
      : <CheckBody initial={check?.picked} key={card.id} project={project} card={card} notes={notes} operation={operation} close={close} />)}
  </Dialog>;
}

function TransitionNote({ project, card, reject, title, close }: {
  project: Project; card: Deliverable; reject: boolean; title: string; close: () => void;
}) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const label = reject ? t('退回原因') : t('修改说明');
  const initial = useRef(card);
  async function save() {
    setSaving(true);
    try {
      const store = useSandglassStore.getState();
      if (initial.current.statusHistory !== card.statusHistory) throw new Error(t('交付状态已变更，请关闭后重新核对'));
      await store.updateDeliverable(project.id, card.id, { status: reject ? 'rework' : 'review', transitionNote: note.trim() });
      close();
    } catch (e) {
      setSaving(false);
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  return <Dialog open onClose={() => { if (!saving) close(); }} size="sm" containFocus ariaLabel={title}>
    <form className="space-y-4 overflow-y-auto p-5" onSubmit={e => { e.preventDefault(); if (!saving) void save(); }}>
      <div><div className="sg-label">{project.title}</div><h2 className="mt-1 break-words font-semibold">{title} · {card.title}</h2></div>
      <div className="text-xs">{label}{t('（选填）')}
        <MarkdownField label={label} rows={3} maxLength={2000} disabled={saving} autoFocus
          value={note} onChange={setNote} className="mt-2 text-sm"
          placeholder={reject ? t('哪里需要调整？') : t('这次改了什么？')} />
      </div>
      {error && <p role="alert" className="text-xs text-[var(--danger)]">{error}</p>}
      <div className="flex justify-end gap-3 text-xs">
        <button type="button" className="sg-link" onClick={close} disabled={saving}>{t('取消')}</button>
        <button type="submit" className="px-btn-primary rounded-[var(--radius-btn)] bg-[var(--accent)] px-3 py-2" disabled={saving}>{saving ? t('保存中…') : title}</button>
      </div>
    </form>
  </Dialog>;
}

function toggled(prev: Set<string>, id: string) {
  const next = new Set(prev);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}

function CheckBody({ project, card, notes, operation, close, initial }: {
  initial?: string[];
  project: Project; card: Deliverable; notes: NoteItem[]; operation: RefObject<AbortController | null>; close: () => void;
}) {
  const get = useSandglassStore.getState;
  const again = !!card.records?.length || card.status === 'delivered';
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(new Set<string>());
  const unchecked = card.criteria.filter(c => !c.checkedOn);
  // 只保留同一条、内容没有改变的本地勾选。改回原名也需要重新确认。
  const [previous, setPrevious] = useState(card.criteria);
  if (!busy && previous !== card.criteria) {
    setPrevious(card.criteria);
    setVerified(new Set(unchecked.filter(c => verified.has(c.id) &&
      previous.some(old => old.id === c.id && old.title === c.title)).map(c => c.id)));
  }
  const open = unchecked.filter(c => !verified.has(c.id));
  const materials = useMemo(() => deliverableMaterials(project, card), [project, card]);
  const related = deliverableNotes(notes, project.id, card.id);
  const basis = JSON.stringify([card.status, card.statusHistory.length, card.records?.at(-1)?.id, card.title,
    card.milestoneId, card.criteria.filter(c => c.checkedOn), materials, related.map(n => [n.id, n.updatedAt, isNoteEvidence(n, card.id)])]);
  const [startedWith] = useState(basis);
  const stale = !busy && startedWith !== basis;
  const [picked, setPicked] = useState(() => new Set(initial ?? (again ? [] : materials.filter(m => m.evidence).map(m => m.id))));
  const [noteIds, setNoteIds] = useState(() => new Set(again ? [] : related.filter(n => isNoteEvidence(n, card.id)).map(n => n.id)));
  const [kept, setKept] = useState(new Set<string>());
  const [note, setNote] = useState('');
  const [layout, setLayout] = useState<'list' | 'grid'>('list');
  const [stamps, setStamps] = useState(new Map<string, FileStamp | null | string>());
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState('');
  const desktop = isTauriRuntime();
  const selected = materials.filter(m => picked.has(m.id));
  const names = materials.filter(m => m.kind !== 'link').map(m => materialName(m.kind, m.value).toLowerCase());
  const duplicate = new Set(names).size !== names.length;
  const compare = duplicate || materials.filter(imageType).length > 1;
  const grid = compare && layout === 'grid';
  const stage = project.milestones.find(p => p.id === card.milestoneId);
  const files = selected.filter(m => m.kind === 'file' || m.kind === 'path');
  const waiting = desktop && files.some(m => !stamps.has(m.id));
  const size = files.reduce((sum, m) => {
    const stamp = stamps.get(m.id);
    return kept.has(m.id) && stamp && typeof stamp === 'object' ? sum + stamp.size : sum;
  }, 0);

  useEffect(() => {
    let active = true;
    setStamps(new Map());
    if (!desktop) return;
    async function read() {
      const ready = await get().flushPersist(true).then(() => true, () => false);
      const pending = materials.filter(m => m.kind === 'file' || m.kind === 'path');
      async function worker() {
        while (active && pending.length) {
          const m = pending.shift()!;
          const stamp = ready ? await fileStamp(targetFor(project.id, m)).catch(materialMessage) : materialMessage('save');
          if (active) setStamps(prev => new Map(prev).set(m.id, stamp));
        }
      }
      await Promise.all([worker(), worker(), worker()]);
    }
    void read();
    return () => { active = false; };
  }, [project.id, materials, get, desktop, attempt]);
  useEffect(() => () => operation.current?.abort(), [operation]);

  async function confirm(onlyReferences = false) {
    if (stale || operation.current || waiting) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setFailure('');
    let created: string[] = [];
    try {
      const requests = onlyReferences || !desktop ? [] : files.flatMap(m => {
        const stamp = stamps.get(m.id);
        if (typeof stamp === 'string') throw new Error(stamp);
        return stamp ? [{ target: targetFor(project.id, m), expected: stamp, kept: kept.has(m.id) }] : [];
      });
      const captured = await captureDelivery(requests, controller.signal);
      created = captured.created;
      if (controller.signal.aborted) throw 'cancelled';
      if (get().projects.find(p => p.id === project.id) !== project || get().notes !== notes)
        throw new Error(t('项目或笔记有变化，请重新核对'));
      await get().updateDeliverable(project.id, card.id, {
        status: 'delivered', confirmIncomplete: true,
        criteria: verified.size ? card.criteria.map(c => ({ id: c.id, title: c.title, checked: !!c.checkedOn || verified.has(c.id) })) : undefined,
        materials: card.materialRefs.map(ref => ({ id: ref.id, evidence: picked.has(ref.id) })),
        evidenceNoteIds: related.filter(n => noteIds.has(n.id)).map(n => n.id),
        confirmation: { note, files: captured.files },
      });
      close();
    } catch (err) {
      if (created.length) {
        const keep = retainedFiles(get().projects.flatMap(p => p.deliverables));
        await cleanCopies(created.filter(hash => !keep.has(hash))).catch(() => get().showToast(t('未能回收临时副本，可在设置中清理')));
      }
      setFailure(err instanceof Error ? err.message : materialMessage(err));
      if (err !== 'cancelled') setAttempt(n => n + 1);
    } finally {
      operation.current = null;
      setBusy(false);
    }
  }

  return <form className="@container flex min-h-0 flex-col" onSubmit={e => { e.preventDefault(); void confirm(); }}>
    <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
          <span className="h-2 w-2 shrink-0 rounded-[var(--radius-dot)]" style={{ background: project.color }} />
          <span className="truncate">{project.title}{stage && ' / ' + stage.title}</span>
        </div>
        <h2 className="mt-1 break-words text-sm font-semibold">{again ? t('再次交付') : t('确认交付')}「{card.title}」</h2>
      </div>
      <DeliveryClose disabled={busy} close={close} />
    </div>
    <fieldset disabled={busy || stale} className="@container min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4 text-xs">
      {!!unchecked.length && <div>
        {open.length ? <p className="flex items-center gap-1.5 text-[var(--warning)]"><AlertTriangle size={13} />
          {t('还有 {0} 条验收条件没勾，直接交付会保留未勾选状态', [open.length])}
        </p> : <p className="text-[var(--success)]">{t('已核对全部条件，确认交付时保存')}</p>}
        {unchecked.map(c => <button type="button" role="checkbox" aria-checked={verified.has(c.id)} key={c.id}
          onClick={() => setVerified(prev => toggled(prev, c.id))}
          className="mt-1 flex w-full items-center gap-2 py-1 text-left text-[var(--ink-secondary)]">
          <Mark checked={verified.has(c.id)} /><span className="min-w-0 break-words">{c.title}</span>
        </button>)}
      </div>}
      {!!materials.length && <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">{t('选择本次定稿')}{card.criteria.length ? t(' · 验收条件 ') + (card.criteria.length - open.length) + '/' + card.criteria.length : ''}</span>
          {compare && <Segmented label={t('材料视图')} value={layout} onChange={setLayout}
            options={[{ key: 'list', label: '清单' }, { key: 'grid', label: t('并排对照') }]} />}
        </div>
        {duplicate && <p className="mb-2 text-[11.5px] text-[var(--ink-secondary)]">{t('文件同名，请核对所在目录或预览画面')}</p>}
        <div className={'grid gap-2 ' + (grid ? 'grid-cols-2 @max-[440px]:grid-cols-1' : 'grid-cols-1')}>
          {materials.map(m => <DeliveryChoice key={m.id} projectId={project.id} m={m} grid={grid}
            stamp={desktop ? stamps.get(m.id) : t('仅记引用')} selected={picked.has(m.id)} kept={kept.has(m.id)}
            pick={() => {
              setPicked(prev => toggled(prev, m.id));
              if (kept.has(m.id)) setKept(prev => toggled(prev, m.id));
              setFailure('');
            }} keep={() => setKept(prev => toggled(prev, m.id))} />)}
        </div>
      </div>}
      {!!related.length && <div className="space-y-1">
        <p className="font-semibold">{t('验收笔记')}</p>
        {related.map(n => <button type="button" key={n.id} role="checkbox" aria-checked={noteIds.has(n.id)}
          onClick={() => setNoteIds(prev => toggled(prev, n.id))} className="flex w-full items-center gap-2 py-1 text-left">
          <Mark checked={noteIds.has(n.id)} /><NotebookPen size={13} /><span className="truncate">{n.title || t('未命名笔记')}</span>
        </button>)}
      </div>}
      <div className="font-semibold">{t('验收说明')}
        <MarkdownField label={t('验收说明')} value={note} onChange={setNote} disabled={busy || stale}
          placeholder={t('选填，例如确认的版本、交付去向或遗留事项')} className="mt-1.5 text-xs" />
      </div>
      {!!materials.length && <p className="text-[11.5px] leading-relaxed text-[var(--ink-muted)]">{kept.size
        ? t('副本留在本机，普通备份和导出只含清单。可在设置单独备份，删除时另行确认清理。')
        : t('默认只记引用。原件更改或移走后，未留副本的文件无法还原。')}</p>}
    </fieldset>
    {stale && <div role="alert" className="px-5 pb-2 text-xs text-[var(--danger)]">{t('交付状态、验收条件或材料已变更，请关闭后重新核对')}</div>}
    {!stale && failure && <div role="alert" className="px-5 pb-2 text-xs text-[var(--danger)]">{failure}
      {!!files.length && desktop && <button type="button" className="sg-link ml-2" disabled={waiting} onClick={() => void confirm(true)}>{t('全部只记引用并交付')}</button>}
    </div>}
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--hairline)] px-5 py-3 text-xs">
      <span role="status" className="mr-auto text-[var(--ink-muted)] @max-[380px]:basis-full">{busy ? t('正在核对定稿…') : materials.length ?
        t('定稿 ') + selected.length + t(' 份 · ') + (kept.size ? t('副本 ') + deliverySize(size) : t('不留副本')) : ''}</span>
      <button type="button" onClick={() => busy ? operation.current?.abort() : close()} className="rounded-[var(--radius-btn)] px-3 py-1.5 hover:bg-[var(--bg-hover)]">
        {busy ? t('停止核对') : open.length ? t('返回核对') : t('取消')}
      </button>
      <button type="submit" disabled={busy || waiting || stale} className="px-btn-primary rounded-[var(--radius-btn)] bg-[var(--accent)] px-3 py-1.5 disabled:opacity-50">
        {failure ? t('重试交付') : t('确认交付')}
      </button>
    </div>
  </form>;
}
