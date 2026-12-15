import { ChevronDown, LocateFixed, Maximize, Minus, Plus, Search, X } from 'lucide-react';
import { Segmented } from '../../../components/Segmented';
import { Select } from '../../../components/Select';
import type { MapFilter, MapLayout } from '../../../domain/panorama';
import { isImeKey } from '../../../utils/ime';

import { t } from '../../../i18n';
const layouts: { key: MapLayout; label: string }[] = [
  { key: 'down', label: t('向下导图') }, { key: 'side', label: t('侧向树') },
  { key: 'outline', label: t('大纲') }, { key: 'across', label: t('横排') },
];

export function MapTools({ layout, setLayout, filter, setFilter, query, setQuery, jump, current, level, ready, showReady, focusTools }: {
  focusTools?: React.ReactNode;
  layout: MapLayout; setLayout: (v: MapLayout) => void;
  filter: MapFilter; setFilter: (v: MapFilter) => void;
  query: string; setQuery: (v: string) => void; jump: () => void;
  current?: () => void; level: (n: string) => void;
  ready: number; showReady: (trigger: HTMLButtonElement) => void;
}) {
  return <div className="sg-map-tools" role="group" aria-label={t('全景工具栏')}>
    <div className="sg-map-wide">
      <Segmented label={t('全景排布')} value={layout} onChange={setLayout} options={layouts} />
    </div>
    <div className="sg-map-narrow">
      <Select variant="ghost" ariaLabel={t('全景排布')} options={layouts.map(l => ({ value: l.key, label: l.label }))}
        value={layout} onChange={setLayout} />
    </div>
    {focusTools ?? <>
    <button type="button" disabled={!current} className="sg-map-icon" onClick={current} aria-label={t('定位当前阶段')} title={t('定位当前阶段')}>
      <LocateFixed size={14}/><span className="sg-map-wide">{t('当前阶段')}</span>
    </button>
    <Select ariaLabel={t('展开层级')} variant="ghost" value="" display={t('展开')} onChange={level} options={[
      { value: 'phase', label: t('只看阶段') }, { value: 'group', label: t('展开到交付物') },
      { value: 'all', label: t('展开到材料和任务') }, { value: 'default', label: t('恢复默认展开') },
    ]} />
    <Select<MapFilter> ariaLabel={t('筛选全景')} variant="ghost" value={filter} onChange={setFilter} options={[
      { value: 'all', label: '全部' }, { value: 'review', label: '待验收' },
      { value: 'waiting', label: t('在等的任务') }, { value: 'blocked', label: t('受阻任务') }, { value: 'impact', label: t('有任务在等') },
    ]} />
    <div className="ml-auto flex h-7 min-w-28 flex-1 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--field-border)] bg-[var(--bg-field)] px-2 focus-within:border-[var(--accent)]" style={{ maxWidth: 222 }}>
      <Search size={13} className="shrink-0 text-[var(--ink-muted)]"/>
      <input type="search" className="sg-field-hint sg-bare min-w-0 flex-1 appearance-none bg-transparent text-xs outline-none [&::-webkit-search-cancel-button]:appearance-none"
        aria-label={t('查找全景')} placeholder={t('查找阶段、交付物、任务或材料')} value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => {
          if (isImeKey(e.nativeEvent)) return;
          if (e.key === 'Enter') { e.preventDefault(); jump(); }
          if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); }
        }}/>
      {query && <button type="button" onClick={() => setQuery('')} aria-label={t('清除查找')}><X size={12}/></button>}
    </div>
    </>}
    {!!ready && <button type="button" className="sg-map-icon bg-[var(--accent-soft)] font-semibold text-[var(--accent-ink)]" onClick={e => showReady(e.currentTarget)}>
      {t('现在可继续 {0} 项', [ready])} <ChevronDown size={12}/></button>}
  </div>;
}

export function MapFoot({ zoom, scale, fit, branches, total }: {
  zoom: number; scale: (level: number) => void; fit: () => void;
  branches: number; total: number;
}) {
  return <div className="sg-map-foot">
    <span className="sg-map-count text-[11px] text-[var(--ink-muted)]">{t('展开 {0} / {1} 个阶段', [branches, total])}</span>
    <div className="ml-auto flex items-center gap-1">
      <button type="button" className="sg-map-icon" aria-label={t('缩小全景')} disabled={zoom <= 0.35} onClick={() => scale(zoom - 0.1)}><Minus size={14}/></button>
      <button type="button" className="sg-map-icon font-mono-num" title={t('恢复原始大小')} onClick={() => scale(1)}>{Math.round(zoom * 100)}%</button>
      <button type="button" className="sg-map-icon" aria-label={t('放大全景')} disabled={zoom >= 2} onClick={() => scale(zoom + 0.1)}><Plus size={14}/></button>
      <button type="button" className="sg-map-icon" aria-label={t('适应窗口')} title={t('适应窗口')} onClick={fit}><Maximize size={13}/></button>
    </div>
  </div>;
}
