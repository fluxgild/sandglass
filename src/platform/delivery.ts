import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../data/repository';
import { uid } from '../domain/taskPatch';
import type { DeliveryFile, DeliveryMaterial, FileStamp } from '../domain/types';
import type { MaterialTarget } from './materials';

import { t } from '../i18n';
export function targetFor(projectId: string, material: DeliveryMaterial, receipt?: string, copy = false): MaterialTarget {
  return { projectId, id: material.id, root: material.value, relative: '', receipt, copy };
}

export async function fileStamp(target: MaterialTarget) {
  if (!isTauriRuntime()) throw 'desktop';
  return invoke<FileStamp | null>('delivery_stamp', { target });
}

type Request = { target: MaterialTarget; expected: FileStamp; kept: boolean };
export async function captureDelivery(files: Request[], signal: AbortSignal) {
  if (!files.length) return { files: [], created: [] };
  if (signal.aborted) throw 'cancelled';
  const job = uid('capture');
  const stop = () => { void invoke('cancel_delivery', { job }).catch(() => {}); };
  signal.addEventListener('abort', stop);
  try {
    const results = await invoke<(DeliveryFile & { created: boolean })[]>('capture_delivery', { job, files });
    const created: string[] = [];
    const captured = results.map(({ created: added, ...file }) => {
      if (added) created.push(file.sha256);
      return file;
    });
    return { files: captured, created };
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

export async function checkOriginal(target: MaterialTarget, material: DeliveryMaterial, force: boolean, signal: AbortSignal) {
  if (!material.sha256) return t('未记录当时版本');
  try {
    const stamp = await fileStamp(target);
    if (!stamp) return t('无法核对');
    if (!force && stamp.size === material.size && stamp.modified === material.modified) return t('大小和时间一致');
    if (!force && stamp.size !== material.size) return t('验收后有修改');
    const { files: [result] } = await captureDelivery([{ target, expected: stamp, kept: false }], signal);
    return result.sha256 === material.sha256 ? t('内容一致') : t('验收后有修改');
  } catch (err) {
    return err === 'missing' ? t('原件找不到') : t('无法核对');
  }
}

export const transferCopies = (restore: boolean) => invoke<string[] | null>('transfer_copies', { restore });
export const unusedCopies = () => invoke<{ hash: string; size: number }[]>('unused_copies');
export const cleanCopies = (hashes: string[]) => invoke<number>('clean_copies', { hashes });
