import { useState } from 'react';
import { Archive, RotateCcw, Trash2, X } from 'lucide-react';
import { DateField } from '../../components/DateField';
import { Dialog } from '../../components/Dialog';
import { Segmented } from '../../components/Segmented';
import { Select } from '../../components/Select';
import { CURRENCIES, DUE_CATEGORIES, DUE_CYCLES, defaultRemindDays, formatMoney, parseDueAmount } from '../../domain/dueItems';
import { externalUrl, LINK_HINT } from '../../domain/deliverables';
import type { Currency, DueCategory, DueItem } from '../../domain/types';
import type { DueInput } from '../../store/types';
import { useSandglassStore } from '../../store/useSandglassStore';
import { todayIso } from '../../utils/date';
import { DUE_ICON } from './dueIcons';

import { t } from '../../i18n';
const field = 'h-8 rounded-[var(--radius-md)] border border-[var(--field-border)] bg-[var(--bg-field)] px-2.5 text-[13px] outline-none focus:border-[var(--accent)]';
const CURRENCY_OPTIONS = (Object.keys(CURRENCIES) as Currency[]).map((c) => ({ value: c, label: `${CURRENCIES[c].symbol} ${CURRENCIES[c].label}` }));

const blank = (): DueInput => ({
  title: '',
  category: 'member',
  dueDate: todayIso(),
  cycle: 'month',
  everyDays: 30,
  remindDays: defaultRemindDays('member'),
  amount: null,
  currency: 'CNY',
  autoRenew: false,
  url: '',
  note: '',
});

/** 只取表单里的字段：付款记录、结束日期不跟着表单走，免得在框里删的那笔保存时又回来 */
const pick = (i: DueItem): DueInput => ({
  title: i.title,
  category: i.category,
  dueDate: i.dueDate,
  cycle: i.cycle,
  everyDays: i.everyDays,
  remindDays: i.remindDays,
  amount: i.amount,
  currency: i.currency,
  autoRenew: i.autoRenew,
  url: i.url,
  note: i.note,
});

/** 新建、编辑到期事项。item 为 null 是新建 */
export function DueDialog({ open, item, onClose }: { open: boolean; item: DueItem | null; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} size="md" ariaLabel={item ? t('编辑到期事项') : t('新建到期事项')} containFocus>
      {open && <DueForm key={item?.id ?? 'new'} item={item} onClose={onClose} />}
    </Dialog>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[64px_1fr] items-center gap-3 px-6 py-1.5">
      <span className="text-xs" style={{ color: 'var(--ink-muted)' }}>{label}</span>
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-[12.5px]" style={{ color: 'var(--ink-secondary)' }}>{children}</div>
    </div>
  );
}

