import { useMemo, useState, type ReactNode } from 'react';
import { CalendarClock, ChevronRight, ExternalLink, Plus, RefreshCw, X } from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { PageAction, PageActionButton, PageStatus } from '../components/PageHeaderSlots';
import {
  CURRENCIES,
  DUE_CATEGORY_LABEL,
  RATES_AS_OF,
  dueDaysLeft,
  dueGroup,
  dueRelative,
  dueStats,
  inRemindWindow,
  priceLabel,
  roundCny,
  type DueGroup,
} from '../domain/dueItems';
import type { DueItem } from '../domain/types';
import { desktopBridge } from '../platform/desktop';
import { useSandglassStore } from '../store/useSandglassStore';
import { shiftIso, weekdayShort } from '../utils/date';
import { useToday } from '../hooks/useToday';
import { Segmented } from '../components/Segmented';
import { DUE_COLOR } from './due/dueIcons';
import { DueDialog } from './due/DueDialog';
import { DueIcon, SettleButton } from './due/dueUi';
import { HowButton } from './review/DataCard';

import { t } from '../i18n';
const GROUPS: Array<{ key: DueGroup; label: string }> = [
  { key: 'overdue', label: t('已逾期') },
  { key: 'soon', label: t('7 天内') },
  { key: 'month', label: t('本月') },
  { key: 'later', label: t('以后') },
];
const RATE_TEXT = (['USD', 'HKD', 'EUR', 'GBP', 'JPY'] as const)
  .map((c) => t('1 {0}约 {1} 元', [CURRENCIES[c].label, CURRENCIES[c].toCny]))
  .join('、');

