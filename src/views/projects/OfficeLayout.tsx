import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { loadOfficeLayout, type MaterialTarget } from '../../platform/materials';

type LayoutProps = { target: MaterialTarget; revision: string; zoom: number; fail: (reason?: unknown) => void };
const loading = <p className="m-auto p-5 text-xs text-[var(--ink-muted)]" role="status">{t('正在还原排版…')}</p>;

// 仅允许父窗口放入已生成的节点。文档无脚本、无网络、无表单或导航入口。
const frameHtml = `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<style>html,body{margin:0;overflow:hidden}body{color:#111;color-scheme:light}section.docx{margin:0 auto 16px;background:white}section.docx:last-child{margin-bottom:0}</style><body></body>`;

export function WordLayout({ target, revision, zoom, fail }: LayoutProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [doc, setDoc] = useState<Document>();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ready) return;
    const timer = window.setTimeout(fail, 12000);
    return () => clearTimeout(timer);
  }, [ready, fail]);
  useEffect(() => {
    const element = frame.current;
    if (!doc || !element) return;
    let live = true;
    let observer: ResizeObserver | undefined;
    let raf = 0;
    const root = doc.createElement('div');
    void (async () => {
      const [bytes, { parseAsync, renderDocument }] = await Promise.all([loadOfficeLayout(target, revision), import('docx-preview')]);
      if (!live) return;
      const options = {
        renderAltChunks: false, renderComments: false, ignoreFonts: true, inWrapper: false,
        useBase64URL: true, ignoreLastRenderedPageBreak: false,
      };
      const word = await parseAsync(bytes, options);
      if (!live) return;
      // 页眉和页脚每页重绘。按文档内的实际图片路径合并解压与转码，不能跨文档复用关系 ID。
      const images = new Map<string, Promise<string | null>>();
      const readImage = word.loadDocumentImage.bind(word);
      word.loadDocumentImage = (id: string, part: unknown) => {
        const path = word.getPathById(part ?? word.documentPart, id);
        if (!path || !live) return Promise.resolve(null);
        if (!images.has(path)) images.set(path, readImage(id, part));
        return images.get(path);
      };
      const nodes = await renderDocument(word, options);
      if (!live) return;
      for (const node of nodes) root.appendChild(node);
      root.querySelectorAll('a').forEach(link => link.removeAttribute('href'));
      const pages = Array.from(root.querySelectorAll<HTMLElement>('section.docx'));
      if (!pages.length) return fail();
      for (const page of pages) {
        if (!page.style.width) page.style.width = '612pt';
        if (!page.style.minHeight && !page.style.height) page.style.minHeight = '792pt';
        if (!page.style.paddingLeft && !page.style.paddingTop) page.style.padding = '36pt';
      }
      doc.body.replaceChildren(root);
      const width = Math.max(...pages.map(page => page.offsetWidth));
      if (!width) return fail();
      root.style.width = width + 'px';
      const fit = () => {
        if (!element.clientWidth) return;
        root.style.zoom = String(element.clientWidth / width);
        const height = Math.ceil(root.getBoundingClientRect().height);
        if (height && height !== element.offsetHeight) element.style.height = height + 'px';
      };
      fit();
      observer = new ResizeObserver(() => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(fit);
      });
      observer.observe(element);
      observer.observe(root);
      setReady(true);
    })().catch(err => { if (live) fail(err); });
    return () => {
      live = false;
      observer?.disconnect();
      cancelAnimationFrame(raf);
      root.remove();
    };
  }, [doc, target, revision, fail]);

  return <div className="min-h-0 flex-1 overflow-auto bg-[var(--badge-bg)] p-3">
    {!ready && loading}
    <iframe ref={frame} sandbox="allow-same-origin" srcDoc={frameHtml} title={t('Word 排版预览')} tabIndex={-1}
      onLoad={e => e.currentTarget.contentDocument ? setDoc(e.currentTarget.contentDocument) : fail()}
      className="pointer-events-none block border-0" style={{ width: zoom * 100 + '%', visibility: ready ? 'visible' : 'hidden' }} />
  </div>;
}

export function SlideLayout({ target, revision, zoom, fail, page, count }: LayoutProps & { page: number; count: number }) {
  const [worker, setWorker] = useState<Worker>();
  useEffect(() => {
    let live = true;
    let task: Worker | undefined;
    void Promise.all([loadOfficeLayout(target, revision), import('./pptx.worker?worker&inline')])
      .then(([bytes, { default: SlideWorker }]) => {
        if (!live) return;
        task = new SlideWorker();
        task.onerror = fail;
        task.postMessage(bytes, [bytes]);
        setWorker(task);
      }).catch(err => { if (live) fail(err); });
    return () => { live = false; task?.terminate(); };
  }, [target, revision, fail]);

  // 连续往返翻页时，上一轮的 URL 已回收，不能按页码复用旧图片。
  return worker ? <SlideImage key={page} {...{ worker, page, count, zoom, fail }} /> : loading;
}

function SlideImage({ worker, page, count, zoom, fail }: {
  worker: Worker; page: number; count: number; zoom: number; fail: () => void;
}) {
  const [image, setImage] = useState<string>();
  useEffect(() => {
    let url: string | undefined;
    const timer = window.setTimeout(fail, 12000);
    worker.onmessage = ({ data }) => {
      if (data.page !== page || url) return;
      clearTimeout(timer);
      if (!data.image || data.count !== count) return fail();
      url = URL.createObjectURL(data.image);
      setImage(url);
    };
    worker.postMessage(page);
    return () => {
      worker.onmessage = null;
      clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
    };
  }, [worker, page, count, fail]);

  return <div className="flex min-h-0 flex-1 overflow-auto bg-[var(--badge-bg)] p-3">
    {!image ? loading :
      <img src={image} alt={t('幻灯片第 {0} 页', [page + 1])} draggable={false} onError={fail}
        className="m-auto max-w-none shrink-0 object-contain" style={{ width: zoom * 100 + '%', height: zoom * 100 + '%' }} />}
  </div>;
}
