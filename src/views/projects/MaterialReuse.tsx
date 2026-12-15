import { useRef, useState } from 'react';
import { AnchoredPopover } from '../../components/AnchoredPopover';
import { alsoUsedIn, type MaterialKind } from '../../domain/deliverables';
import { useSandglassStore } from '../../store/useSandglassStore';
import type { NavigationOrigin } from '../../store/types';

import { t } from '../../i18n';
export function MaterialReuse({ projectId, kind, value, origin }: {
  projectId: string; kind: MaterialKind; value: string; origin?: NavigationOrigin;
}) {
  const projects = useSandglassStore(s => s.projects);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const matches = alsoUsedIn(projects, projectId, kind, value);
  const destinations = new Map(matches.map(m => [m.projectId, m.projectTitle]));
  const style = 'shrink-0 text-[11px] text-[var(--ink-muted)]';
  if (!destinations.size) return null;
  if (!origin) return <span className={style}>{t('也用于')} {destinations.size}</span>;
  const go = (id: string) => {
    setOpen(false);
    const match = matches.find(m => m.projectId === id);
    if (!match) return;
    const store = useSandglassStore.getState();
    if (match.deliverableId) store.openDeliverable(id, match.deliverableId, origin, match.materialId);
    else store.openProjectContext(id, origin, match.materialId);
  };
  return <>
    <button ref={anchor} type="button" className={style + ' hover:text-[var(--accent-ink)]'}
      aria-expanded={destinations.size > 1 ? open : undefined} onClick={() => destinations.size === 1 ? go(matches[0].projectId) : setOpen(!open)}>
      {t('也用于')} {destinations.size === 1 ? matches[0].projectTitle : destinations.size + t(' 个项目')}
    </button>
    <AnchoredPopover open={open} anchor={anchor} label={t('使用这份资料的项目')} onClose={() => setOpen(false)}>
      {Array.from(destinations, ([id, title]) => <button type="button" key={id} className="sg-menu-item block w-full text-left" onClick={() => go(id)}>{title}</button>)}
    </AnchoredPopover>
  </>;
}
