import { useMemo, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { StatusMark } from '../../components/StatusMark';
import { projectRelations } from '../../domain/projectRelations';
import type { Project } from '../../domain/types';
import type { WaitNode } from '../../domain/waiting';
import { useDialogEscape } from '../../hooks/useDialogKeyboard';
import { useSandglassStore } from '../../store/useSandglassStore';
import { WaitPath } from './WaitPath';

import { t } from '../../i18n';
export function PhaseBlockers({ project, nodes, blockers, phase }: {
  project: Project; nodes: Map<string, WaitNode>; blockers: WaitNode[]; phase: string;
}) {
  const [active, setActive] = useState<string>();
  const trigger = useRef<HTMLButtonElement>(null);
  const selected = blockers.find(n => n.key === active);
  const target = selected?.target;
  const close = () => {
    setActive(undefined);
    trigger.current?.focus({ preventScroll: true });
  };
  useDialogEscape(!!target, close);
  const projects = useSandglassStore(s => s.projects);
  const tasks = useSandglassStore(s => s.tasks);
  const shared = useMemo(() => target ? projectRelations(project, projects, tasks, nodes)
    .filter(peer => peer.shared.length) : [], [target, project, projects, tasks, nodes]);
  const source = (n: WaitNode) => 'phase-block-' + encodeURIComponent(n.key);
  return <div className="sg-blockers mb-3 space-y-1.5">
    {blockers.map(n => {
      const before = n.target!;
      const title = n.kind === 'task' && project.deliverables.find(d => d.id === n.item.deliverableId)?.title;
      const impact = t('影响 ') + before.waiters.length + t(' 项');
      return <button type="button" key={n.key} id={source(n)} aria-expanded={active === n.key}
        aria-label={n.item.title + t(' · 等待') + before.project?.title + '的' + before.item.title + ' · ' + impact}
        onClick={e => {
          trigger.current = e.currentTarget;
          setActive(active === n.key ? undefined : n.key);
        }} className="flex w-full items-center gap-2 rounded-[var(--radius-md)] bg-[var(--danger-soft)] px-3 py-2.5 text-left text-[12.5px] text-[var(--danger)]">
        <StatusMark status="blocked" size={15} />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{title || n.item.title}{t('在等「')}{before.project?.title}{t('」返工 ·')} {before.item.title}</span>
        <span className="shrink-0 text-xs">{impact}</span>
        <ChevronRight size={14} className={active === n.key ? 'rotate-90' : ''}/>
      </button>;
    })}
    {target && selected && <div className="sg-impact py-3">
      <WaitPath nodes={nodes} steps={[{ key: target.key, direction: 'impact' }]} summary
        origin={() => ({ label: project.title, projectTarget: { kind: 'tab', tab: 'milestones', phase, sourceId: source(selected) } })}/>
      {!!shared.length && <p className="mt-3 text-xs text-[var(--ink-muted)]">{t('共用资料 · 不计入影响范围 ·')} {shared.map(p =>
        p.project.title + '（' + p.shared.length + t(' 份）')).join('、')}</p>}
      <button type="button" className="sg-link mt-3 text-xs" onClick={close}>{t('收起影响范围')}</button>
    </div>}
  </div>;
}
