import { isTauriRuntime } from '../data/repository';
import { deliverySize, retainedFiles } from '../domain/delivery';
import { materialName } from '../domain/deliverables';
import type { Deliverable } from '../domain/types';
import { cleanCopies, unusedCopies } from '../platform/delivery';
import type { GetStore } from './types';

import { t } from '../i18n';
export function copyImpact(get: GetStore, removed: Deliverable[]) {
  const files = retainedFiles(removed);
  if (!files.size) return '';
  const deleted = new Set(removed);
  const remaining = retainedFiles(get().projects.flatMap(p => p.deliverables.filter(d => !deleted.has(d))));
  const names = [...files].filter(([hash]) => !remaining.has(hash)).map(([hash, m]) => materialName(m.kind, m.value) + ' · ' + hash.slice(0, 10));
  if (!names.length) return t('共用的交付副本将保留。');
  return t('以下 ') + names.length + t(' 份副本将失去引用，删除后另行确认是否清理。需要迁移时请先在设置中备份清单和副本。') + names.join('、');
}

export async function offerCopyCleanup(get: GetStore, removed?: Deliverable[]) {
  if (!isTauriRuntime()) return;
  const files = removed && retainedFiles(removed);
  if (files && !files.size) return;
  try {
    await get().flushPersist(true);
    const unused = (await unusedCopies()).filter(f => !files || files.has(f.hash));
    if (!unused.length) {
      if (!removed) get().showToast(t('没有可清理的副本'));
      return;
    }
    const names = unused.map(({ hash }) => {
      const m = files?.get(hash);
      return (m ? materialName(m.kind, m.value) + ' · ' : '') + hash.slice(0, 10);
    });
    const size = deliverySize(unused.reduce((sum, f) => sum + f.size, 0));
    const ok = await get().requestConfirm({
      title: t('清理 ') + unused.length + t(' 份未引用副本（') + size + '）？',
      message: names.join('、') + t('。只清理流沙本机副本，原件、独立备份和仍被引用的副本会保留。普通备份无法恢复文件。'),
      confirmLabel: t('清理副本'), cancelLabel: t('保留副本'), danger: true,
    });
    if (!ok) return;
    await get().flushPersist(true);
    const keep = retainedFiles(get().projects.flatMap(p => p.deliverables));
    const pending = unused.map(f => f.hash).filter(hash => !keep.has(hash));
    const count = pending.length ? await cleanCopies(pending) : 0;
    get().showToast(t('已清理 ') + count + t(' 份副本'));
  } catch {
    get().showToast(t('未能完成副本清理，请到设置中重试'));
  }
}
