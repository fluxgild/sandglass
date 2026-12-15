import { Pin } from 'lucide-react';
import { MAX_PINNED } from '../domain/projectStatus';
import { useSandglassStore } from '../store/useSandglassStore';

/** 重点项目开关（首页卡片与项目头共用） */
import { t } from '../i18n';
export function PinButton({ projectId, pinned, withLabel = false }: { projectId: string; pinned: boolean; withLabel?: boolean }) {
  const togglePinProject = useSandglassStore((s) => s.togglePinProject);
  return (
    <button
      type="button"
      onClick={() => void togglePinProject(projectId)}
      aria-pressed={pinned}
      aria-label={pinned ? t('取消重点项目') : t('设为重点项目')}
      title={t('推进中或阻塞的重点项目会列在首页「需要注意」末尾，最多 {0} 个', [MAX_PINNED])}
      className="flex h-6 shrink-0 items-center gap-1 rounded-[var(--radius-sm)] px-1.5 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
      style={{ color: pinned ? 'var(--accent-ink)' : 'var(--ink-muted)', background: pinned && withLabel ? 'var(--accent-soft)' : undefined }}
    >
      {pinned ? <Pin size={12} fill="currentColor" /> : <Pin size={12} />}
      {withLabel && (pinned ? t('重点项目') : t('设为重点项目'))}
    </button>
  );
}

