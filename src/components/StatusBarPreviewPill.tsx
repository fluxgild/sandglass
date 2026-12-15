import { isWindows, trayName } from '../platform/system';
import { useMemo } from 'react';
import { CircleHelp } from 'lucide-react';
import { MOTIFS } from '../domain/motifs';
import { buildElasticStatusBarText } from '../domain/telemetry';
import { useTimerClock } from '../hooks/useTimerClock';
import { useTodayStats } from '../hooks/useTodayStats';
import { useSandglassStore } from '../store/useSandglassStore';
import { MotifIcon } from './MotifIcon';

/** 窗口内的状态栏预览：文字与 Rust 端状态栏同构（含暂停标记） */
import { t } from '../i18n';
export function StatusBarPreviewPill({
  active,
  onClick,
  fallback,
}: {
  active: boolean;
  onClick: () => void;
  fallback: string;
}) {
  const tasks = useSandglassStore((s) => s.tasks);
  const projects = useSandglassStore((s) => s.projects);
  const settings = useSandglassStore((s) => s.settings);
  const { timer, elapsedSeconds } = useTimerClock();

  const todayStats = useTodayStats();
  // elapsedSeconds 让文字按秒刷新
  const text = useMemo(
    () => buildElasticStatusBarText(settings, timer, todayStats, projects, tasks),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settings, timer, todayStats, projects, tasks, elapsedSeconds],
  );

  // 顶栏缩写看不懂时悬停看说明（F0：看不懂的数字旁边放小问号）
  const help = [
    isWindows ? t('鼠标悬停在系统托盘图标上也能看到这些信息，点一下预览快捷面板') : t('和 macOS 菜单栏上显示的一样，点一下预览菜单栏面板'),
    t('{0} x/y：x 是今天完成的任务数，y 是 x 加上「今天要做」中未完成的任务数。临时待办单独计数', [MOTIFS[settings.motif].statusVerb]),
    t('项目名 + 天数：最近截止（或置顶）的项目还剩几天，「超」表示已超期'),
    t('显示哪些，在「设置 › {0}」里挑', [trayName]),
  ].join('\n');

  return (
    <button
      onClick={onClick}
      title={help}
      aria-description={help}
      className="px-btn font-mono-num hidden h-8 items-center gap-2 rounded-[var(--radius-md)] px-2.5 text-xs font-medium md:inline-flex"
      style={{
        background: active ? 'var(--accent)' : 'var(--bg-surface)',
        color: active ? 'var(--on-accent)' : 'var(--accent-ink)',
      }}
    >
      <MotifIcon motif={settings.motif} size={13} />
      <span className="max-w-[290px] truncate">{text || fallback}</span>
      <CircleHelp size={12} aria-hidden="true" style={{ opacity: 0.55 }} />
    </button>
  );
}
