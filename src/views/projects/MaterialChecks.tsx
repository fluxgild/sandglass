import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, RefreshCw, X } from 'lucide-react';
import { Dialog } from '../../components/Dialog';
import { DeliveryPreview } from '../../components/DeliveryMaterial';
import { Segmented } from '../../components/Segmented';
import { isTauriRuntime } from '../../data/repository';
import { deliverySize, deliveryTime } from '../../domain/delivery';
import type { LocalResource, Project } from '../../domain/types';
import { checkBinding, remember, type Check } from '../../platform/materialChecks';
import { useSandglassStore } from '../../store/useSandglassStore';
import { relocateLocalResource } from './shared';
import { t } from '../../i18n';

type Entry = { project: Project; item: LocalResource; result: Check };

function CheckRow({ entry, refresh }: { entry: Entry; refresh: () => void }) {
  const { project, item, result } = entry;
  const current = result.current;
  const before = result.previous && deliveryTime(result.previous.modified) + ' · ' + deliverySize(result.previous.size);
  const after = current?.stamp && deliveryTime(current.stamp.modified) + ' · ' + deliverySize(current.stamp.size);
  const cards = project.deliverables.filter(d => d.materialRefs.some(r => r.id === item.id));
  const needsLocation = result.status === 'missing' || result.status === 'changed';
  const acknowledge = () => {
    if (!current) return;
    if (remember(project.id, item.id, current)) refresh();
    else useSandglassStore.getState().showToast(t('无法保存本机比对基准'));
  };
  return <li className="flex flex-wrap items-start gap-x-3 gap-y-1 border-b border-[var(--hairline)] py-3 text-xs">
    {result.status === 'ok' ? <CheckCircle2 size={15} className="mt-0.5 text-[var(--success)]" /> :
      <AlertCircle size={15} className="mt-0.5 text-[var(--warning)]" />}
    <div className="min-w-0 flex-1 space-y-1">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <strong className="break-all text-sm">{item.label}</strong>
        <span className={result.status === 'ok' ? 'text-[var(--ink-muted)]' : 'text-[var(--warning)]'}>{result.label}</span>
      </div>
      <p className="break-words">{project.title}{cards.length > 0 && ' · ' + cards.map(c => c.title).join('、')}</p>
      <p className="select-text break-all text-[var(--ink-muted)]">{item.path}</p>
      {before && after && <p className="font-mono-num flex flex-wrap gap-x-1 text-[var(--ink-muted)]">
        {before !== after && <span>{before} →</span>}<span>{after}</span>
      </p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {(result.status === 'ok' || current) && <DeliveryPreview label={result.folder ? t('打开目录') : t('预览原件')}
          kind={result.folder ? 'folder' : item.kind} target={{ projectId: project.id, id: item.id, root: item.path, relative: '' }} />}
        {current && <button type="button" className="sg-link" onClick={acknowledge}>{t('以此版为基准')}</button>}
        {needsLocation && <>
          <button type="button" className="sg-link" onClick={() => void relocateLocalResource(project.id, item, true)}>
            {item.kind === 'path' ? t('重新选择文件') : t('重新定位')}</button>
          {item.kind === 'path' && <button type="button" className="sg-link"
            onClick={() => void relocateLocalResource(project.id, { ...item, kind: 'folder' }, true)}>{t('重新选择文件夹')}</button>}
        </>}
      </div>
    </div>
  </li>;
}

export function MaterialChecks({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const projects = useSandglassStore(s => s.projects);
  const [scope, setScope] = useState<'project' | 'all'>('project');
  const [issuesOnly, setIssuesOnly] = useState(true);
  const [limit, setLimit] = useState(40);
  const [attempt, setAttempt] = useState(0);
  const [rows, setRows] = useState<Entry[]>([]);
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(true);
  const close = useRef<HTMLButtonElement>(null);
  const refresh = () => setAttempt(n => n + 1);
  useEffect(() => { close.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let running = false;
    let queued = false;
    async function check() {
      if (document.hidden || signal.aborted) return;
      if (running) { queued = true; return; }
      if (!isTauriRuntime()) { setNotice(t('请在流沙桌面端检查本地资料')); setPending(false); return; }
      running = true;
      queued = false;
      setPending(true);
      setNotice('');
      const items = projects.filter(p => scope === 'all' || p.id === projectId)
        .flatMap(project => project.localPaths.map(item => ({ project, item })));
      try {
        await useSandglassStore.getState().flushPersist(true);
        const entries: Entry[] = [];
        // 限制并发。离开弹窗后不再排入新文件，也不写入过期结果。
        for (let i = 0; i < items.length && !signal.aborted; i += 2) {
          const batch = await Promise.all(items.slice(i, i + 2).map(async ({ project, item }) =>
            ({ project, item, result: await checkBinding(project, item, signal) })));
          entries.push(...batch);
          if (!signal.aborted && entries.length % 20 === 0) setRows([...entries]);
        }
        if (!signal.aborted) setRows(entries);
      } catch {
        if (!signal.aborted) setNotice(t('绑定还没有保存，请重试'));
      } finally {
        running = false;
        if (queued && !signal.aborted && !document.hidden) void check();
        else if (!signal.aborted) setPending(false);
      }
    }
    setRows([]);
    setLimit(40);
    void check();
    let timer: number;
    function resume() {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void check(), 300);
    }
    window.addEventListener('focus', resume);
    return () => { controller.abort(); window.clearTimeout(timer); window.removeEventListener('focus', resume); };
  }, [scope, projectId, projects, attempt]);

  const issues = rows.filter(r => r.result.status !== 'ok');
  const shown = issuesOnly ? issues : rows;
  return createPortal(<Dialog open containFocus size="lg" ariaLabel={t('检查本地资料')} onClose={onClose}>
    <div className="flex items-center justify-between gap-2 px-5 pt-4">
      <h3 className="text-base font-semibold">{t('检查本地资料')}</h3>
      <button ref={close} type="button" className="sg-menu-item" aria-label={t('关闭资料检查')} onClick={onClose}><X size={16} /></button>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
      <Segmented label={t('检查范围')} value={scope} onChange={setScope}
        options={[{ key: 'project', label: t('本项目') }, { key: 'all', label: t('全部项目') }]} />
      <button type="button" className="sg-link inline-flex items-center gap-1 text-xs" disabled={pending} onClick={refresh}>
        <RefreshCw size={13} className={pending ? 'motion-safe:animate-spin' : ''} />{t('重新检查')}</button>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--hairline)] px-5 py-2 text-xs">
      <span role="status">{notice || (pending ? t('正在检查…') : t('已检查 {0} 项', [rows.length]))}{!notice && t(' · {0} 项需留意', [issues.length])}</span>
      {!!rows.length && <button type="button" className="sg-link" onClick={() => { setLimit(40); setIssuesOnly(v => !v); }}>{issuesOnly ? t('查看全部') : t('只看需留意')}</button>}
    </div>
    <ul key={scope + issuesOnly} className="min-h-0 overflow-y-auto px-5">
      {!notice && !pending && !shown.length && <li className="py-6 text-center text-sm text-[var(--ink-muted)]">
        {rows.length ? t('没有发现异常，可查看全部核对结果') : t('还没有绑定本地文件或目录')}</li>}
      {shown.slice(0, limit).map(entry => <CheckRow key={JSON.stringify([entry.project.id, entry.item.id, entry.item.path])} entry={entry} refresh={refresh} />)}
      {shown.length > limit && <li><button type="button" className="sg-link py-2 text-xs" onClick={() => setLimit(n => n + 40)}>{t('展开更多（余 {0} 项）', [shown.length - limit])}</button></li>}
    </ul>
    <p className="px-5 py-4 text-xs leading-relaxed text-[var(--ink-muted)]">{t('首次检查会在本机记下比对基准。8 MB 以内核对内容，更大的文件只看大小和时间。目录只查能否访问。切回窗口会重新检查，不改变验收记录。')}</p>
  </Dialog>, document.body);
}
