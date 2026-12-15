import { pathForDisplay } from '../../domain/localPath';
import { useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Dialog } from '../../components/Dialog';
import { ChevronRight, ExternalLink, FileText, FolderOpen, LoaderCircle } from 'lucide-react';
import { Mark } from '../../components/DeliveryMaterial';
import { useMaterialThumbnail } from '../../components/useMaterialThumbnail';
import { deliverySize, deliveryTime, imageType } from '../../domain/delivery';
import type { Material } from '../../domain/deliverables';
import type { LocalResource } from '../../domain/types';
import { useDialogEscape } from '../../hooks/useDialogKeyboard';
import { materialMessage } from '../../platform/materials';
import { useSandglassStore } from '../../store/useSandglassStore';
import { MaterialActions, MaterialFolder } from './MaterialFolder';
import { MaterialPreview } from './MaterialPreview';
import { relocateLocalResource } from './shared';
import { useMaterialBrowser } from './useMaterialBrowser';

import { t } from '../../i18n';
type PreviewRow = { material: Material; directory: string; grid?: boolean; selected?: boolean; toggle?: () => void };
type Props = { preview?: PreviewRow; projectId: string; item: LocalResource; menu?: boolean; settings?: boolean; floating?: boolean; children?: ReactNode };

export function LocalMaterial(props: Props) {
  return <BoundMaterial key={JSON.stringify([props.projectId, props.item.id, props.item.path])} {...props} />;
}

