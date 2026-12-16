import { useCallback, useState } from 'react';
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react';
import { Select } from '../../components/Select';
import { SlideLayout, WordLayout } from './OfficeLayout';
import type { MaterialTarget, Preview } from '../../platform/materials';
import { t } from '../../i18n';

type Office = Extract<Preview, { kind: 'document' | 'table' }>;
const PER_PAGE = 40;

function Turn({ current, count, change }: { current: number; count: number; change: (page: number) => void }) {
  return <div className="flex shrink-0 items-center gap-1">
    <button type="button" className="sg-menu-item" aria-label={t('上一页')} disabled={!current} onClick={() => change(current - 1)}><ChevronLeft size={14} /></button>
    <span aria-live="polite" className="font-mono-num">{current + 1} / {count}</span>
    <button type="button" className="sg-menu-item" aria-label={t('下一页')} disabled={current + 1 >= count} onClick={() => change(current + 1)}><ChevronRight size={14} /></button>
  </div>;
}

function Grid({ rows, name }: { rows: [number, string[]][]; name: string }) {
  const [page, change] = useState(0);
  const cols = Array.from({ length: Math.max(0, ...rows.map(([, cells]) => cells.length)) }, (_, i) =>
    (i < 26 ? '' : 'A') + String.fromCharCode(65 + i % 26));
  if (!rows.length) return <p className="m-auto p-5">{t('当前范围内没有可显示的数据')}</p>;
  return <>
    <div key={page} className="min-h-0 flex-1 select-text overflow-auto">
      <table className="w-full border-separate border-spacing-0 text-left text-xs leading-relaxed" aria-label={name}>
        <thead className="sticky top-0 z-10 bg-[var(--bg-elevated)] text-center">
          <tr><th scope="col" aria-label={t('行号')} />{cols.map(c => <th scope="col" key={c} className="px-3 py-1.5 font-medium">{c}</th>)}</tr>
        </thead>
        <tbody>{rows.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map(([n, cells], i) => <tr key={i} className="hover:bg-[var(--bg-hover)]">
          <th scope="row" className="font-mono-num sticky left-0 bg-[var(--bg-elevated)] px-2 text-right font-normal text-[var(--ink-muted)]">{n}</th>
          {cols.map((c, j) => <td key={c} className="min-w-24 max-w-80 border-r border-b border-[var(--hairline)] px-3 py-1.5 align-top break-all whitespace-pre-wrap">{cells[j]}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    {rows.length > PER_PAGE && <div className="flex justify-center border-t border-[var(--hairline)] py-1 text-xs">
      <Turn current={page} count={Math.ceil(rows.length / PER_PAGE)} change={change} />
    </div>}
  </>;
}

function DocumentPreview({ preview, target }: { preview: Extract<Office, { kind: 'document' }>; target: MaterialTarget }) {
  const { slides, pages, revision, truncated } = preview;
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [text, setText] = useState(false);
  const [error, setError] = useState('');
  const fail = useCallback((reason?: unknown) => {
    setError(reason === 'changed' ? t('文件已变化，当前为打开时的文字，请重新预览') : t('排版暂不可用，已显示文字'));
  }, []);
  const showText = text || !!error || truncated;
  const layout = { target, revision, zoom, fail };
  return <>
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--hairline)] px-4 py-1.5 text-xs">
      {slides && <Turn current={index} count={pages.length} change={setIndex} />}
      {truncated || error ?
        <span role="status" className="text-[var(--warning)]">{truncated ? t('已达到预览上限，仅显示部分文字') : error}</span> :
        <div className="flex gap-1" role="group" aria-label={t('阅读模式')}>
          <button type="button" className="sg-menu-item" aria-pressed={!text} data-active={!text || undefined} onClick={() => setText(false)}>{t('排版')}</button>
          <button type="button" className="sg-menu-item" aria-pressed={text} data-active={text || undefined} onClick={() => setText(true)}>{t('纯文本')}</button>
        </div>}
      {!showText && <div className="ml-auto flex items-center gap-1">
        <button type="button" className="sg-menu-item" aria-label={t('缩小')} disabled={zoom <= 0.5} onClick={() => setZoom(zoom - 0.25)}><Minus size={14} /></button>
        <button type="button" className="sg-link font-mono-num" title={t('适应窗口')} onClick={() => setZoom(1)}>{zoom * 100}%</button>
        <button type="button" className="sg-menu-item" aria-label={t('放大')} disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.25)}><Plus size={14} /></button>
      </div>}
    </div>
    {showText ? <div key={index} className="min-h-0 flex-1 select-text overflow-auto px-6 py-5">
      {pages[index].length ? pages[index].map((line, i) =>
        <p key={i} className={'mb-3 leading-relaxed break-words whitespace-pre-wrap ' + (slides && i === 0 ? 'text-lg font-semibold' : 'text-sm')}>{line}</p>) :
        <p className="text-sm text-[var(--ink-muted)]">{t('没有提取到文字，可在原应用中查看图片或图形')}</p>}
    </div> : slides ? <SlideLayout {...layout} page={index} count={pages.length} /> : <WordLayout {...layout} />}
  </>;
}

export function OfficePreview({ preview, target }: { preview: Office; target: MaterialTarget }) {
  const [index, setIndex] = useState(0);
  if (preview.kind === 'document') return <DocumentPreview key={preview.revision} preview={preview} target={target} />;
  return <>
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--hairline)] px-4 py-2 text-xs">
      {preview.sheets.length === 1 ? <span className="max-w-full truncate font-medium">{preview.sheets[0].name}</span> :
        <Select variant="pill" ariaLabel={t('工作表')} value={String(index)}
          options={preview.sheets.map((s, i) => ({ value: String(i), label: s.name }))}
          onChange={v => setIndex(Number(v))} />}
      <span className="text-[var(--ink-muted)]">{t('只读数据 · 不重新计算公式')}</span>
      {preview.truncated && <span role="status" className="text-[var(--warning)]">{t('已达到预览上限，仅显示部分内容')}</span>}
    </div>
    <Grid key={index} {...preview.sheets[index]} />
  </>;
}
