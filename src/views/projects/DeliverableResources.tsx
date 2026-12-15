import { useMaterialIndex } from './useMaterialIndex';
import { memo } from 'react';
import { ProjectLinkKind } from '../../components/ProjectLinkKind';
import { LocalMaterial } from './LocalMaterial';
import { MaterialReuse } from './MaterialReuse';
import { ChevronRight } from 'lucide-react';
import type { Project } from '../../domain/types';
import type { NavigationOrigin } from '../../store/types';
import { useSandglassStore } from '../../store/useSandglassStore';
import { displayUrl, openMaterial } from './shared';

/** 两个资料入口都直接读交付卡的引用。点组名回卡片，点材料名查看内容。 */
import { t } from '../../i18n';
export const DeliverableResources = memo(function DeliverableResources({ project, origin, onChoose }: { project: Project; origin?: NavigationOrigin; onChoose?: () => void }) {
  const openDeliverable = useSandglassStore(s => s.openDeliverable);
  const index = useMaterialIndex(project);
  return project.deliverables.map(d => {
    const materials = d.materialRefs.flatMap(ref => index.byId.get(ref.id) ?? []);
    if (!materials.length) return null;
    return <div key={d.id} className="sg-row py-2">
      <button type="button" tabIndex={0} role={onChoose ? 'menuitem' : undefined} aria-label={t('查看交付卡：') + d.title}
        onClick={() => { onChoose?.(); openDeliverable(project.id, d.id, origin); }}
        className="sg-link flex max-w-full items-center gap-1 px-2 text-xs font-semibold"><span className="truncate">{d.title}</span><ChevronRight size={12}/></button>
      {materials.map(m => m.kind !== 'link' ? (
        <LocalMaterial key={m.id} preview={{ material: m, directory: index.directory(m) }} projectId={project.id} item={{ id: m.id, kind: m.kind, label: m.name, path: m.value }} menu={!!onChoose}>
          <MaterialReuse projectId={project.id} kind={m.kind} value={m.value}
            origin={onChoose ? undefined : origin ?? { label: project.title, projectTarget: { kind: 'context' } }} />
        </LocalMaterial>
      ) : <div key={m.id} className="flex items-center gap-2"><button type="button" role={onChoose ? 'menuitem' : undefined} tabIndex={0} title={m.value}
        onClick={() => { onChoose?.(); void openMaterial(project.id, m); }} className="sg-menu-item flex w-full items-center gap-2 px-2 text-left text-xs">
        <ProjectLinkKind kind={m.linkKind} />
        <span className="min-w-0 flex-1 truncate">{m.name}</span>
        {onChoose && <MaterialReuse projectId={project.id} kind={m.kind} value={m.value} />}
        <span className="font-mono-num max-w-[45%] shrink-0 truncate text-[10.5px] text-[var(--ink-muted)]">{displayUrl(m.value)}</span>
      </button>
        {!onChoose && <MaterialReuse projectId={project.id} kind={m.kind} value={m.value} origin={origin ?? { label: project.title, projectTarget: { kind: 'context' } }} />}
      </div>)}
    </div>;
  });
});
