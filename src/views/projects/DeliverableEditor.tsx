import { MaterialNameHint } from './MaterialNameHint';
import { pathHint } from '../../platform/system';
import { useRef, useState } from 'react';
import { FolderOpen, Plus, X } from 'lucide-react';
import { DateField } from '../../components/DateField';
import { Dialog } from '../../components/Dialog';
import { Select } from '../../components/Select';
import { bindingLabel, deliverableMaterials, materialKey, materialName, materialSource, projectMaterials, type DeliverableInput, type MaterialInput, type MaterialKind } from '../../domain/deliverables';
import { phaseCode, phaseName } from '../../domain/phase';
import { uid } from '../../domain/taskPatch';
import type { Deliverable, Project } from '../../domain/types';
import { desktopBridge } from '../../platform/desktop';
import { useSandglassStore } from '../../store/useSandglassStore';
import { shiftIso, todayIso } from '../../utils/date';

import { t } from '../../i18n';
type Row = MaterialInput & { key: string; original?: MaterialInput; automatic: boolean };
const existingRow = (material: MaterialInput & { id: string }): Row => ({
  ...material, key: material.id, original: material, automatic: material.name === materialName(material.kind, material.value),
});
const sameFields = (a: MaterialInput, b: MaterialInput) => a.name === b.name && a.kind === b.kind && a.value === b.value;
type Section = 'title' | 'materials' | 'criteria';
const field = 'w-full min-w-0 rounded-[var(--radius-sm)] border border-[var(--field-border)] bg-[var(--bg-field)] px-2.5 py-1.5 text-xs';
const addButton = 'sg-link inline-flex items-center gap-1 text-xs';
const blankMaterial = (): Row => ({ key: uid('row'), automatic: true, name: '', value: '', kind: 'link' });
const blankCondition = () => ({ key: uid('row'), id: undefined as string | undefined, title: '' });
const kinds = [{ value: 'link', label: t('链接') }, { value: 'file', label: t('本地文件') }, { value: 'folder', label: t('本地文件夹') }] as const;

