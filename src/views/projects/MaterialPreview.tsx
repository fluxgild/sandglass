import { fileManager } from '../../platform/system';
import { pathForDisplay } from '../../domain/localPath';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Download, ExternalLink, FolderOpen, Minus, Plus, X } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import { Dialog } from '../../components/Dialog';
import { inspectMaterial, loadMaterialImage, materialMessage, type MaterialTarget, type Preview } from '../../platform/materials';
import { DeliveryVerification } from '../../components/DeliveryVerification';
import { useSandglassStore } from '../../store/useSandglassStore';
import { MaterialVideo } from './MaterialVideo';
import { OfficePreview } from './OfficePreview';

import { t } from '../../i18n';
function MaterialImage({ target, format, name }: { target: MaterialTarget; format: string; name: string }) {
  const [page, setPage] = useState(1);
  const [image, setImage] = useState<{ url: string; page: number; pages: number }>();
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    let url: string | undefined;
    loadMaterialImage(target, format, page).then(result => {
      if (!active) return;
      url = URL.createObjectURL(result.blob);
      setImage({ url, page, pages: result.pages });
    }).catch(err => { if (active) setError(target.copy && err === 'tooLarge' ? t('图片超过 24 MB，可另存副本后查看') : materialMessage(err)); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [format, page, target, attempt]);

  const loading = !error && image?.page !== page;
  const turn = (n: number) => { setError(''); setPage(n); };
  return <>
    <div key={page} className="flex min-h-0 flex-1 overflow-auto bg-[var(--badge-bg)]">
      {error ? <p className="m-auto p-5" role="alert">{error}
        <button type="button" className="sg-link ml-2" onClick={() => { setError(''); setImage(undefined); setAttempt(n => n + 1); }}>{t('重试')}</button>
      </p> : loading ? <p className="m-auto" role="status">{t('正在读取…')}</p> :
        <img src={image?.url} alt={name} className="m-auto max-w-none shrink-0 object-contain" draggable={false}
          style={{ width: zoom * 100 + '%', height: zoom * 100 + '%' }} onError={() => setError(t('无法显示图片'))} />}
    </div>
    <div className="flex items-center justify-center gap-2 border-t border-[var(--hairline)] py-1.5 text-xs">
      {format === 'pdf' && <>
        <button type="button" aria-label={t('上一页')} className="sg-menu-item" disabled={loading || page <= 1} onClick={() => turn(page - 1)}><ChevronLeft size={14}/></button>
        <span className="font-mono-num" aria-live="polite">{page} / {image?.pages ?? '…'}</span>
        <button type="button" aria-label={t('下一页')} className="sg-menu-item mr-4" disabled={loading || page >= (image?.pages ?? 1)} onClick={() => turn(page + 1)}><ChevronRight size={14}/></button>
      </>}
      <button type="button" className="sg-menu-item" aria-label={t('缩小')} disabled={zoom <= 1} onClick={() => setZoom(zoom - 0.5)}><Minus size={14}/></button>
      <button type="button" className="sg-link font-mono-num" title={t('适应窗口')} onClick={() => setZoom(1)}>{zoom * 100}%</button>
      <button type="button" className="sg-menu-item" aria-label={t('放大')} disabled={zoom >= 4} onClick={() => setZoom(zoom + 0.5)}><Plus size={14}/></button>
    </div>
  </>;
}

function PreviewBody({ preview, target, name }: { preview: Preview; target: MaterialTarget; name: string }) {
  if (preview.kind === 'video') return <MaterialVideo token={preview.token} />;
  if (preview.kind === 'document' || preview.kind === 'table') return <OfficePreview preview={preview} target={target} />;
  if (preview.kind === 'file') {
    if (preview.format === 'officeInvalid' || preview.format === 'officeLimit') {
      return <p className="m-auto p-5">{preview.format === 'officeLimit' ? t('文件超过 24 MB 或展开内容过大') : t('无法读取文档，可能已加密或格式不受支持')}，{target.copy ? t('可另存副本后查看') : t('请用默认应用打开')}</p>;
    }
    if (preview.format === 'unsupported') return <p className="m-auto p-5">{target.copy ? t('暂不支持预览此格式，可另存副本后查看') : materialMessage('unsupported')}</p>;
    return <MaterialImage format={preview.format} target={target} name={name} />;
  }
  const markdown = /\.(md|markdown)$/i.test(name) && preview.text.length <= 32768;
  return <div className="min-h-0 flex-1 select-text overflow-auto px-6 py-5">
    {markdown ? <div className="sg-prose">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]} skipHtml
        components={{ a: ({ children }) => <span>{children}</span>, img: ({ alt }) => <span>{alt}</span>,
          input: ({ checked }) => <span>{checked ? '[x] ' : '[ ] '}</span> }}>{preview.text}</ReactMarkdown>
    </div> : <pre className="font-mono text-[12.5px] leading-relaxed">{preview.text}</pre>}
    {preview.truncated && <p className="mt-3 text-xs text-[var(--ink-muted)]">{t('仅显示前 128 KB，')}{target.copy ? t('可另存副本查看全文') : t('查看全文请用默认应用打开')}</p>}
  </div>;
}

