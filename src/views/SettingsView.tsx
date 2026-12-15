import { fileManager, isWindows, keys, trayName } from '../platform/system';
import { CopyBackupRow } from '../components/CopyBackupRow';
import { FontSettings } from '../components/FontSettings';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Bell, Check, Download, FolderOpen, RotateCcw, Trash2, Upload } from 'lucide-react';
import { MOTIF_LIST, type MotifCopy } from '../domain/motifs';
import { buildElasticStatusBarText } from '../domain/telemetry';
import { useTodayStats } from '../hooks/useTodayStats';
import { isDeliverableLookaheadDays, MAX_DELIVERABLE_LOOKAHEAD_DAYS, SOUND_LABEL, SOUND_OPTIONS, type AppSettings, type MotionMode, type SoundMode, type ThemeMode } from '../domain/types';
import { soundEngine } from '../utils/soundEngine';
import { desktopBridge } from '../platform/desktop';
import { buildReminderPlan } from '../domain/reminders';
import { loadFiredReminders } from '../platform/reminderService';
import { Select } from '../components/Select';
import { TimeField } from '../components/TimeField';
import { NavSettings } from '../components/NavSettings';
import { SettingsToc } from '../components/SettingsToc';
import { useSandglassStore } from '../store/useSandglassStore';
import { snapshotForBackup } from '../store/persistence';
import { buildIcsExport } from '../utils/artifactExport';
import { todayIso } from '../utils/date';
import { MotifIcon } from '../components/MotifIcon';
import { AutoBackupList } from '../components/AutoBackupList';
import { backupPayload, formatSize } from '../platform/backupService';
import { ProjectCatalogSettings } from '../components/ProjectCatalogSettings';
import { AboutLinks } from '../components/AboutUpdateRows';
import { UpdateButton } from '../components/UpdateButton';
import { AgentHistory } from '../components/ProjectTimeline';
import { AgentApiDetails } from '../components/AgentApiSettings';
import { useUpdateStatusText } from '../hooks/useUpdateCheck';
import { APP_VERSION } from '../platform/updateService';
import { HeroScene } from '../components/hero/HeroScene';
import { Segmented } from '../components/Segmented';
import { useAppearance } from '../hooks/useAppearance';
import { isImeKey } from '../utils/ime';

/* ---------------- 小部件：分组、行、分段选择 ---------------- */
/** 页面外壳：宽时左侧一列页内目录，窄时目录收成顶部一行（按容器宽度判断） */
import { t } from '../i18n';
import { LOCALES, LOCALE_LABEL, type Locale } from '../i18n/types';
function SettingsShell({ children }: { children: ReactNode }) {
  const contentRef = useRef<HTMLDivElement>(null);
  return (
    <div className="@container pb-10">
      <div className="mx-auto max-w-[760px] @min-[940px]:flex @min-[940px]:max-w-[940px] @min-[940px]:gap-10">
        <div className="shrink-0 @min-[940px]:w-[140px]">
          <SettingsToc contentRef={contentRef} />
        </div>
        <div ref={contentRef} className="min-w-0 flex-1">
          {children}
        </div>
      </div>
    </div>
  );
}