/** 到期事项（F8）：会员、订阅、还款、证件这类到某天前要处理的事。不属于项目，不进任务和评级 */
export function DueView() {
  const items = useSandglassStore((s) => s.dueItems);
  const restore = useSandglassStore((s) => s.restoreDueItem);
  const [editing, setEditing] = useState<string | null>(null);
  const [showEnded, setShowEnded] = useState(false);
  const today = useToday();
  const [scope, setScope] = useState<'all' | 'manual' | 'auto'>('all');
  const [day, setDay] = useState('');

  const active = useMemo(() => items.filter((i) => !i.endedAt).sort((a, b) => a.dueDate.localeCompare(b.dueDate)), [items]);
  const ended = useMemo(() => items.filter((i) => i.endedAt).sort((a, b) => b.endedAt!.localeCompare(a.endedAt!)), [items]);
  const stats = useMemo(() => dueStats(items, today), [items, today]);
  const manual = active.filter(i => !i.autoRenew && inRemindWindow(i, today));
  const auto = active.filter(i => i.autoRenew);
  const scoped = scope === 'manual' ? manual : scope === 'auto' ? auto : active;
  const dates = useMemo(() => Array.from({ length: 14 }, (_, i) => shiftIso(today, i)), [today]);
  const upcoming = new Map<string, DueItem[]>();
  for (const item of scoped) {
    if (item.dueDate < today || item.dueDate > dates[13]) continue;
    const bucket = upcoming.get(item.dueDate);
    if (bucket) bucket.push(item);
    else upcoming.set(item.dueDate, [item]);
  }
  const selected = upcoming.get(day);
  const visible = selected ?? scoped;
  const editingItem = editing && editing !== 'new' ? items.find((i) => i.id === editing) ?? null : null;
  const openNew = () => setEditing('new');

  return (
    <div className="flex flex-col gap-4">
      {active.length > 0 && <PageStatus>{t('{0} 项', [active.length])}</PageStatus>}
      <PageAction>
        <PageActionButton icon={Plus} label={t('新建到期事项')} onClick={openNew} />
      </PageAction>

      {items.length === 0 ? (
        <EmptyState icon={CalendarClock} center className="py-16">
          <p>{t('会员、订阅、还款、证件这类到某天前要处理的事，加进来，到期前提醒你')}</p>
          <button type="button" onClick={openNew} className="sg-link mt-2 inline-flex items-center gap-1">
            <Plus size={12} />
            {t('新建到期事项')}
          </button>
        </EmptyState>
      ) : (
        <>
          {active.some((i) => i.amount !== null) && (
            <div className="sg-l1 grid grid-cols-[1fr_1fr_1.2fr] divide-x divide-[var(--hairline)] py-3">
              <Stat
                label={t('每月固定')}
                how={t('每季的除以 3、每年的除以 12、每 N 天的按一个月 30.44 天折算，加起来；金额不固定的和不重复的不算。外币按 {0}的大概汇率折成人民币：{1}', [t(RATES_AS_OF), RATE_TEXT])}
                value={roundCny(stats.monthly)}
                sub={t('一年约 {0}', [roundCny(stats.yearly)])}
              />
              <Stat
                label={t('本月还要付')}
                value={roundCny(stats.monthCny)}
                sub={stats.monthCount === 0 ? t('这个月没有要付的了') : t('还有 {0} 笔{1}', [stats.monthCount, stats.variable ? `；${stats.variable} 笔金额不固定，没算进去` : ''])}
              />
              <CategoryShare share={stats.byCategory} />
            </div>
          )}

          {active.length > 0 && <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-3">
              <Segmented label={t('到期筛选')} value={scope} onChange={next => { setScope(next); setDay(''); }} options={[
                { key: 'all', label: t('全部 ') + active.length },
                { key: 'manual', label: t('待处理 ') + manual.length },
                { key: 'auto', label: t('自动续费 ') + auto.length },
              ]} />
              {selected ? <button type="button" className="sg-link flex items-center gap-1 text-xs" aria-label={t('清除日期筛选')} onClick={() => setDay('')}>
                {day.slice(5)} · {t('{0} 项', [selected.length])} <X size={12} aria-hidden />
              </button> : scope === 'manual' && <span className="text-xs text-[var(--ink-muted)]">{t('已到提醒期或已过期，需手动处理')}</span>}
              {upcoming.size > 0 && <span className="ml-auto text-[11.5px] text-[var(--ink-muted)]">{t('未来两周 · 点击有标记的日期筛选')}</span>}
            </div>
            {upcoming.size > 0 && <div className="sg-l1 grid grid-cols-[repeat(14,minmax(0,1fr))] gap-0.5 p-1.5" role="group" aria-label={t('未来两周的下次到期日')}>
              {dates.map(date => {
                const list = upcoming.get(date);
                const label = t('{0}月{1}日', [Number(date.slice(5, 7)), Number(date.slice(8))]);
                const on = date === day;
                return <button type="button" key={date} disabled={!list} aria-pressed={on}
                  aria-label={label + '，' + (list?.length ?? 0) + t(' 项到期')}
                  title={list ? list.map(i => i.title).join('、') : undefined} onClick={() => setDay(on ? '' : date)}
                  className="flex flex-col items-center gap-0.5 rounded-[var(--radius-md)] py-1 text-[11px] text-[var(--ink-muted)] hover:enabled:bg-[var(--bg-hover)] aria-pressed:bg-[var(--accent-soft)]"
                  style={on ? { boxShadow: 'inset 0 0 0 1px var(--accent)' } : undefined}>
                  <span className={date === today ? 'font-semibold text-[var(--accent-ink)]' : ''}>{date === today ? t('今天') : weekdayShort(date)}</span>
                  <span className={'font-mono-num text-[13px] ' + (list ? 'font-bold text-[var(--ink-primary)]' : '')}>
                    {date.endsWith('-01') ? Number(date.slice(5, 7)) + '/1' : Number(date.slice(8))}
                  </span>
                  <span aria-hidden className="flex h-2 items-center gap-0.5">
                    {list?.slice(0, 3).map(i => <i key={i.id} className="size-1.5 rounded-full" style={{ background: DUE_COLOR[i.category] }} />)}
                    {list && list.length > 3 && <Plus size={9}/>}
                  </span>
                </button>;
              })}
            </div>}
            {!visible.length && <p role="status" className="py-6 text-center text-sm text-[var(--ink-muted)]">
              {scope === 'manual' ? t('暂时没有需要手动处理的事项') : t('还没有开启自动续费的事项')}
            </p>}
          </div>}

          {GROUPS.map(({ key, label }) => {
            const list = visible.filter((i) => dueGroup(i, today) === key);
            if (list.length === 0) return null;
            return (
              <section key={key} aria-label={label}>
                <h2 className="mb-1.5 flex items-baseline gap-1.5 px-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
                  <span className={key === 'overdue' ? 'font-semibold text-[var(--danger)]' : undefined}>{label}</span>
                  <span className="font-mono-num">{list.length}</span>
                </h2>
                <div className="sg-l1 overflow-hidden">
                  {list.map((item, i) => (
                    <DueRow key={item.id} item={item} today={today} first={i === 0} onOpen={() => setEditing(item.id)} />
                  ))}
                </div>
              </section>
            );
          })}

          {ended.length > 0 && (
            <section aria-label={t('已结束')}>
              <button
                type="button"
                aria-expanded={showEnded}
                onClick={() => setShowEnded(!showEnded)}
                className="flex items-center gap-1 px-0.5 text-xs"
                style={{ color: 'var(--ink-muted)' }}
              >
                <ChevronRight size={12} className="transition-transform" style={{ transform: showEnded ? 'rotate(90deg)' : undefined }} />
                {t('已结束')}
                <span className="font-mono-num">{ended.length}</span>
              </button>
              {showEnded && (
                <div className="sg-l1 mt-1.5 overflow-hidden">
                  {ended.map((item, i) => (
                    <div key={item.id} className="flex items-center gap-3.5 px-4 py-2.5" style={{ borderTop: i ? '1px solid var(--hairline)' : undefined, color: 'var(--ink-muted)' }}>
                      <DueIcon category={item.category} />
                      <button type="button" onClick={() => setEditing(item.id)} className="min-w-0 flex-1 truncate text-left text-[13px] hover:text-[var(--accent-ink)]">
                        {item.title}
                      </button>
                      <span className="font-mono-num text-xs">{item.endedAt!.slice(5)} {t('结束')}</span>
                      <button type="button" onClick={() => restore(item.id)} className="sg-link shrink-0">{t('恢复')}</button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}

      <DueDialog open={editing !== null} item={editingItem} onClose={() => setEditing(null)} />
    </div>
  );
}

function Stat({ label, how, value, sub, children }: { label: string; how?: string; value?: string; sub?: string; children?: ReactNode }) {
  return (
    <section aria-label={label} className="min-w-0 px-4">
      <div className="flex items-center gap-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
        {label}
        {how && <HowButton label={label} how={how} />}
      </div>
      {value && (
        <div className="mt-1 flex items-baseline gap-1">
          <span className="text-[13px]" style={{ color: 'var(--ink-muted)' }}>{t('约')}</span>
          <span className="font-mono-num text-[22px] font-bold">{value}</span>
        </div>
      )}
      {sub && <div className="mt-0.5 text-[11.5px] leading-relaxed" style={{ color: 'var(--ink-muted)' }}>{sub}</div>}
      {children}
    </section>
  );
}

/** 分段、日期标记和事项图标共用类别色。 */
function CategoryShare({ share }: { share: Array<{ category: DueItem['category']; cny: number }> }) {
  const total = share.reduce((sum, s) => sum + s.cny, 0);
  if (!total) return <Stat label={t('按类别 · 每月')} sub={t('暂无固定周期的金额')} />;
  return (
    <Stat label={t('按类别 · 每月')}>
      <div aria-hidden="true" className="mb-2 mt-2.5 flex h-2 gap-0.5 overflow-hidden rounded-[var(--radius-bar)]">
        {share.map(s => <span key={s.category} style={{ width: `${(s.cny / total) * 100}%`, background: DUE_COLOR[s.category] }} />)}
      </div>
      <div className="grid grid-cols-2 gap-x-3.5 gap-y-0.5 text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
        {share.map(s => (
          <span key={s.category} className="flex min-w-0 items-center gap-1.5">
            <i className="h-[7px] w-[7px] shrink-0 rounded-[var(--radius-dot)]" style={{ background: DUE_COLOR[s.category] }} />
            {DUE_CATEGORY_LABEL[s.category]}
            <b className="font-mono-num ml-auto font-semibold" style={{ color: 'var(--ink-primary)' }}>{roundCny(s.cny)}</b>
          </span>
        ))}
      </div>
    </Stat>
  );
}

function DueRow({ item, today, first, onOpen }: { item: DueItem; today: string; first: boolean; onOpen: () => void }) {
  const left = dueDaysLeft(item, today);
  const price = priceLabel(item);
  const urgent = inRemindWindow(item, today);
  return (
    <div
      className="group grid grid-cols-[26px_minmax(0,1fr)_112px_120px_88px] items-center gap-3.5 px-4 py-2.5 hover:bg-[var(--bg-hover)]"
      style={{ borderTop: first ? undefined : '1px solid var(--hairline)' }}
    >
      <DueIcon category={item.category} />
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-1">
          <button type="button" onClick={onOpen} className="truncate text-left text-[13px] font-semibold hover:text-[var(--accent-ink)]">
            {item.title}
          </button>
          {item.url && (
            <button
              type="button"
              onClick={() => void desktopBridge.openExternal(item.url)}
              aria-label={t('打开「{0}」的续费或管理页', [item.title])}
              title={item.url}
              className="shrink-0 rounded-[var(--radius-sm)] p-0.5 hover:bg-[var(--bg-surface)]"
              style={{ color: 'var(--ink-muted)' }}
            >
              <ExternalLink size={11} />
            </button>
          )}
        </div>
        <div className="truncate text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
          {DUE_CATEGORY_LABEL[item.category]}
          {item.note && ` · ${item.note}`}
        </div>
      </div>
      <div className="text-right text-xs">
        {price ? <span className="font-mono-num">{price}</span> : item.cycle !== 'none' && <span style={{ color: 'var(--ink-muted)' }}>{t('金额不固定')}</span>}
      </div>
      <div className="flex flex-col items-end text-xs leading-snug">
        <span className="font-mono-num">{item.dueDate.slice(5)} {weekdayShort(item.dueDate)}</span>
        <span className="text-[11.5px]" style={left < 0 ? { color: 'var(--danger)', fontWeight: 600 } : { color: 'var(--ink-muted)' }}>{dueRelative(left)}</span>
      </div>
      <div className="flex justify-end">
        {item.autoRenew ? (
          <span className="flex items-center gap-1 text-[11.5px] text-[var(--ink-muted)]"><RefreshCw size={11} />{t('自动续费')}</span>
        ) : (
          <span className={urgent ? undefined : 'opacity-0 focus-within:opacity-100 group-hover:opacity-100'}>
            <SettleButton item={item} />
          </span>
        )}
      </div>
    </div>
  );
}
