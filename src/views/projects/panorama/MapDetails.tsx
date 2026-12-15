import { MarkdownText } from '../../../components/MarkdownText';
import { Pencil, X } from 'lucide-react';
import { ReleasedTasksDialog } from '../../../components/ReleasedTasks';
import { Dialog } from '../../../components/Dialog';
import { WaitingChip } from '../../../components/WaitingChip';
import type { MapItem } from '../../../domain/panorama';
import type { Milestone, Project, Task } from '../../../domain/types';
import { useToday } from '../../../hooks/useToday';
import type { NavigationOrigin } from '../../../store/types';
import { useSandglassStore } from '../../../store/useSandglassStore';
import { DeliverableCard } from '../DeliverableCard';
import { TaskCheck } from '../TaskCheck';

import { t as _t } from '../../../i18n';
export type Editors = {
  editPhase: (phase: Milestone) => void;
  editDelivery: (id: string, section: 'title' | 'materials' | 'criteria', trigger: HTMLElement) => void;
};

export function MapDetails({ project, item, ready, origin, close, editPhase, editDelivery }: Editors & {
  project: Project; item?: MapItem; ready?: Task[]; origin: NavigationOrigin; close: () => void;
}) {
  const tasks = useSandglassStore(s => s.tasks);
  const projects = useSandglassStore(s => s.projects);
  const today = useToday();
  const store = useSandglassStore.getState;
  const phase = item?.kind === 'phase' ? item.phase : undefined;
  const delivery = item?.kind === 'group' ? item.delivery : undefined;
  if (ready) return <ReleasedTasksDialog rows={ready} close={close} origin={origin}/>;
  const rows = item?.kind === 'task' ? item.waiters : item?.kind === 'phase'
    ? item.children.flatMap(g => g.tasks) : item?.kind === 'group' ? item.tasks : [];
  const title = item?.kind === 'task' ? _t('正在等「') + item.title + _t('」的任务') : item?.title;
  return <Dialog open containFocus onClose={close} size="md" ariaLabel={title}>
    <div className="flex items-center gap-3 border-b border-[var(--hairline)] px-5 py-3">
      <h3 className="min-w-0 flex-1 break-words text-sm font-semibold">{delivery ? _t('交付详情') : title}</h3>
      {phase && <button type="button" className="sg-link flex items-center gap-1 text-xs" onClick={() => editPhase(phase)}><Pencil size={13}/>{_t('编辑阶段')}</button>}
      <button autoFocus type="button" aria-label={_t('关闭详情')} className="sg-map-icon" onClick={close}><X size={15}/></button>
    </div>
    <div className="min-h-0 overflow-y-auto px-5 py-3 text-[13px]">
      {delivery ? <DeliverableCard project={project} item={delivery} tasks={tasks} panoramaOrigin={origin}
        edit={(section, trigger) => editDelivery(delivery.id, section, trigger)} /> : <>
        {phase && <div className="mb-3 space-y-2 text-xs text-[var(--ink-secondary)]">
          <p className="font-mono-num">{phase.startDate} → {phase.date}</p>
          {phase.goal && <MarkdownText text={phase.goal} />}
          {phase.summary && <MarkdownText text={phase.summary} />}
        </div>}
        {item?.kind === 'phase' && item.children.filter(g => g.delivery).map(g =>
          <button type="button" key={g.key} className="sg-menu-item w-full text-left hover:bg-[var(--bg-hover)]"
            onClick={e => editDelivery(g.delivery!.id, 'title', e.currentTarget)}>
            <Pencil size={12}/><span className="truncate">{g.title}</span>
          </button>)}
        {!rows.length && <p className="py-3 text-xs text-[var(--ink-muted)]">{_t('还没有关联任务')}</p>}
        {rows.map(t => {
          const name = projects.find(p => p.id === t.projectId)?.title;
          return <div key={t.id} className="sg-row flex items-center gap-2 py-2">
            {item?.kind !== 'task' && <TaskCheck task={t}/>}
            <button type="button" className="min-w-0 flex-1 text-left hover:text-[var(--accent-ink)]"
              onClick={() => store().openTaskDialog({ taskId: t.id, origin })}>
              {t.projectId !== project.id && <span className="block truncate text-[11px] text-[var(--ink-muted)]">{name}</span>}
              <span className={'break-words' + (t.done ? ' line-through' : '')}>{t.title}</span>
            </button>
            <WaitingChip task={t} today={today} projects={projects} currentProjectId={project.id}/>
          </div>;
        })}
      </>}
    </div>
  </Dialog>;
}