/** toc：页内目录里的名字（默认同标题） */
function Section({ title, toc, hint, children }: { title: string; toc?: string; hint?: string; children: ReactNode }) {
  return (
    <section data-toc={toc ?? title} className="py-6" style={{ borderTop: '1px solid var(--hairline)' }}>
      <div className="mb-3">
        <h2 className="sg-section-title">{title}</h2>
        {hint && (
          <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
            {hint}
          </p>
        )}
      </div>
      <div className="flex flex-col">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="sg-row flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
      <div className="min-w-0">
        <div className="text-[13px]" style={{ color: 'var(--ink-primary)' }}>
          {label}
        </div>
        {hint && (
          <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
            {hint}
          </div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** 音量滑块 + 试听：试听不依赖计时，8 秒后自动停 */
function SoundVolume() {
  const volume = useSandglassStore((s) => s.settings.soundVolume);
  const mode = useSandglassStore((s) => s.settings.soundMode);
  const preferred = useSandglassStore((s) => s.settings.preferredSound);
  const updateSettings = useSandglassStore((s) => s.updateSettings);
  const previewing = useSyncExternalStore(
    (fn) => soundEngine.subscribe(fn),
    () => soundEngine.previewing,
  );
  const target = mode === 'off' ? preferred : mode;
  useEffect(() => () => soundEngine.endPreview(), []);
  // 试听时切换音色：直接换成新的继续听
  useEffect(() => {
    if (soundEngine.previewing) soundEngine.preview(target);
  }, [target]);
  return (
    <div className="flex items-center gap-2.5">
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={Math.round(volume * 100)}
        onChange={(e) => {
          const v = Number(e.target.value) / 100;
          soundEngine.setVolume(v);
          void updateSettings({ soundVolume: v });
        }}
        aria-label={t('白噪音音量')}
        className="w-32 accent-[var(--accent)]"
      />
      <span className="font-mono-num w-9 text-right text-xs" style={{ color: 'var(--ink-muted)' }}>
        {Math.round(volume * 100)}%
      </span>
      <button
        type="button"
        onClick={() => {
          soundEngine.unlock();
          if (previewing) soundEngine.endPreview();
          else soundEngine.preview(target);
        }}
        aria-pressed={!!previewing}
        className="rounded-[var(--radius-sm)] px-2.5 py-1 text-xs font-medium"
        style={{
          background: previewing ? 'var(--accent-soft)' : 'var(--badge-bg)',
          color: previewing ? 'var(--accent-ink)' : 'var(--ink-secondary)',
        }}
      >
        {previewing ? t('停止试听') : t('试听{0}', [SOUND_LABEL[target]])}
      </button>
    </div>
  );
}

function Stepper({ value, unit, onChange, min, max, step = 1 }: { value: number; unit: string; onChange: (v: number) => void; min: number; max: number; step?: number }) {
  const btn = 'flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)] disabled:opacity-35';
  return (
    <div className="flex items-center gap-1 rounded-[var(--radius-md)] p-0.5" style={{ border: '1px solid var(--hairline)' }}>
      <button type="button" className={btn} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))} aria-label={t('减少')}>
        −
      </button>
      <span className="font-mono-num min-w-[72px] text-center text-xs">
        {value} {unit}
      </span>
      <button type="button" className={btn} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))} aria-label={t('增加')}>
        +
      </button>
    </div>
  );
}

function DeliverableLookaheadField() {
  const days = useSandglassStore((s) => s.settings.deliverableLookaheadDays);
  const updateSettings = useSandglassStore((s) => s.updateSettings);
  const [draft, setDraft] = useState(String(days));
  useEffect(() => setDraft(String(days)), [days]);
  return (
    <label className="flex items-center gap-1.5 text-xs">
      <span className="sr-only">{t('交付提前提醒')}</span>
      <input
        type="number"
        min={0}
        max={MAX_DELIVERABLE_LOOKAHEAD_DAYS}
        step={1}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => {
          const value = e.currentTarget.valueAsNumber;
          if (!isDeliverableLookaheadDays(value)) setDraft(String(days));
          else if (value !== days) void updateSettings({ deliverableLookaheadDays: value });
        }}
        onKeyDown={(e) => {
          if (isImeKey(e.nativeEvent)) return;
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        className="font-mono-num h-8 w-16 rounded-[var(--radius-md)] bg-[var(--bg-window)] px-2 text-center"
      />
      <span aria-hidden="true">{t('天')}</span>
    </label>
  );
}

function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="relative h-[22px] w-[38px] rounded-full transition-colors"
      style={{ background: checked ? 'var(--accent)' : 'var(--hairline-strong)' }}
    >
      <motion.span
        layout
        transition={{ duration: 0.16 }}
        className="absolute top-[3px] h-4 w-4 rounded-full"
        style={{ left: checked ? 19 : 3, background: 'var(--bg-surface)', boxShadow: '0 1px 2px rgba(0,0,0,0.2)' }}
      />
    </button>
  );
}

