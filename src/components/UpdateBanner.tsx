import { isWindows } from '../platform/system';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useUpdateStatusText, useUpdateStore } from '../hooks/useUpdateCheck';
import { desktopBridge } from '../platform/desktop';
import { APP_VERSION, skipVersion } from '../platform/updateService';
import { UpdateButton } from './UpdateButton';

/** 收起不影响下载，稍后可从设置继续。 */
import { t } from '../i18n';
export function UpdateBanner() {
  const { banner, dismiss, phase, progress, error } = useUpdateStore();
  const status = useUpdateStatusText();
  const ready = phase === 'installed' || phase === 'restarting';
  const manual = !isWindows && phase === 'failed';
  const idle = phase === 'idle';
  return (
    <AnimatePresence>
      {banner && (
        <motion.div
          role="status"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          className="fixed bottom-5 right-5 z-[60] w-[300px] rounded-[var(--radius-md)] p-4 text-xs"
          style={{ background: 'var(--bg-elevated)', border: '1px solid var(--hairline)', boxShadow: 'var(--shadow-pop)' }}
        >
          <button type="button" onClick={dismiss} aria-label={t('关闭更新提示')} className="absolute right-2 top-2 rounded p-1 hover:bg-[var(--bg-hover)]" style={{ color: 'var(--ink-muted)' }}>
            <X size={13} />
          </button>
          <div className="pr-5 text-[13px] font-semibold" style={{ color: 'var(--ink-primary)' }}>
            {t('流沙')} {banner.version} {ready ? t('已安装') : phase === 'downloaded' ? t('已下载') : idle ? t('可以更新了') : phase === 'failed' ? t('更新失败') : t('正在更新')}
          </div>
          {idle && <div className="font-mono-num mt-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>{t('当前')} {APP_VERSION}</div>}
          {(!idle || banner.summary) && (
            <p className="mt-2 line-clamp-3 whitespace-pre-line leading-relaxed" style={{ color: error ? 'var(--danger)' : 'var(--ink-secondary)' }}>
              {idle ? banner.summary : status}
            </p>
          )}
          {phase === 'downloading' && progress > 0 && (
            <div role="progressbar" aria-label={t('更新下载进度')} aria-valuenow={progress} className="mt-2 h-1 overflow-hidden rounded-full bg-[var(--bg-hover)]">
              <div className="h-full origin-left bg-[var(--accent)] motion-safe:transition-transform" style={{ transform: `scaleX(${progress / 100})` }} />
            </div>
          )}
          <div className="mt-3 flex items-center gap-2">
            <UpdateButton primary className="px-btn-primary inline-flex h-7 items-center gap-1 rounded-[var(--radius-btn)] px-3 font-semibold" />
            <button
              type="button"
              onClick={() => {
                if (manual) return void desktopBridge.openExternal(banner.url);
                if (idle) skipVersion(banner.version);
                dismiss();
              }}
              className="h-7 rounded-[var(--radius-btn)] px-2 hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--ink-muted)' }}
            >
              {idle ? t('跳过这个版本') : manual ? t('手动下载') : ready ? t('稍后') : t('收起')}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
