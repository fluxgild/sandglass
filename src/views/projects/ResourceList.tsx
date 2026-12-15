import { pathHint } from '../../platform/system';
import { MaterialNameHint } from './MaterialNameHint';
import { LocalMaterial } from './LocalMaterial';
import { MaterialReuse } from './MaterialReuse';
import { memo, useState } from 'react';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Pencil, X } from 'lucide-react';
import { externalUrl, LINK_HINT, materialName, projectMaterials, sameTargetMaterial } from '../../domain/deliverables';
import { LinkKindPicker, ProjectLinkKind } from '../../components/ProjectLinkKind';
import type { LocalResource, Project, ProjectLink } from '../../domain/types';
import { desktopBridge } from '../../platform/desktop';
import { useSandglassStore } from '../../store/useSandglassStore';
import { isImeKey } from '../../utils/ime';
import { displayUrl } from './shared';

import { t } from '../../i18n';
type Resource = LocalResource | ProjectLink;
const isLink = (r: Resource): r is ProjectLink => 'url' in r;
const valueOf = (r: Resource) => (isLink(r) ? r.url : r.path);

const iconBtn = 'shrink-0 rounded-[var(--radius-sm)] p-1';
const field = 'min-w-0 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-xs outline-none';

const DND_A11Y = {
  screenReaderInstructions: { draggable: t('按空格键拿起，用上下方向键移动，再按空格键放下；按 Esc 取消') },
};

/** 改名称、路径或网址：交付卡按 id 引用资料，所以用到它的卡一起变 */
function EditRow({ project, item, onSave, onCancel }: { project: Project; item: Resource; onSave: (next: Resource) => void; onCancel: () => void }) {
  const [editedLabel, setLabel] = useState<string | null>(
    !isLink(item) && item.label === materialName(item.kind, item.path) ? null : item.label,
  );
  const [value, setValue] = useState(valueOf(item));
  const [kind, setKind] = useState(item.kind);
  const materialKind = isLink(item) ? 'link' : kind as LocalResource['kind'];
  const label = editedLabel ?? (value.trim() ? materialName(materialKind, value.trim()) : '');
  const [linkKind, setLinkKind] = useState<ProjectLink['kind']>(isLink(item) ? item.kind : 'other');
  const showToast = useSandglassStore((s) => s.showToast);

  const pick = async () => {
    const directory = kind === 'folder';
    const picked = await desktopBridge.pickLocalPath(directory);
    if (!picked) {
      showToast(t('浏览器预览模式下请直接粘贴本机路径；打包后的桌面端支持原生系统选择器'));
      return;
    }
    setValue(picked);
    if (!label.trim()) setLabel(null);
    setKind(directory ? 'folder' : 'file');
  };

  return (
    <form data-unsaved={label !== item.label || value !== valueOf(item) || (isLink(item) ? linkKind : kind) !== item.kind || undefined}
      onSubmit={(e) => {
        e.preventDefault();
        const v = value.trim();
        if (!v) return;
        const taken = sameTargetMaterial(project, item.id, isLink(item) ? 'link' : (kind as LocalResource['kind']), v);
        if (taken) { showToast(t('项目里已有「{0}」指向这里', [taken.name])); return; }
        if (isLink(item)) {
          if (!externalUrl(v)) { showToast(LINK_HINT); return; }
          onSave({ ...item, label: label.trim() || v, url: v, kind: linkKind });
        } else {
          onSave({ ...item, label: label.trim() || materialName(materialKind, v), path: v, kind: kind as LocalResource['kind'] });
        }
      }}
      onKeyDown={(e) => {
        if (isImeKey(e.nativeEvent)) return;
        if (e.key === 'Escape') { e.stopPropagation(); onCancel(); }
      }}
      className="grid grid-cols-1 gap-2 rounded-[var(--radius-md)] p-2 text-xs sm:grid-cols-[120px_minmax(0,1fr)]"
      style={{ background: 'var(--badge-bg)', boxShadow: 'inset 0 0 0 1px var(--accent)' }}
    >
      {isLink(item) && <div className="sm:col-span-2"><LinkKindPicker value={linkKind} onChange={setLinkKind} /></div>}
      <input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t('名称')} aria-label={t('名称')}
        className={field} style={{ background: 'var(--bg-surface)', color: 'var(--ink-primary)' }} />
      <input value={value} onChange={(e) => setValue(e.target.value)} aria-label={isLink(item) ? t('网址') : t('路径')}
        placeholder={isLink(item) ? 'https://…' : pathHint}
        className={field + ' font-mono-num'} style={{ background: 'var(--bg-surface)', color: 'var(--ink-primary)' }} />
      <MaterialNameHint draft={{ id: item.id, kind: materialKind, name: label.trim() || (isLink(item) ? value : ''), value }}
        others={projectMaterials(project)} onChoose={setLabel} />
      <div className="flex items-center justify-end gap-1.5 sm:col-span-2">
        {!isLink(item) && <button type="button" onClick={() => void pick()} className="sg-link mr-auto text-xs">{t('重新选择位置')}</button>}
        <button type="button" onClick={onCancel} className="rounded-[var(--radius-sm)] px-2.5 py-1 hover:bg-[var(--bg-hover)]" style={{ color: 'var(--ink-secondary)' }}>
          {t('取消')}
        </button>
        <button type="submit" className="px-btn-primary rounded-[var(--radius-sm)] px-3 py-1 font-semibold text-[var(--on-accent)]" style={{ background: 'var(--accent)' }}>
          {t('保存')}
        </button>
      </div>
    </form>
  );
}

