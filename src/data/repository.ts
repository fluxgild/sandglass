import { invoke } from '@tauri-apps/api/core';
import { homeDir } from '@tauri-apps/api/path';
import { setMaterialHomeDirectory } from '../domain/deliverables';
import type { SandglassSnapshot } from '../domain/types';
import type { WindowOp } from '../domain/windowOps';
import { createSeedSnapshot } from './seed';
import { normalizeSnapshot, type RawSnapshot } from './normalize';
import { SANDGLASS_SCHEMA_V1 } from './schema';

import { t } from '../i18n';
export { normalizeSnapshot };

const BROWSER_STORAGE_KEY = 'sandglass.snapshot.v3';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function isStressPreview(): boolean {
  return import.meta.env.DEV && typeof window !== 'undefined' && !isTauriRuntime()
    && new URLSearchParams(window.location.search).has('stress');
}

/** 性能基线（F20）：只在 `vite build --mode perf` 的浏览器预览里、地址带 ?perf 时用大数据，不保存 */
export function isPerfPreview(): boolean {
  return import.meta.env.MODE === 'perf' && typeof window !== 'undefined' && !isTauriRuntime()
    && new URLSearchParams(window.location.search).has('perf');
}

/** 本地数据存在但无法解析：原文已另存备份，绝不能用演示数据覆盖 */
export class SnapshotCorruptError extends Error {
  constructor(public readonly backupKey: string, cause: unknown) {
    super(
      t('本地数据无法解析，已原样备份为「{0}」，未做任何覆盖。', [backupKey]) +
        `（${cause instanceof Error ? cause.message : String(cause)}）`,
    );
    this.name = 'SnapshotCorruptError';
  }
}

const UPSERT_SQL = `INSERT INTO sandglass_kv (key, value, updated_at)
  VALUES (?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`;

const parseOps = (raws: string[]) => raws.map((raw) => JSON.parse(raw) as WindowOp);

class SandglassRepository {
  private sqliteInitialized = false;
  /** 开发用大数据集（?stress）：只在内存里，不保存 */
  private ephemeral = false;

  private async ensureSqlite(): Promise<void> {
    if (this.sqliteInitialized || !isTauriRuntime()) return;
    setMaterialHomeDirectory(await homeDir().catch(() => null));
    await invoke('execute_transaction', {
      statements: SANDGLASS_SCHEMA_V1.map((sql) => ({ sql, params: [] })),
    });
    this.sqliteInitialized = true;
  }

  private async parseOrBackup(raw: string, backup: (key: string) => Promise<void>, beforeMaterials?: () => Promise<void>): Promise<SandglassSnapshot> {
    let data: RawSnapshot;
    let snapshot: SandglassSnapshot;
    try {
      data = JSON.parse(raw);
      snapshot = normalizeSnapshot(data);
    } catch (err) {
      const backupKey = `snapshot.corrupt.${Date.now()}`;
      return backup(backupKey).then(
        () => {
          throw new SnapshotCorruptError(backupKey, err);
        },
        () => {
          throw new SnapshotCorruptError(t('{0}（备份失败，原始数据仍在 snapshot 键中）', [backupKey]), err);
        },
      );
    }
    if (beforeMaterials && Array.isArray(data.projects) && data.projects.some(p =>
      Array.isArray(p.deliverables) && p.deliverables.some(d => !d.materialRefs && (d.linkUrl || d.localPath)))) {
      await beforeMaterials();
    }
    return snapshot;
  }