function LatestDelivery({ target }: { target: MaterialTarget }) {
  const project = useSandglassStore(s => s.projects.find(p => p.id === target.projectId));
  let latest;
  for (const card of project?.deliverables ?? []) {
    for (const receipt of card.records ?? []) {
      const material = receipt.materials.find(m => m.id === target.id && m.value === target.root);
      if (material && (!latest || (receipt.confirmedAt ?? 0) > (latest.receipt.confirmedAt ?? 0))) latest = { receipt, material };
    }
  }
  if (!latest) return null;
  return <div className="flex flex-wrap items-center gap-2 border-b border-[var(--hairline)] px-4 py-2 text-xs">
    <span className="truncate">{t('最近交付 ·')} {latest.receipt.title}</span>
    <DeliveryVerification key={latest.receipt.id} projectId={target.projectId} receipt={latest.receipt.id} material={latest.material} />
  </div>;
}

export function MaterialPreview({ selection, onClose }: {
  selection: { target: MaterialTarget; preview: Preview }; onClose: () => void;
}) {
  const { target, preview } = selection;
  const name = (target.relative || pathForDisplay(target.root)).split('/').pop()!;
  const close = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState('');
  useEffect(() => { close.current?.focus({ preventScroll: true }); }, []);
  const external = (action: 'open' | 'reveal' | 'saveCopy') => {
    setError('');
    void inspectMaterial(target, action).catch(err => setError(materialMessage(err)));
  };
  return createPortal(<Dialog open size="xl" containFocus ariaLabel={t('预览 ') + name} onClose={onClose}>
    <div className="flex items-center gap-2 border-b border-[var(--hairline)] px-4 py-2">
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-sm font-semibold">{target.copy ? t('交付副本 · ') : target.receipt ? t('当前原件 · ') : ''}{name}</h3>
        <p className="truncate text-[11px] text-[var(--ink-muted)]">{target.copy ? t('流沙留存 · 已核对内容摘要') : target.relative ? `${pathForDisplay(target.root)}/${target.relative}` : target.root}</p>
      </div>
      <button type="button" className="sg-menu-item shrink-0" title={t('在{0}中显示', [fileManager])} aria-label={t('在{0}中显示', [fileManager])} onClick={() => external('reveal')}><FolderOpen size={14}/></button>
      {target.copy ? <button type="button" className="sg-menu-item shrink-0" onClick={() => external('saveCopy')}><Download size={14}/>{t('另存副本')}</button> : <button type="button" className="sg-menu-item shrink-0" onClick={() => external('open')}><ExternalLink size={14}/>{t('用默认应用打开')}</button>}
      <button type="button" ref={close} className="sg-menu-item shrink-0" aria-label={t('关闭预览')} onClick={onClose}><X size={15}/></button>
    </div>
    {error && <p role="alert" className="px-4 py-2 text-xs text-[var(--danger)]">{error}</p>}
    {!target.receipt && !target.relative && <LatestDelivery target={target} />}
    <PreviewBody target={target} preview={preview} name={name} />
  </Dialog>, document.body);
}