/* ---------------- 主题卡：卡片自身带 data-motif，就地渲染该主题的真实色板与主视觉 ---------------- */
function ThemeCard({ m, active, appearance, onPick }: { m: MotifCopy; active: boolean; appearance: 'light' | 'dark'; onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={active}
      data-motif={m.key}
      data-theme={appearance}
      className="bg-dot-grid group relative flex flex-col overflow-hidden rounded-[var(--radius-lg)] p-3 text-left transition-transform active:translate-y-[1px]"
      style={{
        color: 'var(--ink-primary)',
        border: active ? '1.5px solid var(--accent)' : '1px solid var(--hairline-strong)',
        backgroundAttachment: 'scroll',
      }}
    >
      <div className="flex items-start justify-between">
        <HeroScene
          motif={m.key}
          appearance={appearance}
          progress={0.55}
          running={false}
          reducedMotion
          className="h-[68px] w-[68px]"
        />
        {active && (
          <span className="flex h-5 w-5 items-center justify-center rounded-full" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
            <Check size={12} strokeWidth={3} />
          </span>
        )}
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        <MotifIcon motif={m.key} size={14} className="text-[var(--accent)]" />
        <span className="sg-display text-[15px]">{m.name}</span>
        <span className="sg-label">{m.english}</span>
      </div>
      <div className="mt-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
        {m.subtitle}
      </div>
      <div className="mt-2.5 flex items-center gap-1">
        {['var(--bg-surface)', 'var(--accent)', 'var(--proj-2)', 'var(--proj-3)', 'var(--ink-primary)'].map((c) => (
          <span key={c} className="h-3 w-3 rounded-[var(--radius-dot)]" style={{ background: c, border: '1px solid var(--hairline)' }} />
        ))}
        <span className="ml-auto rounded-[var(--radius-btn)] px-2 py-0.5 text-[10.5px] font-semibold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
          {t('开始专注')}
        </span>
      </div>
    </button>
  );
}

function AppUpdateRow({ className }: { className: string }) {
  const status = useUpdateStatusText();
  return (
    <Row label={t('流沙 · Sandglass {0}', [APP_VERSION])} hint={status}>
      <UpdateButton className={className} />
    </Row>
  );
}