function DueForm({ item, onClose }: { item: DueItem | null; onClose: () => void }) {
  const add = useSandglassStore((s) => s.addDueItem);
  const update = useSandglassStore((s) => s.updateDueItem);
  const end = useSandglassStore((s) => s.endDueItem);
  const restore = useSandglassStore((s) => s.restoreDueItem);
  const remove = useSandglassStore((s) => s.deleteDueItem);
  const deletePayment = useSandglassStore((s) => s.deleteDuePayment);
  const showToast = useSandglassStore((s) => s.showToast);
  const [form, setForm] = useState<DueInput>(() => (item ? pick(item) : blank()));
  const [editedDate, setEditedDate] = useState<string>();
  const dueDate = editedDate ?? item?.dueDate ?? form.dueDate;
  const [amountDraft, setAmountDraft] = useState(() => item?.amount?.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 21 }) ?? '');
  const set = (patch: Partial<DueInput>) => setForm((f) => ({ ...f, ...patch }));
  const amount = parseDueAmount(amountDraft);
  const valid = form.title.trim() !== '' && dueDate !== '' && (amount === null || Number.isFinite(amount));
  const repeating = form.cycle !== 'none';

  const pickCategory = (category: DueCategory) =>
    set({ category, remindDays: form.remindDays === defaultRemindDays(form.category) ? defaultRemindDays(category) : form.remindDays });

  const save = () => {
    const urlTrimmed = form.url.trim();
    if (urlTrimmed && !externalUrl(urlTrimmed)) {
      showToast(t('链接格式无效：{0}', [LINK_HINT]));
      return;
    }
    const input: DueInput = {
      ...form,
      dueDate,
      title: form.title.trim(),
      amount,
      autoRenew: repeating && form.autoRenew,
      url: urlTrimmed,
      note: form.note.trim(),
    };
    if (item) update(item.id, input);
    else add(input);
    onClose();
  };

  const recent = item ? item.payments.map((p, index) => ({ ...p, index })).slice(-3).reverse() : [];

  return (
    <form
      className="flex flex-col pb-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save();
      }}
    >
      <div className="flex items-center justify-between px-6 pb-2 pt-5">
        <h2 className="sg-display text-base">{item ? t('编辑到期事项') : t('新建到期事项')}</h2>
        <button type="button" onClick={onClose} aria-label={t('关闭')} style={{ color: 'var(--ink-muted)' }}>
          <X size={16} />
        </button>
      </div>

      <Row label={t('名称')}>
        <input autoFocus={!item} aria-label={t('名称')} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder={t('例如：视频会员')} className={`${field} w-full`} />
      </Row>
      <Row label={t('类别')}>
        <div role="group" aria-label={t('类别')} className="flex flex-wrap gap-1">
          {DUE_CATEGORIES.map(({ key, label }) => {
            const Icon = DUE_ICON[key];
            const on = form.category === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() => pickCategory(key)}
                className="flex h-7 items-center gap-1 rounded-[var(--radius-md)] border px-2 text-xs"
                style={{
                  borderColor: on ? 'var(--accent)' : 'var(--hairline-strong)',
                  background: on ? 'var(--accent-soft)' : 'transparent',
                  color: on ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                  fontWeight: on ? 600 : 400,
                }}
              >
                <Icon size={12} />
                {label}
              </button>
            );
          })}
        </div>
      </Row>
      <Row label={t('下次到期')}>
        <DateField label={t('下次到期')} required value={dueDate} onChange={(date) => setEditedDate(date === item?.dueDate ? undefined : date)} />
      </Row>
      <Row label={t('重复')}>
        <Segmented label={t('重复')} value={form.cycle} options={DUE_CYCLES} onChange={(cycle) => set({ cycle })} />
        {form.cycle === 'days' && (
          <input
            aria-label={t('每几天')}
            inputMode="numeric"
            value={form.everyDays}
            onChange={(e) => set({ everyDays: Math.max(1, Number(e.target.value.replace(/\D/g, '').slice(0, 3)) || 1) })}
            className={`${field} font-mono-num w-14 text-center`}
          />
        )}
      </Row>
      <Row label={t('提醒')}>
        {t('提前')}
        <input
          aria-label={t('提前几天提醒')}
          inputMode="numeric"
          value={form.remindDays}
          onChange={(e) => set({ remindDays: Number(e.target.value.replace(/\D/g, '').slice(0, 3)) || 0 })}
          className={`${field} font-mono-num w-12 text-center`}
        />
        {t('天，到期当天再提醒一次')}
      </Row>
      <Row label={t('金额')}>
        <Select ariaLabel={t('币种')} variant="field" value={form.currency} options={CURRENCY_OPTIONS} onChange={(currency) => set({ currency })} className="h-8 w-[104px]" />
        <input
          aria-label={t('每期金额')}
          inputMode="decimal"
          value={amountDraft}
          aria-invalid={amount !== null && !Number.isFinite(amount)}
          onChange={(e) => setAmountDraft(e.target.value)}
          placeholder={t('不固定就空着')}
          className={`${field} font-mono-num w-[120px]`}
        />
        {repeating && (
          <label className="ml-1 flex cursor-pointer items-center gap-1.5">
            <input type="checkbox" checked={form.autoRenew} onChange={(e) => set({ autoRenew: e.target.checked })} />
            {t('自动续费')}
          </label>
        )}
      </Row>
      <Row label={t('链接')}>
        <input aria-label={t('续费或管理页的链接')} value={form.url} onChange={(e) => set({ url: e.target.value })} placeholder={t('续费或管理页的网址，点了用浏览器打开')} className={`${field} w-full`} />
      </Row>
      <Row label={t('备注')}>
        <input aria-label={t('备注')} value={form.note} onChange={(e) => set({ note: e.target.value })} placeholder={t('例如：用哪张卡付、账号是谁的')} className={`${field} w-full`} />
      </Row>
      {recent.length > 0 && (
        <Row label={t('付过')}>
          {recent.map((p) => (
            <span key={p.index} className="group font-mono-num inline-flex items-center gap-0.5 text-[11.5px]">
              {p.date.slice(5)} {formatMoney(p.amount, p.currency ?? item!.currency)}
              <button
                type="button"
                aria-label={t('删掉 {0} 这笔', [p.date])}
                onClick={() => deletePayment(item!.id, p.index)}
                className="rounded-[var(--radius-sm)] p-0.5 opacity-0 hover:bg-[var(--bg-hover)] focus-visible:opacity-100 group-hover:opacity-100"
                style={{ color: 'var(--ink-muted)' }}
              >
                <X size={11} />
              </button>
            </span>
          ))}
        </Row>
      )}

      <div className="mx-6 mt-3 flex items-center gap-1 border-t border-[var(--hairline)] pt-3 text-xs">
        {item && (
          <>
            <button
              type="button"
              onClick={() => {
                if (item.endedAt) restore(item.id);
                else end(item.id);
                onClose();
              }}
              className="flex items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-1 hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--ink-muted)' }}
            >
              {item.endedAt ? <RotateCcw size={12} /> : <Archive size={12} />}
              {item.endedAt ? t('恢复') : t('不再续')}
            </button>
            <button
              type="button"
              onClick={async () => {
                if (await remove(item.id)) onClose();
              }}
              className="flex items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-1 hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--ink-muted)' }}
            >
              <Trash2 size={12} />
              {t('删除')}
            </button>
          </>
        )}
        <span className="flex-1" />
        <button type="button" onClick={onClose} className="px-btn h-8 rounded-[var(--radius-btn)] px-3 font-medium" style={{ background: 'var(--bg-surface)', color: 'var(--ink-secondary)' }}>
          {t('取消')}
        </button>
        <button
          type="submit"
          disabled={!valid}
          className="px-btn-primary h-8 rounded-[var(--radius-btn)] px-3 font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          style={{ background: 'var(--accent)' }}
        >
          {t('保存')}
        </button>
      </div>
    </form>
  );
}
