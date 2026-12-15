import { isLocalPath, pathForDisplay, pathKey } from './localPath';
import type { DeliveryFile, DeliveryRecord, Deliverable, LocalResource, NoteItem, Project, ProjectLink } from './types';
import { uid } from './taskPatch';
import { formatIsoDate, isoDateOfTs, parseIsoDate, todayIso } from '../utils/date';

import { t as _t } from '../i18n';
export type MaterialKind = LocalResource['kind'] | 'link';
export interface MaterialInput {
  id?: string;
  kind: MaterialKind;
  name: string;
  value: string;
  evidence?: boolean;
}
export interface Material extends MaterialInput { id: string; evidence: boolean; linkKind?: ProjectLink['kind'] }
type MaterialBinding = MaterialInput | { id: string; evidence?: boolean };
export interface CriterionInput { id?: string; title: string; checked?: boolean }
export interface DeliverableInput {
  title?: string;
  milestoneId?: string | null;
  targetDate?: string | null;
  outcomeNote?: string;
  /** 只写入这一次的历程，保留原有交付结果。 */
  transitionNote?: string;
  status?: Deliverable['status'];
  materials?: MaterialBinding[];
  criteria?: CriterionInput[];
  evidenceNoteIds?: string[];
  confirmIncomplete?: boolean;
  confirmation?: { note: string; files: DeliveryFile[] };
}

type Resources = Pick<Project, 'links' | 'localPaths'>;
export type StoredDeliverable = Omit<Deliverable, 'materialRefs' | 'criteria' | 'statusHistory'> &
  Partial<Pick<Deliverable, 'materialRefs' | 'criteria' | 'statusHistory'>> & { linkUrl?: string; localPath?: string };

export const LINK_PROTOCOLS = ['https:', 'http:', 'zotero:', 'obsidian:', 'vscode:', 'cursor:'];
export const LINK_HINT = _t('支持 https://、http://、zotero://、obsidian://、vscode:// 和 cursor://');

