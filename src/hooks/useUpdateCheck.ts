import { isWindows } from '../platform/system';
import { useEffect } from 'react';
import { create } from 'zustand';
import { timerIsActive } from '../platform/timerService';
import { desktopBridge } from '../platform/desktop';
import {
  fetchLatestRelease, finishWindowsUpdate, installRelease, restartAfterUpdate, shouldAutoCheck, skippedVersion,
  supportsAppUpdate, type UpdateCheckResult, type UpdateInfo,
} from '../platform/updateService';
import { useSandglassStore } from '../store/useSandglassStore';

import { t } from '../i18n';
type UpdatePhase = 'idle' | 'checking' | 'downloading' | 'downloaded' | 'installing' | 'failed' | 'installed' | 'restarting';

interface UpdateState {
  banner: UpdateInfo | null;
  last: UpdateCheckResult | null;
  phase: UpdatePhase;
  progress: number;
  error: string;
  check: (manual: boolean) => Promise<void>;
  install: () => Promise<void>;
  finish: () => Promise<void>;
  restart: () => Promise<void>;
  dismiss: () => void;
}

// Windows 启动安装器后直接退出。下载期间或等待落盘时，仍可能开始编辑或计时。
function installationBlocker(afterSave = false) {
  const app = useSandglassStore.getState();
  if (timerIsActive(app.timer)) return t('请先结束本轮专注，再退出安装');
  if (app.taskDialog.open || app.confirmDialog || app.deliveryCheck || app.phaseSlip || app.resumePrompt ||
      document.querySelector('[aria-modal="true"], dialog[open], [data-unsaved]')) return t('请先完成当前编辑，再退出安装');
  if (app.phase !== 'ready' || app.agentAccessBusy || (afterSave && (app.hasPendingWrites() || app.saveError || app.pendingActivity.length))) {
    return t('还有操作未保存，请稍后再试');
  }
  return '';
}

export const useUpdateStore = create<UpdateState>((set, get) => ({
  banner: null,
  last: null,
  phase: 'idle',
  progress: 0,
  error: '',
  check: async (manual) => {
    const retry = manual && get().phase === 'failed';
    if (get().phase !== 'idle' && !retry) return;
    set({ phase: 'checking', error: '' });
    const last = await fetchLatestRelease();
    if (!isWindows && retry && last.status === 'error') {
      set({ phase: 'failed', error: last.message });
      return;
    }
    const banner = last.status === 'available' && (manual || skippedVersion() !== last.info.version) ? last.info : null;
    set({ phase: 'idle', last, banner });
    // 只有明确点了「检查并更新」才接着下载。启动检查仍然只提示。
    if (!isWindows && manual && banner?.canInstall) await get().install();
  },
  install: async () => {
    const { phase, last } = get();
    if (phase !== 'idle' || last?.status !== 'available' || !last.info.canInstall) return;
    set({ phase: 'downloading', progress: 0, error: '', banner: last.info });
    try {
      await installRelease(last.info.version, (progress) => {
        if (get().phase === 'downloading') set({ progress, phase: !isWindows && progress === 100 ? 'installing' : 'downloading' });
      });
      set({ phase: isWindows ? 'downloaded' : 'installed' });
    } catch (err) {
      set({ phase: 'failed', error: typeof err === 'string' ? err : t('更新失败，请稍后重试') });
    }
  },
  finish: async () => {
    const { phase, last } = get();
    if (!isWindows || phase !== 'downloaded' || last?.status !== 'available') return;
    const error = installationBlocker();
    if (error) return set({ error });
    set({ phase: 'installing', error: '' });
    const inert = document.body.inert;
    const blockShortcut = (e: KeyboardEvent) => { e.preventDefault(); e.stopImmediatePropagation(); };
    window.addEventListener('keydown', blockShortcut, true);
    document.body.inert = true;
    try {
      try {
        await useSandglassStore.getState().flushPersist(true);
      } catch {
        return set({ phase: 'downloaded', error: t('修改尚未保存，已取消安装。请先重试保存') });
      }
      const blocked = installationBlocker(true);
      if (blocked) return set({ phase: 'downloaded', error: blocked });
      await finishWindowsUpdate(last.info.version);
    } catch (err) {
      set({ phase: 'downloaded', error: typeof err === 'string' ? err : t('无法启动安装器，请重试') });
    } finally {
      document.body.inert = inert;
      window.removeEventListener('keydown', blockShortcut, true);
    }
  },
  restart: async () => {
    if (get().phase !== 'installed') return;
    const app = useSandglassStore.getState();
    if (app.taskDialog.open || app.confirmDialog || app.deliveryCheck || app.phaseSlip) {
      set({ error: t('请先完成当前编辑，再重启流沙') });
      return;
    }
    set({ phase: 'restarting', error: '' });
    try {
      await app.flushPersist(true);
    } catch {
      set({ phase: 'installed', error: t('修改尚未保存，已取消重启。请先重试保存') });
      return;
    }
    try {
      await restartAfterUpdate();
    } catch (err) {
      set({ phase: 'installed', error: typeof err === 'string' ? err : t('请退出流沙，再重新打开') });
    }
  },
  dismiss: () => set({ banner: null }),
}));

/** 主窗口专用：启动后静默查一次（至多每 20 小时一次），只在桌面端 */
export function useUpdateCheck(active: boolean) {
  const enabled = useSandglassStore((s) => s.settings.autoCheckUpdates);
  useEffect(() => {
    if (!active || !enabled || !desktopBridge.isDesktop() || !shouldAutoCheck()) return;
    const handle = window.setTimeout(() => {
      if (shouldAutoCheck()) void useUpdateStore.getState().check(false);
    }, 8000);
    return () => window.clearTimeout(handle);
  }, [active, enabled]);
}

export function useUpdateStatusText() {
  const { phase, last, progress, error } = useUpdateStore();
  if (error) return error;
  if (phase === 'checking') return t('正在检查…');
  if (phase === 'downloading') return progress ? t('正在下载更新 · {0}%', [progress]) : t('正在下载更新…');
  if (phase === 'downloaded') return t('已下载并验证签名。安装时流沙将退出');
  if (phase === 'installing' && isWindows) return t('正在保存并启动安装器…');
  if (phase === 'installing') return t('签名已验证，正在安装，请勿退出');
  if (phase === 'installed') return t('更新已安装，下次启动时生效');
  if (phase === 'restarting') return t('正在保存并重启…');
  if (!last && isWindows) return t('检查 Windows x64 正式版更新，下载和安装前会等你确认');
  if (!last) return supportsAppUpdate() ? t('点击后自动下载并安装正式版，重启时间由你决定') : t('检查 GitHub 上的正式版本');
  if (last.status === 'available' && isWindows) return t('有新版本 {0}，下载后可选择退出并安装', [last.info.version]);
  if (last.status === 'available') return last.info.canInstall
    ? t('有新版本 {0}，安装完成后可自行选择重启时间', [last.info.version])
    : t('有新版本 {0}，请下载并覆盖安装', [last.info.version]);
  if (last.status === 'latest') return t('已经是最新版本');
  return last.message;
}
