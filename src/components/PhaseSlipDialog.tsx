import { useState } from 'react';
import { CalendarClock, CheckCheck, X } from 'lucide-react';
import { Dialog } from './Dialog';
import { phaseCode, phaseName, phaseOverdueDays } from '../domain/phase';
import { planPhaseSlip } from '../domain/reschedule';
import type { Milestone, Project } from '../domain/types';
import { DateField } from './DateField';
import { Select } from './Select';
import { useSandglassStore } from '../store/useSandglassStore';
import { shiftIso, todayIso } from '../utils/date';

/** 阶段超期了：要么延期（后面的阶段一起顺延），要么收尾（剩下的任务移到别的阶段） */
import { t as _t } from '../i18n';
export function PhaseSlipDialog() {
  const slip = useSandglassStore((s) => s.phaseSlip);
  const close = useSandglassStore((s) => s.closePhaseSlip);
  const project = useSandglassStore((s) => (slip ? s.projects.find((p) => p.id === slip.projectId) ?? null : null));
  const ms = project?.milestones.find((m) => m.id === slip?.milestoneId) ?? null;
  return (
    <Dialog open={!!project && !!ms} onClose={close} size="md" ariaLabel={_t('处理超期阶段')}>
      {project && ms && <SlipBody key={ms.id} project={project} ms={ms} onDone={close} />}
    </Dialog>
  );
}

function SlipBody({ project, ms, onDone }: { project: Project; ms: Milestone; onDone: () => void }) {
  const tasks = useSandglassStore((s) => s.tasks);
  const reschedulePhase = useSandglassStore((s) => s.reschedulePhase);
  const finishPhase = useSandglassStore((s) => s.finishPhase);
  const today = todayIso();
  const idx = project.milestones.indexOf(ms);
  const overdue = phaseOverdueDays(ms, today);
  const openTasks = tasks.filter((t) => t.projectId === project.id && t.milestoneId === ms.id && !t.done);
  const otherOpen = project.milestones.filter((m) => m.id !== ms.id && !m.done);
  const nextOpen = project.milestones.slice(idx + 1).find((m) => !m.done) ?? null;

  const [newEnd, setNewEnd] = useState(() => shiftIso(today > ms.date ? today : ms.date, 7));
  const [cascade, setCascade] = useState(true);
  const [extendDeadline, setExtendDeadline] = useState(true);
  const [moveTo, setMoveTo] = useState<string>(nextOpen?.id ?? '');

  const minEnd = ms.date < today ? today : shiftIso(ms.date, 1);
  const plan = newEnd >= minEnd ? planPhaseSlip(project, ms.id, newEnd, cascade) : null;
  const beyondDeadline = !!plan?.lastEnd && !!project.deadline && plan.lastEnd > project.deadline;
  const label = (m: Milestone) => `${phaseCode(project.milestones.indexOf(m))} ${phaseName(m.title)}`;

  return (
    <div className="flex flex-col">
      <div className="flex items-start justify-between gap-3 px-6 pb-3 pt-5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            <span className="h-2 w-2 rounded-[var(--radius-dot)]" style={{ background: project.color }} />
            <span className="truncate">{project.title}</span>
          </div>
          <div className="mt-1 text-sm font-semibold">
            「{label(ms)}」{overdue > 0 ? <>{_t('已超期')} <span style={{ color: 'var(--danger)' }}>{_t('{0} 天', [overdue])}</span></> : _t('调整截止日')}
          </div>
          <div className="font-mono-num mt-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            {ms.startDate} ~ {ms.date} {_t('· 还有')} {openTasks.length} {_t('个任务没做完')}
          </div>
        </div>
        <button type="button" onClick={onDone} aria-label={_t('关闭弹窗')}>
          <X size={16} />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 px-6 pb-5 text-xs sm:grid-cols-2">
        {/* 方案一：延期 */}
        <form
          className="flex flex-col gap-2.5 rounded-[var(--radius-md)] p-3.5"
          style={{ border: '1px solid var(--hairline-strong)' }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!plan) return;
            void reschedulePhase(project.id, ms.id, newEnd, { cascade, extendDeadline: beyondDeadline && extendDeadline });
            onDone();
          }}
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <CalendarClock size={14} style={{ color: 'var(--accent)' }} />
            {_t('还没做完：延期')}
          </div>
          <div className="flex items-center justify-between gap-2">
            <span style={{ color: 'var(--ink-muted)' }}>{_t('新的截止日')}</span>
            <DateField label={_t('新的截止日')} required value={newEnd} onChange={setNewEnd} />
          </div>
          {project.milestones.slice(idx + 1).some((m) => !m.done) && (
            <label className="flex cursor-pointer items-start gap-1.5">
              <input type="checkbox" checked={cascade} onChange={(e) => setCascade(e.target.checked)} className="mt-0.5" />
              <span>
                {_t('后面的阶段一起顺延')}{plan && plan.delta !== 0 ? _t(' {0} 天', [plan.delta]) : ''}
                {cascade && plan && plan.shifted.length > 0 && (
                  <span className="mt-1 block font-mono-num text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {plan.shifted.map((m) => `${phaseName(m.title)} → ${m.startDate.slice(5)}~${m.date.slice(5)}`).join('；')}
                  </span>
                )}
              </span>
            </label>
          )}
          {beyondDeadline && (
            <label className="flex cursor-pointer items-start gap-1.5" style={{ color: 'var(--warning)' }}>
              <input type="checkbox" checked={extendDeadline} onChange={(e) => setExtendDeadline(e.target.checked)} className="mt-0.5" />
              <span>
                {_t('会超过项目截止日')} {project.deadline}{_t('；项目截止日也顺延到')} {plan!.lastEnd}
              </span>
            </label>
          )}
          <button
            type="submit"
            disabled={!plan}
            className="px-btn-primary mt-auto rounded-[var(--radius-sm)] px-3 py-1.5 font-semibold text-[var(--on-accent)] disabled:cursor-not-allowed disabled:opacity-50"
            style={{ background: 'var(--accent)' }}
          >
            {_t('延期')}
          </button>
        </form>

        {/* 方案二：收尾 */}
        <form
          className="flex flex-col gap-2.5 rounded-[var(--radius-md)] p-3.5"
          style={{ border: '1px solid var(--hairline-strong)' }}
          onSubmit={(e) => {
            e.preventDefault();
            void finishPhase(project.id, ms.id, moveTo || null);
            onDone();
          }}
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <CheckCheck size={14} style={{ color: 'var(--success)' }} />
            {_t('差不多了：收尾')}
          </div>
          <p style={{ color: 'var(--ink-muted)' }}>{_t('把这个阶段标为完成。')}</p>
          {openTasks.length > 0 && (
            <label className="flex flex-col gap-1">
              <span style={{ color: 'var(--ink-muted)' }}>{_t('剩下的')} {openTasks.length} {_t('个任务')}</span>
              <Select
                ariaLabel={_t('剩下的 {0} 个任务移到哪里', [openTasks.length])}
                variant="field"
                value={moveTo}
                onChange={setMoveTo}
                options={[
                  ...otherOpen.map((m) => ({ value: m.id, label: _t('移到 {0}', [label(m)]) })),
                  { value: '', label: _t('留在本阶段') },
                ]}
              />
            </label>
          )}
          <button
            type="submit"
            className="mt-auto rounded-[var(--radius-sm)] px-3 py-1.5 font-semibold"
            style={{ background: 'var(--success-soft)', color: 'var(--success)' }}
          >
            {_t('标为完成')}
          </button>
        </form>
      </div>
    </div>
  );
}
