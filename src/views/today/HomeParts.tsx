import { motion } from 'framer-motion';
import { Check, Flag, RotateCcw, Pause, Play, Package, Square } from 'lucide-react';
import { ResourceMenu } from '../projects/ProjectHeader';
import { useSandglassStore } from '../../store/useSandglassStore';
import { formatTimerMMSS } from '../../utils/date';
import { HeroScene } from '../../components/hero/HeroScene';
import { finishedDisplaySeconds } from '../../platform/timerService';
import { PixelClock } from '../../components/PixelClock';
import { CLOCK_ROUND } from '../../theme/motion';
import { type HomeModel, usePrimaryActions } from './useHomeModel';

/* ================================================================
 * 主视觉、计时数字、主按钮：两种形态共享 layoutId
 * ================================================================ */
import { t } from '../../i18n';
export function HomeHero({ m, size }: { m: HomeModel; size: number | string }) {
  const { settings, appearance, hero, clock, sandBurstTick, motion: tm, copy } = m;
  return (
    <motion.div layoutId="home-hero" transition={tm.layout} className="shrink-0" style={{ width: size, height: size }}>
      <HeroScene
        motif={settings.motif}
        appearance={appearance}
        progress={hero.progressAt}
        running={clock.timer.running}
        paused={clock.active && !clock.timer.running}
        burstTick={sandBurstTick}
        satellites={hero.satellites}
        reducedMotion={settings.motion === 'system' ? undefined : settings.motion === 'reduce'}
        persistKey="home"
        className="h-full w-full"
        label={t('{0}主视觉：今日投入 {1}%', [copy.name, Math.round(hero.progress * 100)])}
      />
    </motion.div>
  );
}

export function HomeTimer({ m, dotSize }: { m: HomeModel; dotSize: number }) {
  return (
    <motion.div layoutId="home-timer" transition={m.motion.layout} className="shrink-0">
      {m.finishedProjectLabel && (
        <div className="sg-label mb-1 w-0 min-w-full truncate" title={m.finishedProjectLabel}>{t('本轮 ·')} {m.finishedProjectLabel}</div>
      )}
      <PixelClock
        value={formatTimerMMSS(m.feedback ? finishedDisplaySeconds(m.feedback, m.clock.timer) : m.clock.displaySeconds)}
        dotSize={dotSize}
        gap={dotSize * 0.32}
        running={m.clock.timer.running}
        round={CLOCK_ROUND[m.settings.motif]}
      />
    </motion.div>
  );
}

export function PrimaryButton({ m, large }: { m: HomeModel; large?: boolean }) {
  // 大按钮只出现在意境态
  const { primaryLabel, onPrimary } = usePrimaryActions(m, large);
  const running = m.clock.timer.running;
  return (
    <motion.button
      layoutId="home-primary"
      transition={m.motion.layout}
      type="button"
      tabIndex={0}
      onClick={onPrimary}
      title={large && !running ? t('开始后进入全屏专注（Esc 退出）') : undefined}
      className={`px-btn-primary flex shrink-0 items-center gap-1.5 rounded-[var(--radius-btn)] font-semibold ${
        large ? 'h-10 px-5 text-[13px]' : 'h-8 px-3.5 text-xs'
      }`}
      style={{ background: 'var(--accent)' }}
    >
      {running ? <Pause size={large ? 14 : 13} /> : <Play size={large ? 14 : 13} />}
      {primaryLabel}
    </motion.button>
  );
}

export function FocusSecondaryButton({ m, large = false }: { m: HomeModel; large?: boolean }) {
  const { secondaryLabel, onSecondary } = usePrimaryActions(m);
  if (!secondaryLabel) return null;
  const Icon = m.clock.active ? Square : Check;
  return (
    <button type="button" tabIndex={0} onClick={onSecondary}
      className={`flex shrink-0 items-center gap-1 rounded-[var(--radius-btn)] px-3 font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] ${large ? 'h-10 text-[13px]' : 'h-8 text-xs'}`}>
      <Icon size={13} />{secondaryLabel}
    </button>
  );
}

export function FocusContext({ m, calm = false }: { m: HomeModel; calm?: boolean }) {
  const { focusProject: project, deliveryLine: line } = m;
  const openProject = useSandglassStore((s) => s.openProject);
  const openProjectContext = useSandglassStore((s) => s.openProjectContext);
  const openDeliverable = useSandglassStore((s) => s.openDeliverable);
  if (!project || (!line && !project.resumeNote)) return null;

  const row = calm ? 'flex min-w-0 max-w-full items-center justify-center gap-1.5' : 'flex min-w-0 items-center gap-1.5';
  return (
    <motion.div
      variants={m.motion.item}
      className={calm ? 'mt-2 flex max-w-[620px] flex-col items-center gap-1 text-[12px]' : 'mt-3 flex flex-col gap-1.5 text-[12.5px]'}
      style={{ color: calm ? 'var(--ink-muted)' : 'var(--ink-secondary)' }}
    >
      {line?.kind === 'deliverable' && (
        <button type="button" className={row} onClick={() => openDeliverable(project.id, line.deliverable.id)}>
          <Package size={13} className="shrink-0" style={{ color: 'var(--accent)' }} />
          <span className="min-w-0 truncate">{t('交付「')}{line.deliverable.title}」</span>
          {line.when && (
            <span className={line.tone === 'muted' ? 'shrink-0' : 'shrink-0 font-semibold'}
              style={{ color: line.tone === 'muted' ? 'var(--ink-muted)' : `var(--${line.tone})` }}>
              {line.when}
            </span>
          )}
          {line.acceptance && <span className="shrink-0" style={{ color: 'var(--ink-muted)' }}>{t('· 阶段验收')} {line.acceptance.delivered}/{line.acceptance.total}</span>}
        </button>
      )}
      {line?.kind === 'phase' && (
        <div className={row}><Flag size={13} className="shrink-0" style={{ color: 'var(--ink-muted)' }} /><span className="truncate">{line.text}</span></div>
      )}
      {project.resumeNote && (
        <div className={row}>
          <RotateCcw size={13} className="shrink-0" style={{ color: 'var(--ink-muted)' }} />
          <span className="shrink-0" style={{ color: 'var(--ink-muted)' }}>{t('上次停在：')}</span>
          <button type="button" className="min-w-0 truncate text-left hover:text-[var(--accent-ink)]" title={project.resumeNote} onClick={() => openProject(project.id)}>
            {project.resumeNote}
          </button>
          {project.localPaths.length + project.links.length > 0 && (
            <div className="ml-1.5 shrink-0"><ResourceMenu project={project} onBind={() => openProjectContext(project.id)} /></div>
          )}
        </div>
      )}
    </motion.div>
  );
}