function Row({ project, item, editing, onEdit, onSave, onCancel, onRemove }: {
  project: Project; item: Resource; editing: boolean;
  onEdit: () => void; onSave: (next: Resource) => void; onCancel: () => void; onRemove: () => void;
}) {
  const sort = useSortable({ id: item.id, disabled: editing });
  const link = isLink(item) ? item : null;
  const value = valueOf(item);
  return (
    <div ref={sort.setNodeRef} className="relative" style={{ transform: CSS.Translate.toString(sort.transform), transition: sort.transition, zIndex: sort.isDragging ? 1 : undefined }}>
      {editing ? <EditRow project={project} item={item} onSave={onSave} onCancel={onCancel} /> : (
        <div className="flex items-center gap-1 rounded-[var(--radius-md)] py-2 pl-1 pr-2 text-xs" style={{ background: 'var(--badge-bg)' }}>
          <button type="button" {...sort.attributes} {...sort.listeners} aria-label={t('拖动调整「{0}」的位置', [item.label])} title={t('拖动调整顺序')}
            className={iconBtn + ' cursor-grab hover:bg-[var(--bg-hover)] active:cursor-grabbing'} style={{ color: 'var(--ink-muted)' }}>
            <GripVertical size={13} />
          </button>
          {!isLink(item) ? <div className="min-w-0 flex-1">
            <LocalMaterial projectId={project.id} item={item} settings />
          </div> : <button
            type="button"
            onClick={() => void desktopBridge.openExternal(item.url)}
            id={'project-material-' + item.id}
            title={value}
            className="min-w-0 flex-1 text-left hover:text-[var(--accent-ink)]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <ProjectLinkKind kind={item.kind} label />
              <span className="truncate font-semibold">{item.label}</span>
            </span>
            <span className="font-mono-num block truncate text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              {link ? displayUrl(link.url) : value}
            </span>
          </button>}
          <MaterialReuse projectId={project.id} kind={isLink(item) ? 'link' : item.kind} value={value}
            origin={{ label: project.title, projectTarget: { kind: 'context', sourceId: item.id } }} />
          <button type="button" onClick={onEdit} aria-label={t('编辑：{0}', [item.label])} title={link ? t('改名称、类型和网址') : t('改名称和位置')}
            className={iconBtn + ' hover:bg-[var(--bg-hover)]'} style={{ color: 'var(--ink-muted)' }}>
            <Pencil size={13} />
          </button>
          <button type="button" onClick={onRemove} aria-label={link ? t('删除链接') : t('解绑路径')}
            className={iconBtn + ' hover:bg-[var(--danger-soft)]'} style={{ color: 'var(--danger)' }}>
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}

/** 「资料与设置」里的本地路径或外部链接：拖动排序（「资料」下拉按同一顺序），点铅笔原地改 */
export const ResourceList = memo(function ResourceList({ project, kind }: { project: Project; kind: 'localPaths' | 'links' }) {
  const updateProject = useSandglassStore((s) => s.updateProject);
  const removeLocalResource = useSandglassStore((s) => s.removeLocalResource);
  const removeProjectLink = useSandglassStore((s) => s.removeProjectLink);
  const [editing, setEditing] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const all: Resource[] = kind === 'localPaths' ? project.localPaths : project.links;
  const visible = all.filter((r) => !r.deliverableOnly);
  const save = (list: Resource[]) =>
    updateProject(project.id, kind === 'localPaths' ? { localPaths: list as LocalResource[] } : { links: list as ProjectLink[] });

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = visible.map((r) => r.id);
    // 只在交付卡里用到的资料不在这里显示，排在后面不影响顺序
    save([...arrayMove(visible, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))), ...all.filter((r) => r.deliverableOnly)]);
  };

  if (!visible.length) return null;
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} accessibility={DND_A11Y}>
      <SortableContext items={visible.map((r) => r.id)} strategy={verticalListSortingStrategy}>
        <div className="mb-3 flex flex-col gap-1.5">
          {visible.map((r) => (
            <Row
              key={r.id}
              project={project}
              item={r}
              editing={editing === r.id}
              onEdit={() => setEditing(r.id)}
              onCancel={() => setEditing(null)}
              onSave={async (next) => {
                const saved = await save(all.map((x) => (x.id === next.id ? next : x)));
                if (saved) setEditing(current => current === r.id ? null : current);
              }}
              onRemove={() => void (kind === 'localPaths' ? removeLocalResource(project.id, r.id) : removeProjectLink(project.id, r.id))}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
});
