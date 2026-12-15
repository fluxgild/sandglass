import { materialNameKey } from './deliverables';
import { pathForDisplay } from './localPath';
import type { Activity } from './activity';
import type { Deliverable, DeliveryMaterial, DeliveryRecord, DeliveryTrace, Project, Task } from './types';
import { formatTimeHHMM, isoDateOfTs } from '../utils/date';

import { t as _t } from '../i18n';
export function retainedFiles(cards: Deliverable[]) {
  const files = new Map<string, DeliveryMaterial>();
  for (const d of cards) for (const record of d.records ?? []) {
    for (const m of record.materials) if (m.kept && m.sha256) files.set(m.sha256, m);
  }
  return files;
}

export function deliveryTime(time: number) {
  return isoDateOfTs(time) + ' ' + formatTimeHHMM(time);
}

export function deliverySize(size: number) {
  if (size < 1024) return size + ' B';
  if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB';
  return (size / 1024 / 1024).toFixed(1) + ' MB';
}

export function imageType(m: DeliveryMaterial) {
  if (m.kind === 'link' || m.kind === 'folder') return '';
  const ext = /\.(png|jpe?g|webp|gif)$/i.exec(m.value)?.[1].toLowerCase();
  return ext ? 'image/' + (ext === 'jpg' ? 'jpeg' : ext) : '';
}

// 从最近的父目录起显示，遇到同名同目录才增加一级。
export function materialDirectory(m: DeliveryMaterial, siblings: DeliveryMaterial[]) {
  const parts = pathForDisplay(m.value).split('/');
  const name = parts.pop();
  let includeFile = false;
  const others: string[][] = [];
  for (const sibling of siblings) {
    if (sibling.id === m.id || sibling.kind === 'link') continue;
    const path = pathForDisplay(sibling.value).split('/');
    const file = path.pop();
    if (file !== name && materialNameKey(sibling.name) !== materialNameKey(m.name)) continue;
    if (file !== name && path.join('/') === parts.join('/')) {
      includeFile = true;
      continue;
    }
    others.push(path);
  }
  let count = 1;
  while (count < parts.length && others.some(p => p.slice(-count).join('/') === parts.slice(-count).join('/'))) count++;
  const directory = parts.slice(-count).join('/') || '/';
  return includeFile ? (others.length ? directory + '/' + name : name || m.value) : directory;
}

/** 在解除等待的同一次保存中留证。只有真正释放过这条任务的清单才算上游。 */
export function deliveryTrace(projectId: string, cardId: string, ready: Task[], state: {
  projects: Project[]; tasks: Task[]; activity: Activity[]; pendingActivity: Activity[];
}): DeliveryTrace {
  const titles = new Map(state.projects.map(p => [p.id, p.title]));
  const released = ready.map(t => ({
    id: t.id, title: t.title, projectId: t.projectId,
    projectTitle: t.projectId ? titles.get(t.projectId) ?? _t('原项目已移除') : _t('无项目'),
  }));
  const linked = new Map(state.tasks.filter(t => t.projectId === projectId && t.deliverableId === cardId).map(t => [t.id, t.title]));
  const sources: DeliveryTrace['sources'] = [];
  if (linked.size) for (const p of state.projects) for (const d of p.deliverables) {
    if (p.id === projectId && d.id === cardId) continue;
    for (const r of d.records ?? []) for (const t of r.trace?.released ?? []) {
      const taskTitle = linked.get(t.id);
      if (taskTitle !== undefined) sources.push({
        projectId: p.id, projectTitle: p.title, cardId: d.id, title: r.title, recordId: r.id, taskId: t.id, taskTitle,
      });
    }
  }
  const returns: DeliveryTrace['returns'] = [];
  // 使用事件顺序，不靠同一天的日期猜测退回属于哪一次交付。
  for (const e of [...state.pendingActivity, ...state.activity]) {
    if (e.projectId !== projectId || e.object !== 'delivery' || e.objectId !== cardId) continue;
    if (e.action === 'deliver') break;
    if (e.action === 'reject') returns.push({ at: e.at, note: e.note ?? '' });
  }
  return { released, sources, returns };
}

export interface ReceiptChange { field: string; before: string; after: string }

/** 只对照两份清单。不读取当前原件，缺少任一摘要时不判断内容。 */
export function compareReceipts(previous: DeliveryRecord, current: DeliveryRecord) {
  const changes: ReceiptChange[] = [];
  const add = (field: string, before: string, after: string) => changes.push({ field, before, after });
  if (previous.title !== current.title) add(_t('交付物名称'), previous.title, current.title);
  if (previous.note !== current.note) add(_t('验收说明'), previous.note, current.note);
  function compare<T extends { id: string }>(field: string, left: T[], right: T[], text: (item: T) => string) {
    const remaining = new Map(left.map(item => [item.id, item]));
    for (const item of right) {
      const old = remaining.get(item.id);
      if (!old) add(_t('新增') + field, '', text(item));
      else if (text(old) !== text(item)) add(field, text(old), text(item));
      remaining.delete(item.id);
    }
    for (const item of remaining.values()) add(_t('移除') + field, text(item), '');
  }
  const known = previous.criteria !== undefined && current.criteria !== undefined;
  if (previous.criteria && current.criteria) compare(_t('验收条件'), previous.criteria, current.criteria,
    c => (c.checkedOn ? _t('已勾选 ') + c.checkedOn : _t('未勾选')) + ' · ' + c.title);
  compare(_t('笔记引用'), previous.notes, current.notes, n => n.title || _t('未命名笔记'));
  const files = new Map(previous.materials.map(m => [m.id, m]));
  const siblings = [...previous.materials, ...current.materials];
  const names = new Map<string, string | null>();
  for (const m of siblings) names.set(m.name, names.has(m.name) && names.get(m.name) !== m.id ? null : m.id);
  const name = (m: DeliveryMaterial) => {
    if (names.get(m.name) !== null) return m.name || m.value;
    return m.name + ' · ' + (m.kind === 'link' ? m.value : materialDirectory(m, siblings));
  };
  let unverified = 0;
  for (const m of current.materials) {
    const old = files.get(m.id);
    if (!old) { add(_t('新增材料'), '', name(m)); continue; }
    files.delete(m.id);
    if (old.kind !== m.kind || old.value !== m.value) add(_t('引用位置'), old.value, m.value);
    if (old.name !== m.name) add(_t('材料名称'), name(old), name(m));
    if (old.sha256 && m.sha256) {
      if (old.sha256 !== m.sha256) {
        const n = old.sha256.slice(0, 12) === m.sha256.slice(0, 12) ? 64 : 12;
        add(name(m) + _t(' · 文件内容已变化（SHA-256）'), old.sha256.slice(0, n), m.sha256.slice(0, n));
      }
    } else {
      unverified++;
      if (!!old.sha256 !== !!m.sha256) add(name(m) + _t(' · 核对方式'), old.sha256 ? _t('已核对') : _t('仅记引用'), m.sha256 ? _t('已核对') : _t('仅记引用'));
    }
    if (!!old.kept !== !!m.kept) add(name(m) + _t(' · 副本'), old.kept ? _t('已留存') : _t('未留存'), m.kept ? _t('已留存') : _t('未留存'));
  }
  for (const m of files.values()) add(_t('移除材料'), name(m), '');
  return { changes, known, unverified };
}