  private async select<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    await this.ensureSqlite();
    const url = await invoke<string>('get_database_url');
    const { default: Database } = await import('@tauri-apps/plugin-sql');
    const db = await Database.load(url);
    return db.select<T[]>(sql, params);
  }

  private parseSnapshotRow(raw: string, savedAt?: number, onMigrated?: () => void): Promise<SandglassSnapshot> {
    return this.parseOrBackup(raw, key =>
      invoke('execute_transaction', {
        statements: [{ sql: UPSERT_SQL, params: [key, raw, Date.now()] }],
      }),
      savedAt === undefined ? undefined : async () => {
        const { backupService } = await import('../platform/backupService');
        await backupService.beforeMaterials(raw, savedAt);
        onMigrated?.();
      },
    );
  }

  /**
   * 读取快照。只有在「确认不存在任何快照」时才写入演示数据；
   * 读取或解析失败一律抛错交给界面处理，不回退、不覆盖。
   */
  async load(onMigrated?: () => void): Promise<SandglassSnapshot> {
    if (isTauriRuntime()) {
      const rows = await this.select<{ value: string; updated_at: number }>(
        'SELECT value, updated_at FROM sandglass_kv WHERE key = ?',
        ['snapshot'],
      );
      if (rows.length > 0 && rows[0].value) return this.parseSnapshotRow(rows[0].value, rows[0].updated_at, onMigrated);
      const seed = createSeedSnapshot();
      await this.save(seed);
      return seed;
    }

    if (isStressPreview()) {
      this.ephemeral = true;
      const { createStressSnapshot } = await import('./stressSeed');
      return createStressSnapshot();
    }
    if (import.meta.env.MODE === 'perf' && isPerfPreview()) {
      this.ephemeral = true;
      const { createPerfSnapshot } = await import('./perfSeed');
      return createPerfSnapshot();
    }

    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(BROWSER_STORAGE_KEY);
    } catch {
      raw = null;
    }
    if (raw) {
      const value = raw;
      return this.parseOrBackup(value, async (key) => {
        window.localStorage.setItem(`${BROWSER_STORAGE_KEY}.${key}`, value);
      }, async () => {
        const key = `${BROWSER_STORAGE_KEY}.before-materials`;
        if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value);
        onMigrated?.();
      });
    }
    const seed = createSeedSnapshot();
    await this.save(seed);
    return seed;
  }

  /**
   * 菜单栏读取（F9）：快照和操作队列用同一条语句读，两者一致。
   * 还没有快照时只在内存里放演示数据，不写入——只有主窗口写快照。
   */
  async loadWithPendingOps(): Promise<{ snapshot: SandglassSnapshot; ops: WindowOp[] }> {
    if (!isTauriRuntime()) return { snapshot: await this.load(), ops: [] };
    const rows = await this.select<{ seq: number; value: string }>(
      `SELECT 0 AS seq, value FROM sandglass_kv WHERE key = 'snapshot'
       UNION ALL SELECT seq, op FROM sandglass_outbox ORDER BY seq`,
    );
    const head = rows[0]?.seq === 0 ? rows[0].value : '';
    return {
      snapshot: head ? await this.parseSnapshotRow(head) : createSeedSnapshot(),
      ops: parseOps(rows.filter((row) => row.seq !== 0).map((row) => row.value)),
    };
  }

  /** 主窗口补写时读出队列里的操作，按追加顺序 */
  async readOps(): Promise<WindowOp[]> {
    if (this.ephemeral || !isTauriRuntime()) return [];
    const rows = await this.select<{ op: string }>('SELECT op FROM sandglass_outbox ORDER BY seq');
    return parseOps(rows.map((row) => row.op));
  }

  /** 菜单栏追加一条操作；同一 id 只记一次 */
  async appendOp(op: WindowOp): Promise<void> {
    if (!isTauriRuntime()) throw new Error(t('只有桌面端的菜单栏会追加操作'));
    await this.ensureSqlite();
    await invoke('execute_transaction', {
      statements: [{
        sql: 'INSERT OR IGNORE INTO sandglass_outbox (id, op, created_at) VALUES (?, ?, ?)',
        params: [op.id, JSON.stringify(op), Date.now()],
      }],
    });
  }

  /** 保存失败会抛出，由调用方提示用户。ackOpIds：已套用进快照的操作，和快照在同一事务里删除 */
  async save(snapshot: SandglassSnapshot, ackOpIds: string[] = []): Promise<void> {
    if (this.ephemeral) return;
    const serialized = JSON.stringify(snapshot);
    if (isTauriRuntime()) {
      await this.ensureSqlite();
      const ack = ackOpIds.length
        ? [{ sql: `DELETE FROM sandglass_outbox WHERE id IN (${ackOpIds.map(() => '?').join(', ')})`, params: ackOpIds }]
        : [];
      await invoke('execute_transaction', {
        statements: [{ sql: UPSERT_SQL, params: ['snapshot', serialized, Date.now()] }, ...ack],
      });
      return;
    }
    window.localStorage.setItem(BROWSER_STORAGE_KEY, serialized);
  }
}

export const sandglassRepository = new SandglassRepository();
