import { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Copy, Download } from 'lucide-react';
import { GradeBadge } from '../../components/Grade';
import { MoodIcon } from '../../components/Mood';
import { PageAction } from '../../components/PageHeaderSlots';
import { layerTitle, MOTIFS } from '../../domain/motifs';
import { reviewRange } from '../../domain/reviewRange';
import { useTodayStats } from '../../hooks/useTodayStats';
import { desktopBridge } from '../../platform/desktop';
import { useSandglassStore } from '../../store/useSandglassStore';
import { formatHoursShort, shiftIso, weekdayShort } from '../../utils/date';
import { computeWeeklyReport, weeklyReportMarkdown } from '../../utils/weeklyReport';
import { RangeLayerCard, StrataBar } from './RangeLayerCard';
import { ReviewExportMenu } from './ReviewExportMenu';

/** 复盘 · 周：一天一格（点一格进「日」），下面是排好版的周报，右边本周沙层 */
import { t } from '../../i18n';
export function ReviewWeek({ start, today }: { start: string; today: string }) {
  const live = useTodayStats();
  const projects = useSandglassStore((s) => s.projects);
  const tasks = useSandglassStore((s) => s.tasks);
  const focusSessions = useSandglassStore((s) => s.focusSessions);
  const notes = useSandglassStore((s) => s.notes);
  const dailyReviews = useSandglassStore((s) => s.dailyReviews);
  const dayGrades = useSandglassStore((s) => s.dayGrades);
  const settings = useSandglassStore((s) => s.settings);
  const updateSettings = useSandglassStore((s) => s.updateSettings);
  const openReview = useSandglassStore((s) => s.openReview);
  const toast = useSandglassStore((s) => s.showToast);
  const goal = Math.max(60, Math.round(settings.dailyGoalHours * 60));
  const end = shiftIso(start, 6);

  const range = useMemo(
    () => reviewRange({ projects, tasks, focusSessions, dailyReviews, dayGrades }, start, end, { start: shiftIso(start, -7), end: shiftIso(start, -1) }, live),
    [dailyReviews, dayGrades, end, focusSessions, live, projects, start, tasks],
  );
  const report = useMemo(
    () => computeWeeklyReport({ projects, tasks, focusSessions, notes, dailyReviews, dayGrades }, start, today),
    [dailyReviews, dayGrades, focusSessions, notes, projects, start, tasks, today],
  );
  const markdown = weeklyReportMarkdown(report, { mood: settings.weeklyReportMood });
  const fileName = `sandglass-weekly-${start}.md`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(markdown);
      toast(t('已复制第 {0} 周周报 Markdown', [report.weekNumber]));
    } catch {
      const saved = await desktopBridge.saveTextFile(fileName, markdown);
      if (saved) toast(t('已保存周报：{0}', [saved]));
    }
  }
  async function save() {
    const saved = await desktopBridge.saveTextFile(fileName, markdown);
    if (saved) toast(t('已保存周报：{0}', [saved]));
  }

  return (
    <>
      <PageAction><ReviewExportMenu items={[
        { icon: Copy, label: t('复制周报（Markdown）'), run: () => void copy() },
        { icon: Download, label: t('保存周报（.md）'), run: () => void save() },
      ]} /></PageAction>
      <div className="@container">
        <div className="grid items-start gap-4 @min-[640px]:grid-cols-[minmax(0,1fr)_minmax(270px,32%)]">
          <div className="grid min-w-0 gap-4">
            <section className="sg-l1 min-w-0 p-5" aria-label={t('这一周')}>
              <div className="mb-3 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <h2 className="sg-section-title">{t('这一周')}</h2>
                <span className="text-xs text-[var(--ink-muted)]">{t('每天的专注时长；细条按项目分色，满格是每日目标')} {formatHoursShort(goal)}</span>
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {range.days.map((d) => (
                  <button key={d.date} type="button" disabled={d.date > today} onClick={() => openReview('day', d.date)}
                    className="grid min-w-0 content-start gap-1.5 rounded-[var(--radius-md)] bg-[var(--bg-elevated)] px-2 py-2 text-left transition-[background-color,transform] duration-150 hover:bg-[var(--bg-hover)] active:scale-[0.98] disabled:opacity-45 disabled:hover:bg-[var(--bg-elevated)] disabled:active:scale-100"
                    style={d.date === today ? { boxShadow: 'inset 0 0 0 1px var(--accent)' } : undefined}>
                    <span className="truncate text-[11px] text-[var(--ink-muted)]">{weekdayShort(d.date)} <span className="num">{Number(d.date.slice(5, 7))}/{Number(d.date.slice(8))}</span></span>
                    <span className="font-mono-num text-[17px] font-semibold leading-tight text-[var(--ink-primary)]">{d.minutes ? formatHoursShort(d.minutes) : '—'}</span>
                    <StrataBar strata={d.strata} scale={Math.max(goal, d.minutes)} className="h-1 rounded-[var(--radius-bar)]" track="var(--badge-bg)" />
                    <span className="flex min-h-[20px] flex-wrap items-center gap-1">
                      {d.grade && <GradeBadge g={d.grade} size="sm" />}
                      {d.mood && <MoodIcon mood={d.mood} size={15} />}
                    </span>
                  </button>
                ))}
              </div>
              {range.projects.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--ink-muted)]">
                  {range.projects.map((s) => (
                    <span key={s.projectId ?? 'general'} className="inline-flex items-center gap-1">
                      <i className="h-[7px] w-[7px] shrink-0 rounded-[var(--radius-dot)]" style={{ background: s.color }} />{s.label}
                    </span>
                  ))}
                </div>
              )}
            </section>
            <section className="sg-l1 min-w-0 p-5" aria-label={t('周报')}>
              <div className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-2">
                <h2 className="sg-section-title">{t('周报')}</h2>
                <span className="num text-xs text-[var(--ink-muted)]">{t('第 {0} 周 · {1} – {2}', [report.weekNumber, start.slice(5), end.slice(5)])}</span>
                <label className="ml-auto flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
                  <input type="checkbox" className="h-3.5 w-3.5 accent-[var(--accent)]" checked={settings.weeklyReportMood} onChange={(e) => void updateSettings({ weeklyReportMood: e.target.checked })} />
                  {t('带上心情')}
                </label>
                <button type="button" onClick={() => void copy()} className="flex h-7 items-center gap-1.5 rounded-[var(--radius-btn)] border border-[var(--hairline-strong)] px-2.5 text-xs text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]">
                  <Copy size={12} aria-hidden="true" />{t('复制')}
                </button>
              </div>
              <div className="sg-prose min-w-0 text-[13px]">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown.split('\n').slice(2).join('\n')}</ReactMarkdown>
              </div>
            </section>
          </div>
          <RangeLayerCard title={layerTitle(MOTIFS[settings.motif], t('本周'))} code={`WK${report.weekNumber}`} range={range} unit="周" />
        </div>
      </div>
    </>
  );
}