/** 返回交给系统打开的 URL。链接与本机路径走不同入口。 */
export function externalUrl(value: string): string | null {
  const text = value.trim();
  if (!/^[a-z]+:\/\/[^\s\\]+$/i.test(text) || Array.from(text).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return null;
  try {
    const url = new URL(text);
    return LINK_PROTOCOLS.includes(url.protocol) ? url.href : null;
  } catch { return null; }
}
// 仅供项目内显示名提示使用。路径和网址仍由 materialKey 判断。
export const materialNameKey = (name: string) => name.trim().replace(/[A-Z]/g, c => c.toLowerCase());

export function materialName(kind: MaterialKind, value: string): string {
  if (kind === 'link') {
    try { const url = new URL(value); return url.hostname || url.protocol.replace(':', ''); }
    catch { return _t('网页链接'); }
  }
  return pathForDisplay(value).split('/').pop() || _t('本地路径');
}

export function materialSource(m: MaterialInput) {
  const type = { file: _t('文件'), folder: _t('目录'), path: _t('本地路径'), link: _t('链接') }[m.kind];
  return type + ' · ' + m.value;
}

export function bindingLabel(m: MaterialInput) {
  return m.name.trim() || (m.value.trim() ? materialName(m.kind, m.value.trim()) : '');
}

// 桌面窗口和离线 MCP 分别从系统取得主目录。浏览器没有这个信息时保留原路径。
let materialHome: string | null = null;
export function setMaterialHomeDirectory(home: string | null) {
  materialHome = home === null ? null : pathForDisplay(home);
}

export function materialKey(kind: MaterialKind, value: string) {
  if (kind === 'link') return 'url:' + (externalUrl(value) ?? value);
  return 'path:' + pathKey(value, materialHome);
}
export function projectMaterials(project: Resources): Material[] {
  return [
    ...project.links.map(l => ({ id: l.id, name: l.label, value: l.url, kind: 'link' as const, linkKind: l.kind, evidence: false })),
    ...project.localPaths.map(l => ({ id: l.id, name: l.label, value: l.path, kind: l.kind, evidence: false })),
  ];
}
/** 项目里另一条指向同一目标的资料：改路径或网址时不能撞上，否则重开后两条会并成一条 */
export function sameTargetMaterial(project: Resources, id: string, kind: MaterialKind, value: string) {
  const target = materialKey(kind, value);
  return projectMaterials(project).find(m => m.id !== id && materialKey(m.kind, m.value) === target);
}
export function projectMaterialCount(project: Resources) {
  return new Set(projectMaterials(project).map(m => materialKey(m.kind, m.value))).size;
}
export function deliverableMaterials(project: Resources, d: Deliverable): Material[] {
  const all = new Map(projectMaterials(project).map(m => [m.id, m]));
  return d.materialRefs.flatMap(ref => {
    const material = all.get(ref.id);
    return material ? [{ ...material, evidence: ref.evidence }] : [];
  });
}
export function deliverableNotes(notes: NoteItem[], projectId: string, id: string) {
  return notes.filter(n => n.projectId === projectId && n.refs.some(r => r.kind === 'deliverable' && r.id === id));
}
/** 确认交付前有没有可核对的东西：未勾的条件、材料或关联笔记。 */
export function needsDeliveryCheck(project: Project, notes: NoteItem[], d: Deliverable) {
  return d.criteria.some(c => !c.checkedOn) || d.materialRefs.length > 0 || deliverableNotes(notes, project.id, d.id).length > 0;
}
/** 交付物在 a..b 这几天动过：换了状态、勾了验收条件，或者改过 */
export function deliverableTouched(d: Deliverable, a: string, b: string) {
  const within = (x: string) => x >= a && x <= b;
  return d.statusHistory.some(h => within(h.date)) || d.criteria.some(c => c.checkedOn !== null && within(c.checkedOn)) || within(isoDateOfTs(d.updatedAt));
}
/** 交付物在 a..b 这几天进入「已交付」。状态记录的第一条是新建时或 2.9.0 以前补记的原状态，不算 */
export function deliveredWithin(d: Deliverable, a: string, b: string) {
  return d.statusHistory.some((h, i) => i > 0 && h.status === 'delivered' && h.date >= a && h.date <= b);
}
export function isNoteEvidence(note: NoteItem, id: string) {
  return note.refs.some(ref => ref.kind === 'deliverable' && ref.id === id && ref.evidence);
}

/** 只传 ID 时绑定原件；携带材料字段时新增或编辑，同一目标复用已有记录。 */
function bindMaterial(resources: Resources, input: MaterialBinding, legacyId?: string): string {
  if (!('kind' in input)) {
    if (!resources.links.some(l => l.id === input.id) && !resources.localPaths.some(p => p.id === input.id)) {
      throw new Error(_t('这条材料已移除，请重新选择'));
    }
    return input.id;
  }
  const name = input.name.trim(), value = input.value.trim(), kind = input.kind;
  if (!name || !value) throw new Error(_t('请填写材料名称和链接或路径'));
  const all = projectMaterials(resources);
  const current = input.id ? all.find(m => m.id === input.id) : undefined;
  if (input.id && !current) throw new Error(_t('这条材料已移除，请重新选择'));
  if (!legacyId) {
    if (kind === 'link' && !externalUrl(value)) throw new Error(LINK_HINT);
    const retainedPath = current && current.kind !== 'link' && current.value === value;
    if (kind !== 'link' && !retainedPath && !isLocalPath(value)) throw new Error(_t('请选择本地文件、文件夹，或填写绝对路径、~/ 开头的路径'));
  }
  const target = materialKey(kind, value);
  const matching = all.find(m => materialKey(m.kind, m.value) === target && m.id !== current?.id);
  if (!current && matching) return matching.id;
  if (current && matching && materialKey(current.kind, current.value) !== target) throw new Error(_t('项目里已有这个目标，请选择已有材料'));
  let id = current?.id ?? legacyId ?? uid('mat');
  if (legacyId) {
    let n = 1;
    while (all.some(m => m.id === id)) id = legacyId + '-' + n++;
  }
  const previous = resources.links.find(l => l.id === id) ?? resources.localPaths.find(l => l.id === id);
  const owner = (!previous || previous.deliverableOnly) ? { deliverableOnly: true } : {};
  if (current?.kind === 'link' && kind !== 'link') resources.links = resources.links.filter(l => l.id !== id);
  if (current && current.kind !== 'link' && kind === 'link') resources.localPaths = resources.localPaths.filter(l => l.id !== id);
  if (kind === 'link') {
    const old = resources.links.find(l => l.id === id);
    const link: ProjectLink = { id, kind: old?.kind ?? 'other', label: name, url: value, ...owner };
    resources.links = old ? resources.links.map(l => l.id === id ? link : l) : [...resources.links, link];
  } else {
    const path: LocalResource = { id, kind, label: name, path: value, ...owner };
    resources.localPaths = resources.localPaths.some(l => l.id === id)
      ? resources.localPaths.map(l => l.id === id ? path : l) : [...resources.localPaths, path];
  }
  return id;
}

function validRecord(r: DeliveryRecord) {
  return r && typeof r.id === 'string' && typeof r.title === 'string' && typeof r.note === 'string'
    && (r.confirmedAt === null || (Number.isSafeInteger(r.confirmedAt) && Number.isFinite(new Date(r.confirmedAt).getTime())))
    && (r.criteria === undefined || (r.confirmedAt !== null && Array.isArray(r.criteria)
      && r.criteria.every(c => c && typeof c.id === 'string' && typeof c.title === 'string'
        && (c.checkedOn === null || (typeof c.checkedOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.checkedOn)
          && formatIsoDate(parseIsoDate(c.checkedOn)) === c.checkedOn)))
      && new Set(r.criteria.map(c => c.id)).size === r.criteria.length))
    && (r.trace === undefined || (r.confirmedAt !== null && r.trace
      && Array.isArray(r.trace.released) && r.trace.released.every(t => t && typeof t.id === 'string' && typeof t.title === 'string'
        && (t.projectId === null || typeof t.projectId === 'string') && typeof t.projectTitle === 'string')
      && Array.isArray(r.trace.sources) && r.trace.sources.every(s => s && [s.projectId, s.projectTitle, s.cardId, s.title,
        s.recordId, s.taskId, s.taskTitle].every(v => typeof v === 'string'))
      && Array.isArray(r.trace.returns) && r.trace.returns.every(e => e && Number.isSafeInteger(e.at)
        && Number.isFinite(new Date(e.at).getTime()) && typeof e.note === 'string')))
    && Array.isArray(r.notes) && r.notes.every(n => n && typeof n.id === 'string' && typeof n.title === 'string')
    && Array.isArray(r.materials) && r.materials.every(m => m && typeof m.id === 'string' && typeof m.name === 'string'
      && typeof m.value === 'string' && ['link', 'file', 'folder', 'path'].includes(m.kind)
      && (m.sha256 === undefined ? m.kept === undefined && m.size === undefined && m.modified === undefined : r.confirmedAt !== null && (m.kind === 'file' || m.kind === 'path') && typeof m.sha256 === 'string'
        && /^[a-f0-9]{64}$/.test(m.sha256) && Number.isSafeInteger(m.size) && m.size! >= 0 && Number.isSafeInteger(m.modified) && m.modified! >= 0 && typeof m.kept === 'boolean'));
}

