import { isWindows } from './system';
import { Channel, invoke } from '@tauri-apps/api/core';
import { desktopBridge } from './desktop';

// GitHub 的正式发布用于提示和手动下载。安装只接受原生更新器校验过的签名包。
import { t } from '../i18n';
export const APP_VERSION = __APP_VERSION__;
export const RELEASES_URL = 'https://github.com/Zhong0118/sandglass/releases/latest';
const LATEST_API = 'https://api.github.com/repos/Zhong0118/sandglass/releases/latest';

const LAST_CHECK_KEY = 'sandglass.update.lastCheck';
const SKIPPED_KEY = 'sandglass.update.skipped';
/** 自动检查的最短间隔；手动检查不受限 */
const AUTO_INTERVAL_MS = 20 * 60 * 60 * 1000;

export interface UpdateInfo {
  version: string;
  url: string;
  canInstall: boolean;
  publishedAt: string | null;
  /** 发布说明的前几行，去掉 Markdown 标记 */
  summary: string;
}

const parse = (v: string) =>
  v
    .trim()
    .replace(/^v/i, '')
    .split(/[-+]/)[0]
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);

/** a > b 返回正数，相等 0，a < b 负数；忽略开头的 v 和预发布后缀 */
export function compareVersions(a: string, b: string): number {
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function summarizeNotes(body: string | null | undefined, maxLines = 3): string {
  if (!body) return '';
  return body
    .split('\n')
    .map((l) => l.replace(/^#+\s*|^[-*]\s+|\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim())
    .filter(Boolean)
    .slice(0, maxLines)
    .join('\n');
}

export type UpdateCheckResult =
  | { status: 'available'; info: UpdateInfo }
  | { status: 'latest'; latest: string }
  | { status: 'error' | 'unavailable'; message: string };

export async function fetchLatestRelease(current = APP_VERSION): Promise<UpdateCheckResult> {
  const unavailable = (): UpdateCheckResult => {
    localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
    return { status: 'unavailable', message: t('当前正式发布未提供适用的 Windows x64 更新包') };
  };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(LATEST_API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', signal: controller.signal });
    if (res.status === 404) return isWindows ? unavailable() : { status: 'latest', latest: current }; // 还没有正式发布
    if (!res.ok) return { status: 'error', message: t('GitHub 返回 {0}', [res.status]) };
    const data = (await res.json()) as {
      tag_name?: string; published_at?: string | null; body?: string | null;
      draft?: boolean; prerelease?: boolean; assets?: { name: string }[];
    };
    const tag = data.tag_name ?? '';
    if (data.draft || data.prerelease || !/^v?\d+\.\d+\.\d+$/.test(tag)) {
      return { status: 'error', message: t('未找到有效的正式版本，请稍后重试') };
    }
    const version = tag.replace(/^v/i, '');
    const assets = new Set(data.assets?.map(asset => asset.name));
    const canInstall = supportsAppUpdate() && assets.has('latest.json');
    if (isWindows) {
      if (!canInstall || !assets.has(`Sandglass_${version}_x64-setup.exe`)) return unavailable();
      if (!await invoke<boolean>('windows_update_matches', { version })) return unavailable();
    }
    localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
    if (compareVersions(tag, current) <= 0) return { status: 'latest', latest: version };
    return {
      status: 'available',
      info: {
        version,
        url: RELEASES_URL,
        canInstall,
        publishedAt: data.published_at ?? null,
        summary: summarizeNotes(data.body),
      },
    };
  } catch {
    return { status: 'error', message: t('连不上 GitHub，稍后再试') };
  } finally {
    clearTimeout(timeout);
  }
}

export function supportsAppUpdate() {
  return desktopBridge.isDesktop() && !import.meta.env.DEV;
}

export async function installRelease(version: string, onProgress: (percent: number) => void) {
  const progress = new Channel<number>();
  progress.onmessage = onProgress;
  await invoke('install_update', { version, progress });
}

export const finishWindowsUpdate = (version: string) => invoke<void>('finish_windows_update', { version });
export const restartAfterUpdate = () => invoke<void>('restart_after_update');

export function shouldAutoCheck(now = Date.now()): boolean {
  const last = Number(localStorage.getItem(LAST_CHECK_KEY) || 0);
  return now - last >= AUTO_INTERVAL_MS;
}

export const skippedVersion = () => localStorage.getItem(SKIPPED_KEY);
export const skipVersion = (v: string) => localStorage.setItem(SKIPPED_KEY, v);
