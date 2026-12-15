import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, CircleHelp } from 'lucide-react';

import { t } from '../../i18n';
const arrow = 'px-btn relative flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)]';

/** 周 / 月视图的工具条：‹ 定位今天 › 和当前范围；拖动时 ‹ › 也是翻页的落点（data-flip） */
export function ScheduleToolbar({ unit, label, flipDir, onFlip, onToday, tabs }: {
  unit: 'week' | 'month';
  label: string;
  flipDir: -1 | 1 | null;
  onFlip: (dir: -1 | 1) => void;
  onToday: () => void;
  tabs: ReactNode;
}) {
  const hint = unit === 'week' ? t('拖动任务调整日期和时段，拖动下边缘改变时长') : t('拖动任务改期，保留原时段');
  const name = (dir: -1 | 1) => `${dir < 0 ? '上' : '下'}${unit === 'week' ? t('一周') : t('个月')}`;
  const button = (dir: -1 | 1) => {
    const hot = flipDir === dir;
    return (
      <button
        type="button"
        data-flip={dir}
        onClick={() => onFlip(dir)}
        aria-label={name(dir)}
        className={arrow}
        style={hot
          ? { background: 'var(--accent-soft)', color: 'var(--accent-ink)', boxShadow: '0 0 0 1.5px var(--accent)' }
          : { background: 'var(--bg-surface)' }}
      >
        {dir < 0 ? <ChevronLeft size={15} /> : <ChevronRight size={15} />}
        {hot && (
          <span
            className="pointer-events-none absolute left-1/2 top-[calc(100%+6px)] z-30 -translate-x-1/2 whitespace-nowrap rounded-[var(--radius-sm)] px-2 py-0.5 text-[11px] font-medium"
            style={{ background: 'var(--bg-chamber)', color: 'var(--ink-on-dark)' }}
          >
            {t('停半秒翻到')}{name(dir)}
          </span>
        )}
      </button>
    );
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        {button(-1)}
        <button
          type="button"
          onClick={onToday}
          className="px-btn h-8 rounded-[var(--radius-md)] px-3 text-xs font-semibold"
          style={{ background: 'var(--bg-surface)' }}
        >
          {t('定位今天')}
        </button>
        {button(1)}
        <span className="ml-2 text-[13.5px] font-semibold">{label}</span>
        <span className="group relative text-[var(--ink-muted)]" tabIndex={0} aria-label={hint}>
          <CircleHelp size={13} />
          <span className="sg-menu absolute left-0 top-full z-30 hidden w-56 p-3 text-xs group-hover:block group-focus:block">
            {hint}{t('。点日期查看当天的项目，点任务或节点打开详情。')}
          </span>
        </span>
      </div>
      {tabs}
    </div>
  );
}