export function migrateDeliverables(resources: Resources, stored: StoredDeliverable[]) {
  const paths = new Map<string, LocalResource>();
  for (const path of resources.localPaths) {
    const key = materialKey(path.kind, path.path);
    const previous = paths.get(key);
    // 资料页直接绑定的名称和所有权优先；其余保留先前的 ID。
    if (!previous || (previous.deliverableOnly && !path.deliverableOnly)) paths.set(key, path);
  }
  const aliases = new Map<string, string>();
  for (const path of resources.localPaths) {
    const key = materialKey(path.kind, path.path);
    const canonical = paths.get(key)!;
    if (canonical.id === path.id) continue;
    aliases.set(path.id, canonical.id);
    if (canonical.kind === 'path' && path.kind !== 'path') paths.set(key, { ...canonical, kind: path.kind });
  }
  const pool = { ...resources, localPaths: [...paths.values()] };
  const deliverables = stored.map(({ linkUrl, localPath, materialRefs, criteria, statusHistory, records, ...d }): Deliverable => {
    let refs = materialRefs ?? [];
    if (refs.some(r => aliases.has(r.id))) {
      const evidenceById = new Map<string, boolean>();
      for (const ref of refs) {
        const id = aliases.get(ref.id) ?? ref.id;
        evidenceById.set(id, ref.evidence || !!evidenceById.get(id));
      }
      refs = Array.from(evidenceById, ([id, evidence]) => ({ id, evidence }));
    }
    // 旧格式仅在第一次读取时翻译；稳定 id 让离线 MCP 和尚未落盘的主窗口也看到同一份材料。
    if (!materialRefs) {
      for (const [kind, raw] of [['link', linkUrl], ['path', localPath]] as const) {
        const value = raw?.trim();
        if (!value) continue;
        const id = bindMaterial(pool, { kind, name: materialName(kind, value), value }, 'mat-' + d.id + '-' + kind);
        refs.push({ id, evidence: false });
      }
    }
    if (records !== undefined && (!Array.isArray(records) || !records.every(validRecord))) {
      throw new Error('「' + d.title + _t('」的交付清单不完整，请检查备份或使用较新版本的流沙'));
    }
    const history = records ?? [];
    return { ...d, ...(history.length && { records: history }), outcomeNote: d.outcomeNote ?? '', materialRefs: refs, criteria: criteria ?? [], statusHistory: statusHistory ?? [] };
  });
  return { ...pool, deliverables };
}