function BoundMaterial({ projectId, item, menu, settings, floating, children, preview }: Props) {
  if (!preview && (menu || settings)) {
    const material = { id: item.id, value: item.path, kind: item.kind, name: item.label, evidence: false };
    if (imageType(material)) preview = { material, directory: pathForDisplay(item.path).split('/').at(-2) || '/' };
  }
  const thumb = useMaterialThumbnail(projectId, preview?.material, undefined, true);
  const picture = preview && imageType(preview.material);
  const { folder, pending, failure, selection, read, collapse, closePreview } =
    useMaterialBrowser({ projectId, id: item.id, root: item.path });
  const trigger = useRef<HTMLButtonElement>(null);
  const expanded = !!(folder || failure || pending);
  const isFolder = item.kind === 'folder' || !!folder;
  function close() {
    collapse();
    trigger.current?.focus({ preventScroll: true });
  }
  useDialogEscape(expanded && !selection && !(floating && (folder || failure)), close);
  const missing = failure?.error === 'missing' && !failure.request.relative;
  const evidence = missing && useSandglassStore.getState().projects.find(p => p.id === projectId)
    ?.deliverables.some(d => d.materialRefs.some(r => r.id === item.id && r.evidence));
  const retry = () => {
    if (!failure) return;
    const { relative, source, action, offset } = failure.request;
    void read(source, relative, action, offset);
  };
  const contents = <>
    {failure && <div role="alert" className="space-y-1 rounded-[var(--radius-sm)] bg-[var(--badge-bg)] px-2 py-2 text-xs">
      <p>{materialMessage(failure.error)}</p>
      <p className="font-mono-num break-all text-[11px] text-[var(--ink-muted)]">{failure.request.relative || item.path}</p>
      {evidence && <p>{t('这是验收依据。重新选择位置会更新本项目中的引用，原交付状态和日期会保留')}</p>}
      <div className="flex flex-wrap gap-3">
        {missing && <>
          <button type="button" className="sg-link" onClick={() => void relocateLocalResource(projectId, item)}>
            {item.kind === 'path' ? t('重新选择文件') : t('重新选择位置')}
          </button>
          {item.kind === 'path' && <button type="button" className="sg-link"
            onClick={() => void relocateLocalResource(projectId, { id: item.id, kind: 'folder' })}>{t('重新选择文件夹')}</button>}
          <button type="button" className="text-[var(--danger)]" onClick={() => void useSandglassStore.getState().removeLocalResource(projectId, item.id, 'projectAndCards')}>{t('解除绑定')}</button>
        </>}
        {failure.error !== 'desktop' && <button type="button" className="sg-link" onClick={retry}>{t('重试')}</button>}
        {!floating && <button type="button" className="sg-link" onClick={close}>{t('收起')}</button>}
      </div>
    </div>}
    {folder && <MaterialFolder folder={folder} read={read}/>}
  </>;
  return <div className={'min-w-0 text-[12.5px]' + (preview ? ' sg-material-row' : '')}
    data-picked={preview?.selected} data-grid={preview?.grid} data-image={!!picture}>
    <div className="group/material flex min-w-0 items-center gap-1.5 rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)]">
      <button type="button" ref={trigger} aria-label={preview ? item.label : undefined} role={menu ? 'menuitem' : undefined} title={item.path}
        id={settings ? 'project-material-' + item.id : undefined} data-source={item.id}
        aria-expanded={isFolder ? expanded : undefined} aria-busy={!!pending}
        className={'flex min-h-7 min-w-0 flex-1 items-center gap-2 text-left hover:text-[var(--accent-ink)]' + (menu ? ' sg-menu-item' : '')}
        onClick={e => expanded ? close() : void read(e.currentTarget, '')}>
        {picture ? <span ref={thumb.ref} className="sg-material-thumb">
          {thumb.src ? <img src={thumb.src} alt="" decoding="async" onError={thumb.clear} /> : <FileText size={17} />}
        </span> : isFolder ? <FolderOpen size={14} className="shrink-0 text-[var(--accent)]"/> : <FileText size={14} className="shrink-0 text-[var(--ink-muted)]"/>}
        <span className="min-w-0 flex-1">
          <span className="block truncate">{item.label}</span>
          {preview && !settings && <span className="sg-material-directory" title={item.path}>{preview.directory}</span>}
          {preview && thumb.stamp && <span className="sg-material-time font-mono-num" title={deliveryTime(thumb.stamp.modified)}><span>{deliveryTime(thumb.stamp.modified).slice(5)}</span>{deliverySize(thumb.stamp.size)}</span>}
          {settings && <span className="font-mono-num block truncate text-[11px] text-[var(--ink-muted)]">{item.path}</span>}
        </span>
        {!preview && !menu && !floating && !pending && !expanded && <span aria-hidden className="text-[11px] text-[var(--accent-ink)] opacity-0 group-hover/material:opacity-100 group-focus-within/material:opacity-100">{isFolder ? t('浏览') : t('预览')}</span>}
        {pending ? <LoaderCircle size={13} className="shrink-0 motion-safe:animate-spin"/> :
          isFolder && <ChevronRight size={12} className={'shrink-0 motion-safe:transition-transform ' + (expanded ? 'rotate-90' : '')}/>}
      </button>
      {preview?.toggle && <button type="button" role="checkbox" aria-checked={preview.selected}
        aria-label={t('选择定稿 · ') + item.path} title={t('选择定稿 · ') + preview.directory}
        className="sg-material-pick shrink-0 rounded-[var(--radius-sm)] p-1 hover:bg-[var(--bg-hover)]"
        onClick={preview.toggle}><Mark checked={!!preview.selected} /></button>}
      {children}
      {!menu && !floating && (!preview || settings) && <button type="button" title={t('用默认应用打开')} aria-label={t('用默认应用打开：') + item.label}
        className="sg-link shrink-0 rounded-[var(--radius-sm)] p-1 opacity-0 group-hover/material:opacity-100 group-focus-within/material:opacity-100"
        onClick={e => void read(e.currentTarget, '', 'open')}><ExternalLink size={13} /></button>}
      <MaterialActions name={item.label} relative="" read={read}/>
    </div>
    {floating && (folder || failure) ? createPortal(
      <Dialog open containFocus ariaLabel={item.label} onClose={close}>
        <div className="overflow-auto p-4">
          <div className="mb-3 flex items-center gap-3">
            <h3 className="min-w-0 flex-1 truncate font-semibold">{item.label}</h3>
            <button type="button" autoFocus className="sg-link text-xs" onClick={close}>{t('收起')}</button>
          </div>
          {contents}
        </div>
      </Dialog>, document.body) : contents}
    {selection && <MaterialPreview selection={selection} onClose={closePreview}/>}
  </div>;
}
