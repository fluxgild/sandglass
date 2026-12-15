import { isWindows } from '../platform/system';
import { ArrowUpRight, Download, RefreshCw, RotateCw } from 'lucide-react';
import { useUpdateStore } from '../hooks/useUpdateCheck';
import { desktopBridge } from '../platform/desktop';
import { supportsAppUpdate } from '../platform/updateService';

/** 设置和右下角提示共用一个操作，避免并行下载或重复安装。 */
import { t } from '../i18n';
export function UpdateButton({ className, primary = false }: { className: string; primary?: boolean }) {
  const { phase, last, check, install, finish, restart } = useUpdateStore();
  const info = last?.status === 'available' ? last.info : null;
  const busy = phase === 'checking' || phase === 'downloading' || phase === 'installing' || phase === 'restarting';
  const manual = info && !info.canInstall;
  const Icon = busy ? RefreshCw : phase === 'installed' ? RotateCw : manual ? ArrowUpRight : info ? Download : RefreshCw;
  const label = {
    checking: t('检查中'),
    downloading: t('下载中'),
    downloaded: t('退出并安装'),
    installing: t('安装中'),
    installed: t('重启生效'),
    restarting: t('重启中'),
    failed: t('重试更新'),
    idle: isWindows ? (info ? t('下载更新') : t('检查更新')) : info ? (manual ? t('手动下载') : t('立即更新')) : (supportsAppUpdate() ? t('检查并更新') : t('检查更新')),
  }[phase];

  const run = () => {
    if (phase === 'downloaded') return finish();
    if (phase === 'installed') return restart();
    if (!info || phase === 'failed') return check(true);
    if (manual) return desktopBridge.openExternal(info.url);
    return install();
  };

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void run()}
      className={`${className} disabled:opacity-60`}
      style={primary ? { background: 'var(--accent)', color: 'var(--on-accent)' } : info ? { color: 'var(--accent-ink)' } : undefined}
    >
      <Icon size={13} className={busy ? 'motion-safe:animate-spin' : ''} />
      {label}
    </button>
  );
}
