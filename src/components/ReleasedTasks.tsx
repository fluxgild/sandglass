import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronRight, X } from 'lucide-react';
import { useDialogCancel } from '../hooks/useDialogKeyboard';
import { useReleasedTasks } from '../hooks/useReleasedTasks';
import { useToday } from '../hooks/useToday';
import type { Task } from '../domain/types';
import type { NavigationOrigin } from '../store/types';
import { useSandglassStore } from '../store/useSandglassStore';
import { Dialog } from './Dialog';

import { t as _t } from '../i18n';
export function ReleasedTasksButton({ scope }: { scope?: Task[] }) {
  const rows = useReleasedTasks(undefined, scope);
  const [open, setOpen] = useState(false);
  const close = useDialogCancel(open, () => setOpen(false));
  return <>
    {!!rows.length && <button type="button" className="sg-link inline-flex shrink-0 items-center gap-1 text-xs"
      onClick={e => { e.currentTarget.focus({ preventScroll: true }); setOpen(true); }}>
      {_t('现在可继续 {0} 项', [rows.length])}<ChevronRight size={12}/>
    </button>}
    {open && <ReleasedTasksDialog rows={rows} close={close}/>}
  </>;
}

export function ReleasedTasksDialog({ rows, close, origin }: { rows: Task[]; close: () => void; origin?: NavigationOrigin }) {
  const today = useToday();
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeButton.current?.focus({ preventScroll: true }); }, []);
  const projects = useSandglassStore(s => s.projects);
  const store = useSandglassStore.getState;
  return <Dialog open containFocus onClose={close} size="md" ariaLabel={_t('现在可以继续')}>
    <div className="flex items-center justify-between border-b border-[var(--hairline)] px-5 py-3">
      <h3 className="text-sm font-semibold">{_t('现在可以继续')}</h3>
      <button ref={closeButton} type="button" aria-label={_t('关闭详情')} className="sg-menu-item" onClick={close}><X size={15}/></button>
    </div>
    <div className="min-h-0 overflow-y-auto px-5 py-3 text-[13px]">
      {!rows.length && <p className="py-3 text-xs text-[var(--ink-muted)]">{_t('目前没有可以接续的任务')}</p>}
      {rows.map(t => <div key={t.id} className="sg-row flex items-center gap-2 py-2">
        <button type="button" className="min-w-0 flex-1 text-left hover:text-[var(--accent-ink)]"
          onClick={() => {
            if (!origin) close();
            store().openTaskDialog({ taskId: t.id, origin });
          }}>
          <span className="block truncate text-[11px] text-[var(--ink-muted)]">{projects.find(p => p.id === t.projectId)?.title ?? _t('无项目')}</span>
          <span className="break-words">{t.title}</span>
        </button>
        <button type="button" className="sg-link flex shrink-0 items-center gap-1 text-xs aria-disabled:cursor-default aria-disabled:text-[var(--ink-muted)]"
          aria-disabled={t.scheduledDate === today}
          onClick={() => { if (t.scheduledDate !== today) void store().updateTask(t.id, { scheduledDate: today }); }}>
          {t.scheduledDate === today ? _t('已排到今天') : <>{_t('排到今天')}<ArrowUpRight size={12}/></>}
        </button>
      </div>)}
    </div>
  </Dialog>;
}