/** 自己直接绑定的项目资料保留。交付物独占的资源随最后一个引用一起移除。 */
export function pruneMaterials(project: Project): Project {
  const used = new Set(project.deliverables.flatMap(d => d.materialRefs.map(ref => ref.id)));
  return { ...project, links: project.links.filter(l => !l.deliverableOnly || used.has(l.id)),
    localPaths: project.localPaths.filter(l => !l.deliverableOnly || used.has(l.id)) };
}

function updatedCriteria(d: Deliverable, input: CriterionInput[], date: string) {
  const seen = new Set<string>();
  return input.map(c => {
    const previous = c.id ? d.criteria.find(x => x.id === c.id) : undefined;
    if (c.id && !previous) throw new Error(_t('验收条件已移除，请重新选择'));
    const title = c.title.trim();
    if (!title) throw new Error(_t('请填写验收条件'));
    const id = previous?.id ?? uid('criterion');
    if (seen.has(id)) throw new Error(_t('同一条验收条件不能重复'));
    seen.add(id);
    const checked = c.checked ?? !!previous?.checkedOn;
    return { id, title, checkedOn: checked ? previous?.checkedOn || date : null };
  });
}
/** 校验和生成整个变更后一次写入。记录实际状态变化，修改材料或成果说明不会刷新验收日期。 */
export function writeDeliverable(project: Project, notes: NoteItem[], id: string, input: DeliverableInput, now = Date.now()) {
  const date = todayIso(new Date(now));
  const old = project.deliverables.find(d => d.id === id);
  const d: Deliverable = old ? { ...old } : { id, title: '', status: 'not_started', milestoneId: null, targetDate: null,
    outcomeNote: '', materialRefs: [], criteria: [], statusHistory: [], updatedAt: now };
  if (input.title !== undefined) d.title = input.title.trim();
  if (!d.title) throw new Error(_t('请填写交付物名称'));
  if (input.milestoneId !== undefined) {
    if (input.milestoneId && !project.milestones.some(m => m.id === input.milestoneId)) throw new Error(_t('这个阶段已移除，请重新选择'));
    d.milestoneId = input.milestoneId;
  }
  if (input.targetDate !== undefined) d.targetDate = input.targetDate;
  if (input.outcomeNote !== undefined) d.outcomeNote = input.outcomeNote;
  if (input.criteria) d.criteria = updatedCriteria(d, input.criteria, date);
  if (input.status) d.status = input.status;
  if (old?.status !== d.status) {
    if (d.status === 'delivered' && d.criteria.some(c => !c.checkedOn) && !input.confirmIncomplete)
      throw new Error(_t('还有未勾选的验收条件。确认仍要交付时，请设置 confirm_incomplete 为 true'));
    // 2.9.0 以前的交付物没有状态记录：先记下改之前的状态，评级才知道这一步是往前还是往后
    const before = old && !old.statusHistory.length ? [{ status: old.status, date }] : [];
    d.statusHistory = [...d.statusHistory, ...before, { status: d.status, date }];
  }
  // 首次重交前单独保留旧版依据，绝不以今天的文件或时间补齐旧记录。
  if (input.confirmation && old && !old.records?.length &&
    (old.status === 'delivered' || old.statusHistory.some(h => h.status === 'delivered'))) {
    d.records = [{
      id: uid('legacy'), title: old.title, confirmedAt: null, note: '',
      materials: deliverableMaterials(project, old).filter(m => m.evidence).map(({ id, value, kind, name }) => ({ id, value, kind, name })),
      notes: deliverableNotes(notes, project.id, id).filter(n => isNoteEvidence(n, id)).map(n => ({ id: n.id, title: n.title })),
    }];
  }
  const pool = { links: project.links, localPaths: project.localPaths };
  if (input.materials) {
    const seen = new Set<string>();
    d.materialRefs = input.materials.map(m => {
      const resourceId = bindMaterial(pool, m);
      if (seen.has(resourceId)) throw new Error(_t('同一份材料只需添加一次'));
      seen.add(resourceId);
      return { id: resourceId, evidence: m.evidence ?? old?.materialRefs.find(r => r.id === resourceId)?.evidence ?? false };
    });
  }
  if (input.evidenceNoteIds) {
    const selected = new Set(input.evidenceNoteIds);
    if ([...selected].some(key => !notes.some(n => n.id === key && n.projectId === project.id)))
      throw new Error(_t('验收依据只能选择本项目的笔记'));
    notes = notes.map(n => {
      if (n.projectId !== project.id) return n;
      const ref = n.refs.find(r => r.kind === 'deliverable' && r.id === id);
      const evidence = selected.has(n.id);
      if (Boolean(ref?.evidence) === evidence) return n;
      return { ...n, updatedAt: now, refs: [...n.refs.filter(r => r !== ref), { kind: 'deliverable' as const, id, evidence }] };
    });
  }
  if (input.confirmation) {
    if (d.status !== 'delivered') throw new Error(_t('请先确认交付'));
    const files = new Map(input.confirmation.files.map(f => [f.id, f]));
    const record: DeliveryRecord = {
      id: uid('receipt'), title: d.title, confirmedAt: now, note: input.confirmation.note.trim(),
      criteria: d.criteria.map(({ id, title, checkedOn }) => ({ id, title, checkedOn })),
      materials: deliverableMaterials(pool, d).filter(m => m.evidence).map(({ id, value, kind, name }) => {
        const file = files.get(id);
        files.delete(id);
        return { id, value, kind, name, ...file };
      }),
      notes: deliverableNotes(notes, project.id, id).filter(n => isNoteEvidence(n, id)).map(n => ({ id: n.id, title: n.title })),
    };
    if (files.size || !validRecord(record)) throw new Error(_t('定稿材料已变化，请重新核对'));
    d.records = [...(d.records ?? []), record];
  }
  d.updatedAt = now;
  const deliverables = old ? project.deliverables.map(item => item.id === id ? d : item) : [...project.deliverables, d];
  return { project: pruneMaterials({ ...project, ...pool, deliverables, updatedAt: now }), notes, deliverable: d };
}
export interface CrossProjectMaterial {
  projectId: string;
  projectTitle: string;
  kind: 'project-material' | 'deliverable-material';
  deliverableId?: string;
  deliverableTitle?: string;
  evidence?: boolean;
  materialId: string;
}

