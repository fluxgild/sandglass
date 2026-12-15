import { useId, useState } from 'react';
import { Layers, SquareCheck } from 'lucide-react';
import { waitCandidates, waitTarget } from '../domain/waiting';
import { DELIVERABLE_STATUS_LABEL, TASK_BOARD_LABEL, type Project, type Task } from '../domain/types';
import { isImeKey } from '../utils/ime';

import { t as _t } from '../i18n';
interface WaitingFieldProps {
  value: string;
  waitingOn: Task['waitingOn'];
  tasks: Task[];
  taskId: string | null;
  projects: Project[];
  currentProjectId: string | null;
  onChange: (text: string, on: Task['waitingOn']) => void;
  onOpen: (on: NonNullable<Task['waitingOn']>) => void;
  onClear: () => void;
}

const field = 'rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--bg-elevated)] px-2.5 py-1.5';
export function WaitingField({ value, waitingOn, tasks, taskId, projects, currentProjectId, onChange, onOpen, onClear }: WaitingFieldProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const clear = <button type="button" className="sg-link shrink-0" onClick={onClear}>{_t('不等了')}</button>;
  if (waitingOn) {
    const target = waitTarget(waitingOn, tasks, projects);
    const Icon = waitingOn.kind === 'task' ? SquareCheck : Layers;
    const task = waitingOn.kind === 'task' && tasks.find(t => t.id === waitingOn.id);
    const card = waitingOn.kind === 'deliverable' && projects.find(p => p.id === waitingOn.projectId)?.deliverables.find(d => d.id === waitingOn.id);
    return <div className={'flex items-center gap-1.5 ' + field}>
      <Icon size={14} className="shrink-0" />
      <button type="button" disabled={!target} onClick={() => onOpen(waitingOn)} className={'truncate text-left text-[13px]' + (target?.done ? ' line-through text-[var(--ink-muted)]' : '')}>{target?.title ?? value}</button>
      {target && target.projectId !== currentProjectId && <small className="text-[11px] text-[var(--ink-muted)]">· {target.projectTitle}</small>}
      <span className="ml-auto shrink-0 text-xs text-[var(--ink-muted)]">{task ? TASK_BOARD_LABEL[task.boardStatus] : card ? DELIVERABLE_STATUS_LABEL[card.status] : ''}</span>
      {clear}
    </div>;
  }
  const items = open ? waitCandidates(tasks, projects, currentProjectId, value, taskId).slice(0, 12) : [];
  const selected = Math.min(active, items.length);
  const choose = (index: number) => {
    const item = items[index];
    onChange(item?.title ?? value, item ? { kind: item.kind, id: item.id, projectId: item.projectId } : null);
    setOpen(false);
  };
  return <div className="flex items-center gap-2">
    <div className="relative min-w-0 flex-1">
      <input id="task-waiting" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={listId}
        aria-activedescendant={open ? listId + selected : undefined} maxLength={300} placeholder={_t('例如：导师审稿')}
        value={value} className={'w-full ' + field} onFocus={() => { setOpen(true); setActive(0); }} onBlur={() => setOpen(false)}
        onChange={e => { onChange(e.target.value, null); setOpen(true); setActive(0); }}
        onKeyDown={e => {
          if (isImeKey(e.nativeEvent) || e.metaKey || e.ctrlKey) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const next = !open ? 0 : (selected + (e.key === 'ArrowDown' ? 1 : items.length)) % (items.length + 1);
            setOpen(true);
            setActive(next);
            document.getElementById(listId + next)?.scrollIntoView?.({ block: 'nearest' });
          } else if (open && (e.key === 'Escape' || e.key === 'Enter')) {
            e.preventDefault();
            e.stopPropagation();
            if (e.key === 'Enter') choose(selected);
            else setOpen(false);
          }
        }} />
      {open && <div id={listId} role="listbox" aria-label={_t('等待对象')} className="absolute z-10 mt-1 max-h-52 w-full overflow-auto rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--bg-elevated)] p-1">
        {[...items, null].map((item, index) => {
          const Icon = item?.kind === 'task' ? SquareCheck : Layers;
          return <button type="button" tabIndex={-1} role="option" aria-selected={selected === index} id={listId + index}
            key={item ? JSON.stringify([item.kind, item.projectId, item.id]) : 'text'} onMouseDown={e => e.preventDefault()} onClick={() => choose(index)}
            className={'flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1 text-left text-[13px] hover:bg-[var(--bg-hover)]' + (selected === index ? ' bg-[var(--bg-hover)]' : '')}>
            {item && <Icon size={14} className="shrink-0" />}<span>{item?.title ?? _t('只写文字')}
              {item && item.projectId !== currentProjectId && <small className="block text-[11px] text-[var(--ink-muted)]">{item.projectTitle}</small>}
            </span>
          </button>;
        })}
      </div>}
    </div>
    {value && clear}
  </div>;
}
