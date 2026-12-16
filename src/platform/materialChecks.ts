import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../data/repository';
import type { FileStamp, LocalResource, Project } from '../domain/types';
import type { MaterialTarget } from './materials';
import { t } from '../i18n';

export type Probe = { source: string; stamp: FileStamp | null; sha256: string | null };
export type Check = { status: 'ok' | 'updated' | 'missing' | 'unavailable' | 'changed'; label: string; folder?: boolean; current?: Probe; previous?: FileStamp };

export async function probeMaterial(target: MaterialTarget) {
  if (!isTauriRuntime()) throw 'desktop';
  return invoke<Probe>('probe_material', { target });
}

// 每个绑定只有一个本机基准。source 是原路径的摘要，改名保留基准，换绑重新建立。
function key(projectId: string, id: string) {
  return 'sandglass.material.v1.' + JSON.stringify([projectId, id]);
}

export function remember(projectId: string, id: string, current: Probe) {
  try {
    localStorage.setItem(key(projectId, id), JSON.stringify(current));
    return true;
  } catch { return false; }
}

function baseline(project: Project, item: LocalResource, source: string): Probe | undefined {
  try {
    const record: Probe | null = JSON.parse(localStorage.getItem(key(project.id, item.id)) || 'null');
    if (record?.source === source && (record.stamp === null ? item.kind === 'path' :
      record.stamp && Number.isFinite(record.stamp.size) && Number.isFinite(record.stamp.modified))) return record;
  } catch { /* 仍可用交付清单核对 */ }
  let latest = -1;
  let result: Probe | undefined;
  for (const card of project.deliverables) {
    for (const record of card.records ?? []) {
      const file = record.materials.find(m => m.id === item.id && m.value === item.path);
      if (!file?.sha256 || file.size == null || file.modified == null || (record.confirmedAt ?? 0) <= latest) continue;
      latest = record.confirmedAt ?? 0;
      result = { source, stamp: { size: file.size, modified: file.modified }, sha256: file.sha256 };
    }
  }
  return result;
}

export function compareProbe(previous: Probe, current: Probe): Check {
  const a = previous.stamp, b = current.stamp;
  if (!a && !b) return { status: 'ok', label: t('目录可访问'), folder: true };
  if (!a || !b) return { status: 'changed', label: t('文件类型变化') };
  const hashed = !!previous.sha256 && !!current.sha256;
  if (a.size !== b.size || (hashed && previous.sha256 !== current.sha256))
    return { status: 'updated', label: t('内容已更新'), current, previous: a };
  if (!hashed && a.modified !== b.modified)
    return { status: 'updated', label: t('修改时间变化，内容待核对'), current, previous: a };
  return { status: 'ok', label: hashed ? (a.modified === b.modified ? t('内容一致') : t('仅时间变化，内容一致')) : t('大小和时间一致') };
}

export function probeError(error: unknown): Check {
  if (error === 'missing') return { status: 'missing', label: t('原位置找不到') };
  if (error === 'changed') return { status: 'changed', label: t('绑定、类型或读取期间有变化') };
  return { status: 'unavailable', label: error === 'denied' ? t('没有访问权限') : t('暂时无法访问') };
}

export async function checkBinding(project: Project, item: LocalResource, signal: AbortSignal): Promise<Check> {
  try {
    const current = await probeMaterial({ projectId: project.id, id: item.id, root: item.path, relative: '' });
    // 老版本的 path 没有声明类型，首次探测时也需记住它是目录还是文件。
    if (!current.stamp && item.kind !== 'path') return { status: 'ok', label: t('目录可访问'), folder: true };
    const previous = baseline(project, item, current.source);
    if (previous) return compareProbe(previous, current);
    if (signal.aborted) throw 'cancelled';
    if (!remember(project.id, item.id, current)) return { status: 'unavailable', label: t('可以读取，本机基准保存失败') };
    return current.stamp ? { status: 'ok', label: t('已记录当前版本信息') } : { status: 'ok', label: t('目录可访问'), folder: true };
  } catch (error) { return probeError(error); }
}