export function alsoUsedIn(projects: Project[], currentProjectId: string, kind: MaterialKind, value: string): CrossProjectMaterial[] {
  const key = materialKey(kind, value);
  const matches: CrossProjectMaterial[] = [];
  for (const p of projects) {
    if (p.id === currentProjectId || p.status === 'done') continue;
    for (const material of [...p.links, ...p.localPaths]) {
      const location = 'url' in material ? materialKey('link', material.url) : materialKey(material.kind, material.path);
      if (location !== key) continue;
      const common = { projectId: p.id, projectTitle: p.title, materialId: material.id };
      if (!material.deliverableOnly) matches.push({ ...common, kind: 'project-material' });
      for (const d of p.deliverables) {
        const ref = d.materialRefs.find(r => r.id === material.id);
        if (ref) {
          matches.push({ ...common, kind: 'deliverable-material', deliverableId: d.id, deliverableTitle: d.title, evidence: ref.evidence });
        }
      }
    }
  }
  return matches;
}

export function sharedMaterialMoves(projects: Project[], before: Project, after: Resources) {
  const original = new Map(projectMaterials(before).map(m => [m.id, m]));
  return projectMaterials(after).flatMap(next => {
    const old = original.get(next.id);
    if (!old || materialKey(old.kind, old.value) === materialKey(next.kind, next.value)) return [];
    const matches = alsoUsedIn(projects, before.id, old.kind, old.value);
    return matches.length ? [{ old, next, matches }] : [];
  });
}

/** 各项目保留自己的资料 id 和名称，交付卡继续引用同一条记录。 */
export function moveSharedMaterials(projects: Project[], moves: ReturnType<typeof sharedMaterialMoves>): Project[] {
  if (!moves.length) return projects;
  return projects.map(project => {
    if (project.status === 'done') return project;
    const pool = { links: project.links, localPaths: project.localPaths };
    for (const { old, next, matches } of moves) {
      const ids = new Set(matches.filter(m => m.projectId === project.id).map(m => m.materialId));
      if (!ids.size) continue;
      for (const material of projectMaterials(project)) {
        if (!ids.has(material.id) || materialKey(material.kind, material.value) !== materialKey(old.kind, old.value)) continue;
        if (sameTargetMaterial(pool, material.id, next.kind, next.value)) {
          throw new Error(_t('「{0}」已有这份资料，未保存。可重试并选择「只改这里」', [project.title]));
        }
        bindMaterial(pool, { ...material, kind: next.kind, value: next.value });
      }
    }
    return pool.links === project.links && pool.localPaths === project.localPaths ? project : { ...project, ...pool, updatedAt: Date.now() };
  });
}
