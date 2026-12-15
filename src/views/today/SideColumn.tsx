import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Moon } from 'lucide-react';
import { useSandglassStore } from '../../store/useSandglassStore';
import { formatTimeHHMM } from '../../utils/date';
import { endDayPending } from '../../domain/projectStatus';
import { useToday } from '../../hooks/useToday';
import { QuickWinMinutes } from '../../components/QuickWinMinutes';
import type { HomeModel } from './useHomeModel';
import { TodayTodo } from './TodayTodo';

/* 和菜单栏面板的快速记录同名 */
import { t as _t } from '../../i18n';
const CAPTURE = [
  { kind: 'todo', label: _t('记待办'), name: _t('记一条临时待办'), placeholder: _t('记一条临时待办，回车保存；之后可以归入项目') },
  { kind: 'win', label: _t('补记已完成'), name: _t('补记一条计划外产出'), placeholder: _t('补记一条计划外产出，回车入账') },
] as const;

/* ---------------- 右栏：今天要做、记一笔、今日完成和收工 ---------------- */
export function SideColumn({ m }: { m: HomeModel }) {
  const { motion: tm, copy, todayStats, focusProject } = m;
  const logQuickWin = useSandglassStore((s) => s.logQuickWin);
  const applyPersonalTodoAction = useSandglassStore((s) => s.applyPersonalTodoAction);
  const beginEndDay = useSandglassStore((s) => s.beginEndDay);
  const jumpTo = useSandglassStore((s) => s.jumpTo);
  const tasks = useSandglassStore((s) => s.tasks);
  const projects = useSandglassStore((s) => s.projects);
  const today = useToday();
  const pending = endDayPending(tasks, projects, today).length;
  const [kind, setKind] = useState<(typeof CAPTURE)[number]['kind']>('todo');
  const [text, setText] = useState('');
  const [minutes, setMinutes] = useState('');
  const [showDone, setShowDone] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const mode = CAPTURE.find((c) => c.kind === kind)!;

  return (
    <section className="min-w-0 xl:order-2">
      <TodayTodo m={m} />
      <motion.form
        data-unsaved={!!(text.trim() || (kind === 'win' && minutes.trim())) || undefined}
        variants={tm.item}
        onSubmit={(e) => {
          e.preventDefault();
          const title = text.trim();
          if (!title) return;
          if (kind === 'win') void logQuickWin(title, focusProject?.id ?? null, Number(minutes) || null);
          else void applyPersonalTodoAction({ kind: 'add', title });
          setText('');
          setMinutes('');
          // 补记完回到最常用的「记待办」
          setKind('todo');
        }}
        className="mt-3 flex items-center gap-2 border-b pb-2"
        style={{ borderColor: 'var(--hairline)' }}
      >
        <div className="flex shrink-0 rounded-[var(--radius-btn)] p-0.5" style={{ background: 'var(--badge-bg)' }}>
          {CAPTURE.map((c) => (
            <button
              key={c.kind}
              type="button"
              aria-pressed={kind === c.kind}
              onClick={() => {
                setKind(c.kind);
                input.current?.focus();
              }}
              className="rounded-[var(--radius-btn)] px-2 py-0.5 text-[11px] transition-colors"
              style={
                kind === c.kind
                  ? { background: 'var(--bg-surface)', color: 'var(--ink-primary)', fontWeight: 600, boxShadow: 'var(--shadow-card)' }
                  : { color: 'var(--ink-muted)' }
              }
            >
              {c.label}
            </button>
          ))}
        </div>
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={mode.name}
          placeholder={mode.placeholder}
          className="sg-field-hint min-w-0 flex-1 bg-transparent text-xs outline-none"
          style={{ color: 'var(--ink-primary)' }}
        />
        {kind === 'win' && <QuickWinMinutes value={minutes} onChange={setMinutes} />}
        {/* 有两个输入框时，表单里要有提交按钮，回车才会提交 */}
        <button type="submit" className="sr-only">{_t('记下')}</button>
      </motion.form>

      <motion.div variants={tm.item} className="mt-2.5">
        <button
          type="button"
          onClick={() => setShowDone((v) => !v)}
          className="flex items-center gap-1 text-[11.5px]"
          style={{ color: 'var(--ink-muted)' }}
          aria-expanded={showDone}
        >
          <ChevronDown size={12} className={`transition-transform ${showDone ? '' : '-rotate-90'}`} />
          {_t('今日已完成')} {todayStats.completedToday.length}
        </button>
        <AnimatePresence initial={false}>
          {showDone && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.18 }}
              className="overflow-hidden"
            >
              {todayStats.completedToday.length === 0 ? (
                <p className="py-2 pl-4 text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
                  {_t('完成的任务会汇总在这里')}
                </p>
              ) : (
                todayStats.completedToday.slice(0, 8).map((t) => (
                  <div key={t.id} className="flex items-baseline gap-2 py-1 pl-4 text-[11.5px]">
                    <span className="font-mono-num shrink-0" style={{ color: 'var(--ink-muted)' }}>
                      {t.completedAt ? formatTimeHHMM(t.completedAt) : '--:--'}
                    </span>
                    <span className="truncate" style={{ color: 'var(--ink-secondary)' }}>
                      {t.title}
                    </span>
                  </div>
                ))
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      <div className="mt-4 flex items-center gap-3 border-t pt-3 text-[11.5px]" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}>
        <button
          type="button"
          onClick={beginEndDay}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-btn)] bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-soft-hover)] active:translate-y-px"
        >
          <Moon size={13} aria-hidden="true" />
          {_t('收工')}
        </button>
        {pending > 0 && <motion.span variants={tm.item}>{_t('还有')} {pending} {_t('项待安排')}</motion.span>}
        <span className="flex-1" />
        <motion.button variants={tm.item} type="button" onClick={() => jumpTo('telemetry')} className="sg-link shrink-0">
          {_t('复盘 →')}
        </motion.button>
        <span className="flex shrink-0 items-baseline gap-1">
          <motion.span variants={tm.item}>{copy.statStreak}</motion.span>
          <motion.span layoutId="home-stat-streak" layout="position" transition={tm.layout} className="font-mono-num">
            {_t('{0} 天', [m.weekly.streakDays])}
          </motion.span>
        </span>
      </div>
    </section>
  );
}