export function DeliverableEditor({ project, item, section, onClose, defaultMilestoneId }: {
  project: Project; item?: Deliverable; section: Section; onClose: (savedId?: string) => void; defaultMilestoneId?: string;
}) {
  const [initial] = useState(() => ({ d: item, materials: item ? deliverableMaterials(project, item) : [] }));
  const [title, setTitle] = useState(item?.title ?? '');
  const [phase, setPhase] = useState(item ? item.milestoneId ?? '' : defaultMilestoneId ?? project.milestones.find(m => !m.done)?.id ?? '');
  const [target, setTarget] = useState(item ? item.targetDate ?? '' : shiftIso(todayIso(), 7));
  const [materials, setMaterials] = useState<Row[]>(() => initial.materials.length
    ? initial.materials.map(existingRow) : section === 'materials' ? [blankMaterial()] : []);
  const [criteria, setCriteria] = useState(() => item?.criteria.length ? item.criteria.map(c => ({ key: c.id, id: c.id as string | undefined, title: c.title })) : section === 'criteria' ? [blankCondition()] : []);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const targets = new Set(materials.filter(m => m.value.trim()).map(m => materialKey(m.kind, m.value.trim())));
  const available = projectMaterials(project).filter(m => !materials.some(row => row.id === m.id));
  const choices = available.filter(m => !targets.has(materialKey(m.kind, m.value)));
  const peers = [...available, ...materials];
  const change = (key: string, patch: Partial<Row>) => setMaterials(rows => rows.map(r => {
    if (r.key !== key) return r;
    const next = { ...r, ...patch };
    if (patch.name !== undefined) next.automatic = !patch.name.trim();
    else if (next.automatic) next.name = next.kind !== 'link' && next.value.trim() ? materialName(next.kind, next.value.trim()) : '';
    return next;
  }));
  const focusNew = (key: string) => requestAnimationFrame(() => list.current?.querySelector<HTMLInputElement>(`[data-row="${key}"]`)?.focus());

  async function pick(row: Row, kind: 'file' | 'folder') {
    const path = await desktopBridge.pickLocalPath(kind === 'folder');
    if (path) change(row.key, { kind, value: path });
    else if (!desktopBridge.isDesktop()) setError(t('浏览器中可填写路径，桌面版可直接选择文件或文件夹。'));
  }
  async function save() {
    if (busy) return;
    setError(''); setBusy(true);
    try {
      const store = useSandglassStore.getState();
      const old = initial.d;
      const patch: DeliverableInput = {};
      if (!old || title !== old.title) patch.title = title;
      if (!old || phase !== (old.milestoneId ?? '')) patch.milestoneId = phase || null;
      if (!old || target !== (old.targetDate ?? '')) patch.targetDate = target || null;
      const bindings = materials.map(row => {
        const { original, id, kind, value } = row;
        const edited = { id, kind, name: bindingLabel(row), value: value.trim() };
        return id && original && (sameFields(row, original) || sameFields(edited, original)) ? { id } : edited;
      });
      const ids = (old?.materialRefs ?? []).map(r => r.id);
      if (bindings.some(m => 'kind' in m) || JSON.stringify(bindings.map(m => m.id)) !== JSON.stringify(ids)) patch.materials = bindings;
      const nextCriteria = criteria.map(({ id, title }) => ({ id, title: title.trim() }));
      if (JSON.stringify(nextCriteria) !== JSON.stringify((old?.criteria ?? []).map(({ id, title }) => ({ id, title })))) patch.criteria = nextCriteria;
      if (old) { if (Object.keys(patch).length) await store.updateDeliverable(project.id, old.id, patch); onClose(old.id); }
      else onClose((await store.addDeliverable(project.id, { ...patch, title })).id);
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); setBusy(false); }
  }
  const heading = item ? t('编辑交付物') : t('新增交付物');
  return <Dialog open containFocus onClose={() => onClose()} size="md" ariaLabel={heading}>
    <form className="flex min-h-0 flex-col" onSubmit={event => { event.preventDefault(); void save(); }}>
      <div className="flex items-center justify-between px-5 pb-2 pt-4"><h2 className="sg-section-title">{heading}</h2>
        <button type="button" tabIndex={0} onClick={() => onClose()} aria-label={t('关闭弹窗')}><X size={16}/></button></div>
      <div ref={list} className="space-y-4 overflow-y-auto px-5 py-2 text-xs">
        <label className="block">{t('交付物名称')}<input className={field} value={title} required autoFocus={section === 'title'} onChange={e => setTitle(e.target.value)} /></label>
        <div className="grid gap-3 sm:grid-cols-2"><div><span className="block">{t('归属阶段')}</span>
          <Select ariaLabel={t('归属阶段')} value={phase} tabIndex={0} onChange={setPhase} options={[{ value: '', label: t('不归属阶段') }, ...project.milestones.map((m,i) => ({ value: m.id, label: phaseCode(i) + ' · ' + phaseName(m.title) }))]}/></div>
          <div><span className="block">{t('预计交付日期')}</span><DateField label={t('预计交付日期')} value={target} onChange={setTarget} className="w-full" /></div></div>
        <fieldset><legend className="sg-section-title mb-2">{t('交付材料')}</legend>
          {materials.map((row,i) => <div key={row.key} className="sg-row grid gap-1.5 py-2">
            <div className="flex items-center gap-2">
              <Select ariaLabel={t('材料类型 ') + (i+1)} className="shrink-0" tabIndex={0} variant="pill" value={row.kind} onChange={(kind: MaterialKind) => change(row.key, { kind, value: '' })}
                options={row.kind === 'path' ? [...kinds, { value: 'path', label: t('本地路径') }] : [...kinds]}/>
              <input className={field} data-row={row.key} aria-label={t('材料名称 ') + (i+1)} autoFocus={section === 'materials' && i === 0} value={row.name} placeholder={t('材料名称')} onChange={e => change(row.key, { name: e.target.value })}/>
              <button type="button" tabIndex={0} aria-label={t('移除材料 ') + (i+1)} onClick={() => setMaterials(rows => rows.filter(r => r.key !== row.key))}><X size={14}/></button></div>
            <div className="flex items-center gap-2"><input className={field} aria-label={t('链接或路径 ') + (i+1)} required placeholder={row.kind === 'link' ? t('https://… 或应用链接') : pathHint} value={row.value} onChange={e => change(row.key, { value: e.target.value })}/>
              {row.kind === 'path' && <Select ariaLabel={t('更换本地材料')} variant="ghost" className="shrink-0" tabIndex={0} value="" display={t('更换')} align="end"
                options={[{ value: 'file', label: t('选择文件') }, { value: 'folder', label: t('选择文件夹') }]}
                onChange={kind => void pick(row, kind === 'folder' ? 'folder' : 'file')}/>}
              {(row.kind === 'file' || row.kind === 'folder') && <button type="button" tabIndex={0} className={addButton + ' shrink-0'} onClick={() => void pick(row, row.kind === 'folder' ? 'folder' : 'file')}><FolderOpen size={14}/>{row.value ? t('更换') : t('选择')}{row.kind === 'folder' ? t('文件夹') : t('文件')}</button>}</div>
            {(!row.original || !sameFields(row, row.original)) && <MaterialNameHint draft={row} others={peers} rows={materials} onChoose={name => change(row.key, { name })} />}
          </div>)}
          <div className="mt-2 flex flex-wrap items-center gap-3"><button type="button" tabIndex={0} className={addButton} onClick={() => {
            const row = blankMaterial(); setMaterials([...materials, row]); focusNew(row.key);
          }}><Plus size={13}/>{t('添加材料')}</button>
          {choices.length > 0 && <Select ariaLabel={t('从项目资料选择')} menuWidth={Math.min(400, window.innerWidth - 16)} placeholder={t('从项目资料选择')} variant="ghost" tabIndex={0} value="" options={choices.map(m => ({ value: m.id, label: m.name, hint: materialSource(m) }))}
            onChange={id => { const m = choices.find(x => x.id === id); if (m) setMaterials([...materials.filter(r => r.name || r.value), existingRow(m)]); }}/>}</div>
        </fieldset>
        <fieldset><legend className="sg-section-title mb-2">{t('验收条件')}</legend>
          {criteria.map((c,i) => <div key={c.key} className="mb-1.5 flex items-center gap-2"><input className={field} data-row={c.key} aria-label={t('验收条件 ') + (i+1)} required autoFocus={section === 'criteria' && i === 0} value={c.title} placeholder={t('写一条可核对的条件')} onChange={e => setCriteria(rows => rows.map(r => r.key === c.key ? { ...r, title: e.target.value } : r))}/>
            <button type="button" tabIndex={0} aria-label={t('移除条件 ') + (i+1)} onClick={() => setCriteria(rows => rows.filter(r => r.key !== c.key))}><X size={14}/></button></div>)}
          <button type="button" tabIndex={0} className={addButton} onClick={() => { const c = blankCondition(); setCriteria([...criteria, c]); focusNew(c.key); }}><Plus size={13}/>{t('添加条件')}</button>
        </fieldset>
      </div>
      {error && <p role="alert" className="px-5 py-1 text-xs text-[var(--danger)]">{error}</p>}
      <div className="flex justify-end gap-2 border-t border-[var(--hairline)] px-5 py-3 text-xs">
        <button type="button" tabIndex={0} onClick={() => onClose()}>{t('取消')}</button>
        <button className="px-btn-primary rounded-[var(--radius-btn)] bg-[var(--accent)] px-3 py-1.5" type="submit" tabIndex={0} disabled={busy}>{item ? t('保存修改') : t('创建交付物')}</button>
      </div>
    </form>
  </Dialog>;
}
