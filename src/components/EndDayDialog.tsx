import { useState } from 'react';
import { Scissors, X } from 'lucide-react';
import { endDayPending } from '../domain/projectStatus';
import { useToday } from '../hooks/useToday';
import { useSandglassStore } from '../store/useSandglassStore';
import { Dialog } from './Dialog';
import { TriageTaskRow } from './TriageTaskRow';
import { WaitingChip } from './WaitingChip';

import { t as _t } from '../i18n';
const quick = 'rounded-[var(--radius-sm)] px-2 py-1 text-xs hover:bg-[var(--bg-hover)]';

export function EndDayDialog({ onClose }: { onClose: () => void }) {
  const today = useToday();
  const { tasks, projects, arrangeEndDay, openTaskDialog, jumpTo, setReviewTab, openReview, taskDialog } = useSandglassStore();
  const [handled, setHandled] = useState<Set<string>>(() => new Set());
  const pending = endDayPending(tasks, projects, today).filter((t) => !handled.has(t.id));
  const split = tasks.filter((t) => handled.has(t.id) && !t.waitingFor && t.deferCount >= 3 && !t.done);

  function handle(ids: string[], action: 'tomorrow' | 'clear' | 'keep') {
    if (action !== 'keep') void arrangeEndDay(ids, action);
    setHandled((previous) => new Set([...previous, ...ids]));
  }

  if (taskDialog.open) return null;
  return (
    <Dialog open onClose={onClose} size="lg" ariaLabel={_t('收工')}>
      <div className="flex items-center justify-between border-b border-[var(--hairline)] px-6 py-4">
        <h2 className="sg-section-title">{_t('收工')}</h2>
        <button type="button" aria-label={_t('关闭收工')} onClick={onClose}><X size={16} /></button>
      </div>
      <div className="min-h-0 overflow-y-auto px-6 py-4">
        {pending.length > 0 ? <>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[var(--ink-muted)]">{_t('还有')} {pending.length} {_t('项待安排')}</span>
            <button type="button" className="sg-link" onClick={() => handle(pending.map((t) => t.id), 'tomorrow')}>{_t('全部挪到明天')}</button>
          </div>
          {pending.map((t) => {
            const deadline = !t.waitingFor && !!t.dueDate && t.dueDate <= today;
            const label = t.waitingFor ? _t('明天再问') : deadline ? _t('截止改到明天') : _t('排到明天');
            let reason = t.scheduledDate === today ? _t('排在今天{0}', [t.dueDate ? ' · 截止 ' + t.dueDate : '']) : _t('今日主推');
            if (deadline) reason = t.dueDate === today ? _t('今天截止') : _t('截止 {0}', [t.dueDate]);
            return <TriageTaskRow key={t.id} task={t} reason={t.waitingFor ? <WaitingChip task={t} today={today} /> : reason} overdue={deadline && t.dueDate !== today}>
              <button type="button" className={quick} aria-label={`${label}：${t.title}`} onClick={() => handle([t.id], 'tomorrow')}>{label}</button>
              {deadline && <button type="button" className={quick} aria-label={_t('去掉截止日：{0}', [t.title])} onClick={() => handle([t.id], 'clear')}>{_t('去掉截止日')}</button>}
              <button type="button" className={quick} aria-label={_t('保留：{0}', [t.title])} onClick={() => handle([t.id], 'keep')}>{_t('保留')}</button>
            </TriageTaskRow>;
          })}
        </> : <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-[var(--ink-secondary)]">{_t('今天的安排已处理完')}</span>
          <button type="button" className="px-btn-primary rounded-[var(--radius-btn)] bg-[var(--accent)] px-3 py-1.5 text-xs" onClick={() => {
            setReviewTab('day'); openReview('day', today); onClose(); jumpTo('telemetry');
          }}>{_t('写今天的复盘')}</button>
        </div>}
        {split.map((t) => <button type="button" key={t.id} onClick={() => openTaskDialog({ taskId: t.id })}
          className="mt-3 flex items-center gap-1 text-left text-xs text-[var(--warning)]"><Scissors size={13} />{t.title}{_t('已顺延')} {t.deferCount} {_t('次，拆成几个子步骤')}</button>)}
      </div>
    </Dialog>
  );
}
