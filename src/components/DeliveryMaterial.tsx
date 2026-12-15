import { pathForDisplay } from '../domain/localPath';
import { useMaterialThumbnail } from './useMaterialThumbnail';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, FileText, FolderOpen, LoaderCircle, Search, X } from 'lucide-react';
import { ProjectLinkKind } from './ProjectLinkKind';
import { deliverySize, deliveryTime } from '../domain/delivery';
import { materialName, type Material } from '../domain/deliverables';
import type { DeliveryMaterial, FileStamp } from '../domain/types';
import { desktopBridge } from '../platform/desktop';
import { targetFor } from '../platform/delivery';
import { materialMessage, type MaterialTarget } from '../platform/materials';
import { MaterialPreview } from '../views/projects/MaterialPreview';
import { useMaterialBrowser } from '../views/projects/useMaterialBrowser';

import { t } from '../i18n';
export function DeliveryClose({ close, disabled }: { close: () => void; disabled?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  // 等外层记住入口再移入焦点，避免回车直接交付。
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  return <button type="button" ref={ref} disabled={disabled} onClick={close} aria-label={t('关闭弹窗')} className="sg-menu-item">
    <X size={16} />
  </button>;
}

export function Mark({ checked }: { checked: boolean }) {
  return <span className={'flex h-4 w-4 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border ' +
    (checked ? 'px-btn-primary border-transparent bg-[var(--accent)]' : 'border-[var(--field-border)]')}>
    {checked && <Check size={13} strokeWidth={3} />}
  </span>;
}

function Thumbnail({ projectId, m, stamp }: { projectId: string; m: Material; stamp?: FileStamp | null }) {
  const { ref, src, clear } = useMaterialThumbnail(projectId, m, stamp);
  return <span ref={ref} className="flex h-full w-full items-center justify-center overflow-hidden rounded-[var(--radius-sm)] bg-[var(--badge-bg)] text-[var(--ink-muted)]">
    {src ? <img src={src} alt="" className="h-full w-full object-contain" decoding="async" onError={clear} />
      : m.kind === 'link' ? <ProjectLinkKind kind={m.linkKind} /> : m.kind === 'folder' || stamp === null ? <FolderOpen size={20} /> : <FileText size={20} />}
  </span>;
}

export function DeliveryPreview({ target, kind, label, children }: {
  target: MaterialTarget; kind: DeliveryMaterial['kind']; label: string; children?: ReactNode;
}) {
  const { pending, selection, failure, read, closePreview, folder } = useMaterialBrowser(target);
  const [error, setError] = useState(false);
  const open = kind === 'folder' || kind === 'link' || !!folder;
  return <>
    <button type="button" aria-label={label} title={label} className={children ? 'group relative block h-full w-full' : 'sg-link text-xs'}
      disabled={!!pending} onClick={e => {
        if (kind === 'link') { setError(false); void desktopBridge.openExternal(target.root).catch(() => setError(true)); }
        else void read(e.currentTarget, '', open ? 'open' : 'inspect');
      }}>
      {children || label}
      {children && <span className="absolute inset-0 flex items-center justify-center rounded-[var(--radius-sm)] bg-[var(--bg-surface)] opacity-0 transition-opacity group-hover:opacity-85 group-focus-visible:opacity-85">
        {pending ? <LoaderCircle size={16} /> : <Search size={16} />}
      </span>}
    </button>
    {(failure || error) && <span className={children ? 'absolute inset-x-2 bottom-1 z-10 rounded-[var(--radius-sm)] bg-[var(--bg-surface)] p-1 text-[11px] text-[var(--danger)]' : 'basis-full text-[11px] text-[var(--danger)]'} role="alert">
      {target.copy && failure?.error === 'missing' ? t('本机无副本，请从设置恢复') : error ? t('无法打开链接') : materialMessage(failure?.error)}
    </span>}
    {selection && <MaterialPreview selection={selection} onClose={closePreview} />}
  </>;
}

export function FileLabel({ m, stamp }: { m: DeliveryMaterial; stamp?: FileStamp | null | string }) {
  const local = m.kind !== 'link';
  const file = local ? materialName(m.kind, m.value) : m.name;
  const dir = local ? pathForDisplay(m.value).slice(0, -file.length).replace(/\/$/, '') || '/' : m.value;
  return <span className="block min-w-0 flex-1 space-y-0.5 text-left">
    <span className="block truncate text-[13px] font-semibold" title={m.name}>{file}</span>
    <bdi dir="rtl" className="block truncate text-left text-[11.5px] text-[var(--ink-secondary)]" title={m.value}><bdi dir="ltr">{dir}</bdi></bdi>
    <span className="block text-[11px] text-[var(--ink-muted)]">
      {typeof stamp === 'string' ? stamp : stamp ? deliveryTime(stamp.modified) + ' · ' + deliverySize(stamp.size)
        : stamp === null || !local || m.kind === 'folder' ? t('仅记引用') : t('读取中…')}
    </span>
  </span>;
}

export function DeliveryChoice({ projectId, m, stamp, grid, selected, kept, pick, keep }: {
  projectId: string; m: Material; stamp?: FileStamp | null | string; grid: boolean;
  selected: boolean; kept: boolean; pick: () => void; keep: () => void;
}) {
  const file = typeof stamp === 'object' && stamp;
  const open = m.kind === 'link' || m.kind === 'folder' || stamp === null;
  const label = (open ? t('打开') : t('预览')) + ' · ' + m.value;
  return <div className={'relative flex min-w-0 gap-3 rounded-[var(--radius-md)] border p-2.5 transition-colors ' +
    (grid ? 'flex-col' : 'flex-wrap items-center') +
    (selected ? ' border-[var(--accent)] bg-[var(--accent-soft)]' : ' border-[var(--hairline)] hover:border-[var(--hairline-strong)]')}>
    <div className={grid ? 'aspect-video w-full' : 'h-[62px] w-[96px] shrink-0 @max-[460px]:w-[62px]'}>
      <DeliveryPreview target={targetFor(projectId, m)} kind={open && m.kind !== 'link' ? 'folder' : m.kind} label={label}>
        <Thumbnail projectId={projectId} m={m} stamp={typeof stamp === 'string' ? undefined : stamp} />
      </DeliveryPreview>
    </div>
    <button type="button" role="checkbox" aria-label={t('定稿 · ') + m.name + ' · ' + m.value} aria-checked={selected} onClick={pick}
      className="flex min-w-0 flex-1 items-center gap-2 text-left"><Mark checked={selected} /><FileLabel m={m} stamp={stamp} /></button>
    <div className={'flex items-center gap-2 text-[11.5px] ' + (!grid ? '@max-[460px]:basis-full justify-end' : 'justify-between')}>
      {selected ? <>
        <span className="font-semibold text-[var(--accent-ink)]">{t('定稿')}</span>
        {file && <button type="button" role="checkbox" aria-checked={kept} aria-label={t('留存副本 · ') + m.value} onClick={keep} className="flex items-center gap-1">
          <Mark checked={kept} />{t('留存副本')}
        </button>}
      </> : <DeliveryPreview target={targetFor(projectId, m)} kind={open && m.kind !== 'link' ? 'folder' : m.kind} label={open ? t('打开') : t('预览')} />}
    </div>
  </div>;
}
