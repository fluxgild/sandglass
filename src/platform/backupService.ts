import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../data/repository';
import type { SandglassSnapshot } from '../domain/types';
import { todayIso } from '../utils/date';

/** 覆盖性操作前的安全备份 */
import { t } from '../i18n';
import { live } from '../i18n/live';
export type SafetyReason = 'import' | 'reset' | 'clear';

export interface BackupEntry {
  name: string;
  size: number;
  modifiedMs: number;
}

const pad = (n: number) => String(n).padStart(2, '0');
const stampNow = (d = new Date()) =>
  `${todayIso(d)}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const pendingMaterialBackups = new Map<number, Promise<void>>();

/** 与「导出备份」同格式：可以直接用「从备份恢复」导入 */
export const backupPayload = (s: SandglassSnapshot) =>
  JSON.stringify(
    {
      projects: s.projects,
      tasks: s.tasks,
      focusSessions: s.focusSessions,
      dailyReviews: s.dailyReviews,
      dayGrades: s.dayGrades,
      notes: s.notes,
      dueItems: s.dueItems,
      activity: s.activity,
      settings: s.settings,
    },
    null,
    2,
  );

export const formatSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

export const RESTORE_ACTIVE_TIMER = t('请先结束并保存本轮专注，再重试恢复备份');

export const SAFETY_LABEL: Record<SafetyReason, string> = live(() => ({
  import: t('恢复备份前'),
  reset: t('换成演示数据前'),
  clear: t('清空数据前'),
}));

/** 备份文件名 → 给人看的说明 */
export function describeBackup(name: string): { kind: string; when: string } {
  const manual = /^manual-(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})-[a-f0-9-]+\.json$/.exec(name);
  if (manual) return { kind: t('手动备份'), when: `${manual[1]} ${manual[2]}:${manual[3]}:${manual[4]}` };
  const daily = /^daily-(\d{4})-(\d{2})-(\d{2})\.json$/.exec(name);
  if (daily) return { kind: t('每日自动'), when: `${daily[2]}-${daily[3]}` };
  const safety = /^before-([a-z]+)-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})\d{2}(?:-\d+)?\.json$/.exec(name);
  if (safety) {
    const kind = safety[1] === 'materials' ? t('迁移交付材料前') : SAFETY_LABEL[safety[1] as SafetyReason] ?? t('操作前');
    return { kind, when: `${safety[3]}-${safety[4]} ${safety[5]}:${safety[6]}` };
  }
  return { kind: t('备份'), when: name };
}

export const backupService = {
  available: () => isTauriRuntime(),

  async list(): Promise<BackupEntry[]> {
    if (!isTauriRuntime()) return [];
    return invoke<BackupEntry[]>('backup_list');
  },

  async read(name: string): Promise<unknown> {
    return JSON.parse(await invoke<string>('backup_read', { name }));
  },

  async manual(snapshot: SandglassSnapshot): Promise<void> {
    const name = `manual-${stampNow()}-${crypto.randomUUID()}.json`;
    await invoke('backup_write', { name, contents: backupPayload(snapshot) });
  },

  beforeMaterials(raw: string, savedAt: number): Promise<void> {
    const pending = pendingMaterialBackups.get(savedAt);
    if (pending) return pending;
    const write = this.list().then(async entries => {
      const prefix = 'before-materials-';
      const suffix = `-${savedAt}.json`;
      if (entries.some(e => e.name.startsWith(prefix) && e.name.endsWith(suffix))) return;
      // 保留策略按备份时间排序。末尾的快照时间用于识别尚未重新保存的同一份旧数据。
      await invoke('backup_write', { name: prefix + stampNow() + suffix, contents: raw });
    }).finally(() => pendingMaterialBackups.delete(savedAt));
    pendingMaterialBackups.set(savedAt, write);
    return write;
  },

  /** 今天还没有每日备份就存一份；返回是否新写入 */
  async ensureDaily(snapshot: SandglassSnapshot, today = todayIso()): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    const name = `daily-${today}.json`;
    const existing = await this.list();
    if (existing.some((e) => e.name === name)) return false;
    await invoke('backup_write', { name, contents: backupPayload(snapshot) });
    return true;
  },

  /** 覆盖性操作前存一份。写不成就抛出原因，调用方据此取消操作；浏览器预览没有备份功能，直接返回 */
  async safety(reason: SafetyReason, snapshot: SandglassSnapshot): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('backup_write', { name: `before-${reason}-${stampNow()}.json`, contents: backupPayload(snapshot) });
  },
};