export function SettingsView() {
  const {
    projects,
    tasks,
    focusSessions,
    dailyReviews,
    dayGrades,
    notes,
    dueItems,
    activity,
    settings,
    agentAccessBusy,
    configureAgentAccess,
    timer,
    updateSettings,
    updateStatusBar,
    setSoundMode,
    setPomodoroMinutes,
    importSnapshot,
    resetDemoData,
    clearAllData,
    showToast,
  } = useSandglassStore();
  const appearance = useAppearance();

  const fileRef = useRef<HTMLInputElement>(null);

  const todayStats = useTodayStats();

  const statusPreview = useMemo(
    () => buildElasticStatusBarText(settings, timer, todayStats, projects, tasks),
    [projects, settings, tasks, timer, todayStats],
  );

  const snapshot = useMemo(
    () => ({ projects, tasks, focusSessions, dailyReviews, dayGrades, notes, dueItems, activity, settings }),
    [projects, tasks, focusSessions, dailyReviews, dayGrades, notes, dueItems, activity, settings],
  );
  // 和每次保存写进数据库的是同一份
  const dataSize = useMemo(() => formatSize(new TextEncoder().encode(JSON.stringify(snapshot)).length), [snapshot]);

  const handleExportJson = async () => {
    let payload: string;
    try { payload = backupPayload(await snapshotForBackup(useSandglassStore.getState)); }
    catch (error) { showToast(t('未能保存最新改动，已取消导出。') + String(error)); return; }
    const saved = await desktopBridge.saveTextFile(`sandglass-backup-${todayIso()}.json`, payload);
    if (saved) showToast(t('已导出完整备份：{0}', [saved]));
  };

  const handleExportIcs = async () => {
    const ics = buildIcsExport(tasks);
    const saved = await desktopBridge.saveTextFile(`sandglass-schedule-${todayIso()}.ics`, ics);
    if (saved) showToast(t('已导出日历文件：{0}', [saved]));
  };

  const handleImport = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      const res = await importSnapshot(parsed);
      showToast(res.ok ? t('备份已恢复') : t('导入失败：{0}', [res.error]));
    } catch {
      showToast(t('导入失败：JSON 文件格式无效'));
    }
  };

  const sb = settings.statusBar;
  const enabledCount = [sb.showFocusTimer, sb.showTodayProgress, sb.showNextEvent, sb.showPinnedDdl, sb.showTodayHours].filter(Boolean).length;
  const cap = sb.density === 'icon' ? 0 : sb.density === 'compact' ? 2 : 3;
  const nextReminder = useMemo(() => {
    const plan = buildReminderPlan({ projects, dailyReviews, dueItems, settings }, Date.now(), loadFiredReminders());
    const first = plan[0];
    if (!first) return null;
    const when = new Date(Math.max(first.fireAt, Date.now()));
    const day = todayIso(when) === todayIso() ? t('今天') : t('明天');
    const hhmm = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
    const kind = first.id.startsWith('review:') ? t('复盘提醒') : first.id.startsWith('due:') ? t('到期提醒：{0}', [first.title]) : t('交付提醒：{0}', [first.title.replace(/^流沙 · /, '')]);
    return t('下一条：{0} {1} · {2}', [day, hhmm, kind]);
  }, [dailyReviews, dueItems, projects, settings]);

  const handleTestNotification = async () => {
    if (!desktopBridge.isDesktop()) {
      showToast(t('浏览器预览不支持系统通知，请在桌面端试'));
      return;
    }
    await desktopBridge.sendNotification(t('流沙 · 通知已打开'), t('交付到期和复盘提醒会这样出现在右上角。'));
    showToast(t('已发送测试通知；没看到的话，检查「系统设置 › 通知」里流沙是否被允许'));
  };

  const quietBtn =
    'flex h-8 items-center gap-1.5 rounded-[var(--radius-btn)] px-3 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]';

  return (
    <SettingsShell>
      {/* ==================== 主题：本页唯一 L1 ==================== */}
      <section data-toc={t('视觉主题')} className="pb-6 pt-1">
        <h2 className="sg-section-title">{t('视觉主题')}</h2>
        <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
          {t('每套主题都有自己的色板、材质、主视觉、动效与用词；卡片里就是它在当前明暗下的样子。')}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
          {MOTIF_LIST.map((m) => (
            <ThemeCard
              key={m.key}
              m={m}
              active={settings.motif === m.key}
              appearance={appearance}
              onPick={() => void updateSettings({ motif: m.key })}
            />
          ))}
        </div>
        <div className="mt-2">
          <Row label={t('外观')} hint={settings.motif === 'meridian' ? t('星轨在深色下效果最好') : undefined}>
            <Segmented<ThemeMode>
              value={settings.themeMode}
              onChange={(v) => void updateSettings({ themeMode: v })}
              options={[
                { key: 'light', label: t('浅色') },
                { key: 'dark', label: t('深色') },
                { key: 'system', label: t('跟随系统') },
              ]}
            />
          </Row>
          <Row label={t('界面语言')} hint={t('想换一种语言看界面，随时可以在这里切回来')}>
            <Segmented<Locale>
              value={settings.locale}
              onChange={(v) => void updateSettings({ locale: v })}
              options={LOCALES.map((key) => ({ key, label: LOCALE_LABEL[key] }))}
            />
          </Row>
          <FontSettings Row={Row} buttonClass={quietBtn} />
          <Row label={t('界面动效')} hint={t('减弱后主视觉静止，页面切换只做淡入')}>
            <Segmented<MotionMode>
              value={settings.motion}
              onChange={(v) => void updateSettings({ motion: v })}
              options={[
                { key: 'full', label: t('完整') },
                { key: 'system', label: t('跟随系统') },
                { key: 'reduce', label: t('减弱') },
              ]}
            />
          </Row>
        </div>
      </section>

      {/* ==================== 专注 ==================== */}
      <Section title={t('专注')}>
        <Row label={t('番茄时长')} hint={timer.running || timer.accumulatedMs > 0 ? t('进行中的一轮不受影响，下一轮生效') : undefined}>
          <Stepper value={settings.pomodoroMinutes} unit={t('分钟')} min={5} max={120} step={5} onChange={(v) => void setPomodoroMinutes(v)} />
        </Row>
        <Row label={t('每日专注目标')} hint={t('主视觉会按每日目标显示专注进度')}>
          <Stepper
            value={settings.dailyGoalHours}
            unit={t('小时')}
            min={1}
            max={14}
            onChange={(v) => void updateSettings({ dailyGoalHours: v })}
          />
        </Row>
        <Row label={t('小条时长单位')} hint={t('自动：不到 1 小时写分钟，满 1 小时写几小时几分')}>
          <Segmented<AppSettings['orbUnit']>
            value={settings.orbUnit}
            onChange={(v) => void updateSettings({ orbUnit: v })}
            options={[{ key: 'auto', label: t('自动') }, { key: 'minutes', label: t('分钟') }, { key: 'hours', label: t('小时') }]}
          />
        </Row>
        <Row label={t('白噪音')} hint={t('真实录音，只在计时进行中播放；点「试听」可以先听 8 秒')}>
          <Segmented<SoundMode> value={settings.soundMode} onChange={(v) => void setSoundMode(v)} options={SOUND_OPTIONS} />
        </Row>
        <Row label={t('音量')} hint={t('溪流、雨声、海浪的录音已调到同样响度')}>
          <SoundVolume />
        </Row>
      </Section>

      {/* ==================== 侧栏 ==================== */}
      <Section title={t('侧栏')} hint={t('拖动调整顺序，点眼睛显示或隐藏；隐藏的页面仍可以用 {0} 打开', [keys.search])}>
        <NavSettings />
      </Section>

      {/* ==================== 项目分类与模板 ==================== */}
      <Section title={t('项目分类与模板')} hint={t('新建项目时可选的分类标签与阶段模板。')}>
        <ProjectCatalogSettings />
      </Section>

      {/* ==================== 提醒 ==================== */}
      <Section title={t('提醒')} hint={t('使用系统通知，关闭窗口后仍可在后台提醒')}>
        <Row label={t('交付提前提醒')} hint={t('交付物到期前几天进首页「需要注意」。填 0 时只算今天到期和已过期的。')}>
          <DeliverableLookaheadField />
        </Row>
        <Row label={t('系统通知')} hint={t('总开关：也管专注一轮结束时的通知')}>
          <Toggle
            checked={settings.notificationsEnabled}
            label={t('系统通知')}
            onChange={(v) => void updateSettings({ notificationsEnabled: v })}
          />
        </Row>
        <div className={settings.notificationsEnabled ? '' : 'pointer-events-none opacity-50'}>
          <Row label={t('交付到期提醒')} hint={t('每天这个时间汇总今天、明天到期和已逾期的交付物；没有就不打扰')}>
            <div className="flex items-center gap-3">
              <TimeField
                label={t('交付到期提醒时间')}
                value={settings.deliverableReminderTime}
                disabled={!settings.deliverableReminderEnabled}
                onChange={(v) => void updateSettings({ deliverableReminderTime: v })}
              />
              <Toggle
                checked={settings.deliverableReminderEnabled}
                label={t('交付到期提醒')}
                onChange={(v) => void updateSettings({ deliverableReminderEnabled: v })}
              />
            </div>
          </Row>
          <Row label={t('每日复盘提醒')} hint={t('当天复盘还没写才会提醒')}>
            <div className="flex items-center gap-3">
              <TimeField
                label={t('每日复盘提醒时间')}
                value={settings.reviewReminderTime}
                disabled={!settings.reviewReminderEnabled}
                onChange={(v) => void updateSettings({ reviewReminderTime: v })}
              />
              <Toggle
                checked={settings.reviewReminderEnabled}
                label={t('每日复盘提醒')}
                onChange={(v) => void updateSettings({ reviewReminderEnabled: v })}
              />
            </div>
          </Row>
          <Row label={t('接下来')} hint={nextReminder ?? t('近两天没有需要提醒的事')}>
            <button type="button" onClick={() => void handleTestNotification()} className={quietBtn}>
              <Bell size={13} />
              {t('发一条测试通知')}
            </button>
          </Row>
        </div>
      </Section>

      {/* ==================== 状态栏 ==================== */}
      <Section title={trayName} toc={isWindows ? trayName : t('状态栏')} hint={isWindows ? t('选择悬停提示的内容，左键点击托盘图标打开快捷面板') : t('选择菜单栏上显示什么；左键点击状态栏图标打开快捷面板。')}>
        <div className="mb-2 flex items-center gap-2 rounded-[var(--radius-md)] px-3 py-2 text-xs" style={{ background: 'var(--bg-surface)', border: '1px solid var(--hairline)' }}>
          <span className="sg-label">{t('预览')}</span>
          <span className="font-mono-num inline-flex items-center gap-1.5" style={{ color: 'var(--ink-primary)' }}>
            <MotifIcon motif={settings.motif} size={13} />
            {statusPreview || t('（仅图标）')}
          </span>
        </div>
        <Row label={t('显示密度')} hint={cap === 0 ? t('仅图标，不显示文字') : t('最多显示 {0} 项{1}', [cap, enabledCount > cap ? `（已选 ${enabledCount} 项，多出的按顺序省略）` : ''])}>
          <Segmented
            value={sb.density}
            onChange={(v) => void updateStatusBar({ density: v })}
            options={[
              { key: 'standard', label: t('标准') },
              { key: 'compact', label: t('紧凑') },
              { key: 'icon', label: t('仅图标') },
            ]}
          />
        </Row>
        {(
          [
            { key: 'showFocusTimer', label: t('专注计时与当前任务') },
            { key: 'showTodayProgress', label: t('今日完成进度') },
            { key: 'showNextEvent', label: t('下一项日程') },
            { key: 'showPinnedDdl', label: t('置顶项目截止倒计时') },
            { key: 'showTodayHours', label: t('今日累计专注') },
          ] as const
        ).map((item) => (
          <Row key={item.key} label={item.label}>
            <Toggle checked={sb[item.key]} label={item.label} onChange={(v) => void updateStatusBar({ [item.key]: v })} />
          </Row>
        ))}
        {sb.showPinnedDdl && (
          <Row label={t('置顶哪个项目的截止日')}>
            <Select
              ariaLabel={t('置顶哪个项目的截止日')}
              variant="field"
              value={sb.pinnedDdlProjectId ?? ''}
              onChange={(id) => void updateStatusBar({ pinnedDdlProjectId: id || null })}
              className="w-[260px]"
              align="end"
              options={[
                { value: '', label: t('自动：最近截止的项目') },
                ...projects
                  .filter((p) => p.deadline && p.status !== 'done')
                  .map((p) => ({ value: p.id, label: p.title, dot: p.color, hint: p.deadline?.slice(5) })),
              ]}
            />
          </Row>
        )}
      </Section>

      {/* ==================== 桌面与数据 ==================== */}
      <Section title={t('桌面与数据')} hint={t('所有数据只保存在本机。')}>
        <Row label={isWindows ? t('关闭窗口后驻留系统托盘') : t('关闭窗口后驻留状态栏')} hint={t('计时会在后台继续')}>
          <Toggle
            checked={settings.closeToTray}
            label={isWindows ? t('关闭窗口后驻留系统托盘') : t('关闭窗口后驻留状态栏')}
            onChange={(v) => void desktopBridge.setCloseToTray(v).then((res) => updateSettings({ closeToTray: res }))}
          />
        </Row>
        <Row label={t('开机自动启动')}>
          <Toggle
            checked={settings.autoLaunch}
            label={t('开机自动启动')}
            onChange={(v) => void desktopBridge.setAutoLaunch(v).then((res) => updateSettings({ autoLaunch: res }))}
          />
        </Row>
        <Row label={t('备份与迁移')} hint={t('JSON 含项目、任务、专注记录、笔记、设置和交付清单，文件副本需单独备份')}>
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" onClick={() => void handleExportJson()} className={quietBtn}>
              <Download size={13} />
              {t('导出备份')}
            </button>
            <button type="button" onClick={() => fileRef.current?.click()} className={quietBtn}>
              <Upload size={13} />
              {t('从备份恢复')}
            </button>
          </div>
        </Row>
        {desktopBridge.isDesktop() && (
          <Row label={t('本地备份')} hint={t('手动备份单独保留。每日自动保留 7 份，覆盖数据前的备份保留 5 份')}>
            <AutoBackupList buttonClassName={quietBtn} />
          </Row>
        )}
        {desktopBridge.isDesktop() && <CopyBackupRow Row={Row} buttonClass={quietBtn} />}
        <Row label={t('导出日历')} hint={t('有排期或截止日的任务导出为 .ics')}>
          <button type="button" onClick={() => void handleExportIcs()} className={quietBtn}>
            <Download size={13} />
            {t('导出 .ics')}
          </button>
        </Row>
        <Row label={t('数据大小')}>
          <span className="font-mono-num text-[13px]" style={{ color: 'var(--ink-secondary)' }}>
            {dataSize}
          </span>
        </Row>
        {desktopBridge.isDesktop() && (
          <Row label={t('数据目录')}>
            <button type="button" onClick={() => void desktopBridge.openDataDirectory()} className={quietBtn}>
              <FolderOpen size={13} />
              {t('在{0}中打开', [fileManager])}
            </button>
          </Row>
        )}
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleImport(f);
            e.target.value = '';
          }}
        />
      </Section>

      {/* ==================== 本地 Agent ==================== */}
      <Section title={t('本地 Agent（MCP）')} toc={t('本地 Agent')} hint={t('让 Claude Code、Codex、OpenCode 等本机 AI 助手读写你的项目、阶段、任务和笔记：排计划、拆任务、写汇报都可以直接跟它说。只在本机，不联网。')}>
        <Row label={t('打开本地 Agent 接口')} hint={t('默认关闭；关着时 Agent 读不到也写不了任何数据')}>
          <Toggle checked={settings.agentApiEnabled} label={t('打开本地 Agent 接口')} disabled={agentAccessBusy} onChange={(v) => void configureAgentAccess(v)} />
        </Row>
        <AgentHistory />
        <AgentApiDetails />
      </Section>

      {/* ==================== 关于与更新 ==================== */}
      <Section title={t('关于与更新')}>
        <AppUpdateRow className={quietBtn} />
        <Row label={t('启动时自动检查更新')} hint={t('每天最多查一次；有新版只在右下角提示，不打扰')}>
          <Toggle checked={settings.autoCheckUpdates} label={t('启动时自动检查更新')} onChange={(v) => void updateSettings({ autoCheckUpdates: v })} />
        </Row>
        <Row label={t('帮助')}>
          <AboutLinks className={quietBtn} />
        </Row>
      </Section>

      {/* ==================== 危险区 ==================== */}
      <section className="mt-2 rounded-[var(--radius-lg)] px-4 py-1" style={{ border: '1px solid color-mix(in srgb, var(--danger) 35%, transparent)' }}>
        <Row label={t('恢复演示数据')} hint={t('用示例项目覆盖当前数据，建议先导出备份')}>
          <button type="button" onClick={() => void resetDemoData()} className={quietBtn} style={{ color: 'var(--ink-secondary)' }}>
            <RotateCcw size={13} />
            {t('恢复演示')}
          </button>
        </Row>
        <Row label={t('清空全部数据')} hint={t('删除所有项目、任务与记录，无法撤销')}>
          <button
            type="button"
            onClick={() => void clearAllData()}
            className="flex h-8 items-center gap-1.5 rounded-[var(--radius-btn)] px-3 text-xs font-semibold transition-colors hover:bg-[var(--danger-soft)]"
            style={{ color: 'var(--danger)' }}
          >
            <Trash2 size={13} />
            {t('清空数据')}
          </button>
        </Row>
      </section>
    </SettingsShell>
  );
}
