import type { Currency, DueCategory, DueCycle, DueItem } from './types';
import { daysFromToday, formatIsoDate, parseIsoDate, shiftIso } from '../utils/date';

/** 到期事项（F8）：会员、订阅、还款、证件这类到某天前要处理的事。和任务、项目没有关系 */

import { t } from '../i18n';
import { live } from '../i18n/live';
export const DUE_CATEGORIES: Array<{ key: DueCategory; label: string }> = live(() => [
  { key: 'member', label: t('会员') },
  { key: 'subscription', label: t('订阅') },
  { key: 'loan', label: t('还款') },
  { key: 'bill', label: t('缴费') },
  { key: 'insurance', label: t('保险') },
  { key: 'document', label: t('证件') },
  { key: 'other', label: t('其他') },
]);
export const DUE_CATEGORY_LABEL = live(() => Object.fromEntries(DUE_CATEGORIES.map((c) => [c.key, c.label])) as Record<DueCategory, string>);
/** 证件要提前一个月办，其他提前 3 天 */
export const defaultRemindDays = (category: DueCategory) => (category === 'document' ? 30 : 3);

/** 统计折成人民币用的大概汇率，随版本更新，不联网 */
export const CURRENCIES: Record<Currency, { symbol: string; label: string; toCny: number }> = live(() => ({
  CNY: { symbol: '¥', label: t('人民币'), toCny: 1 },
  USD: { symbol: '$', label: t('美元'), toCny: 7.2 },
  HKD: { symbol: 'HK$', label: t('港币'), toCny: 0.92 },
  EUR: { symbol: '€', label: t('欧元'), toCny: 7.8 },
  GBP: { symbol: '£', label: t('英镑'), toCny: 9.1 },
  JPY: { symbol: 'JP¥', label: t('日元'), toCny: 0.048 },
}));
export const RATES_AS_OF = '2026 年 12 月';

export const DUE_CYCLES: Array<{ key: DueCycle; label: string }> = live(() => [
  { key: 'none', label: t('不重复') },
  { key: 'month', label: t('每月') },
  { key: 'quarter', label: t('每季') },
  { key: 'year', label: t('每年') },
  { key: 'days', label: t('每 N 天') },
]);
const CYCLE_MONTHS = { month: 1, quarter: 3, year: 12 } as const;

/** 金额可以空着。输入有误时保留草稿，让用户改正后再记账。 */
export function parseDueAmount(draft: string): number | null {
  const value = draft.trim();
  if (!value) return null;
  if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/.test(value)) return NaN;
  const amount = Number(value.replace(/,/g, ''));
  return amount === 0 ? null : amount;
}

export function formatMoney(amount: number, currency: Currency): string {
  const digits = Number.isInteger(amount) ? 0 : 2;
  return `${CURRENCIES[currency].symbol}${amount.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: 2 })}`;
}

/** 「¥25 / 月」；金额不固定返回 null */
export function priceLabel(item: Pick<DueItem, 'amount' | 'currency' | 'cycle' | 'everyDays'>): string | null {
  if (item.amount === null) return null;
  const money = formatMoney(item.amount, item.currency);
  const unit = { none: '', month: '月', quarter: '季', year: '年', days: t('{0} 天', [item.everyDays]) }[item.cycle];
  return unit ? `${money} / ${unit}` : money;
}

/** 下一期的到期日；不重复的返回 null */
export function nextDueDate(item: Pick<DueItem, 'dueDate' | 'anchorDay' | 'cycle' | 'everyDays'>): string | null {
  if (item.cycle === 'none') return null;
  if (item.cycle === 'days') return shiftIso(item.dueDate, Math.max(1, item.everyDays));
  const d = parseIsoDate(item.dueDate);
  const first = new Date(d.getFullYear(), d.getMonth() + CYCLE_MONTHS[item.cycle], 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return formatIsoDate(new Date(first.getFullYear(), first.getMonth(), Math.min(item.anchorDay, last)));
}

/** 「已续费 / 已还 / 已处理」：从原到期日滚到下一期并记一笔（金额为空不记）；不重复的移到已结束 */
export function settleDueItem(item: DueItem, today: string, amount: number | null = item.amount): DueItem {
  const payments = amount === null ? item.payments : [...item.payments, { date: today, amount }];
  const next = nextDueDate(item);
  return next ? { ...item, dueDate: next, payments } : { ...item, payments, endedAt: today };
}

/** 自动续费按到期日补记；恢复已停用的事项时，跳过停用期间的扣款。 */
export function advanceAutoRenew(item: DueItem, today: string, recordBefore = today): DueItem {
  if (!item.autoRenew || item.endedAt || item.cycle === 'none' || item.dueDate >= today) return item;
  let dueDate = item.dueDate;
  const payments = [...item.payments];
  while (dueDate < today) {
    if (dueDate < recordBefore && item.amount !== null) payments.push({ date: dueDate, amount: item.amount });
    dueDate = nextDueDate({ ...item, dueDate })!;
  }
  return { ...item, dueDate, payments };
}

export function rollAutoRenew(items: DueItem[], today: string): DueItem[] {
  const out = items.map((item) => advanceAutoRenew(item, today));
  return out.some((item, i) => item !== items[i]) ? out : items;
}

export const dueDaysLeft = (item: Pick<DueItem, 'dueDate'>, today: string) => daysFromToday(item.dueDate, today);

/** 「3 天后」「过了 2 天」「4 个月后」 */
export function dueRelative(left: number): string {
  if (left < 0) return t('过了 {0} 天', [-left]);
  if (left === 0) return '今天';
  if (left === 1) return '明天';
  if (left <= 60) return t('{0} 天后', [left]);
  if (left < 730) return t('{0} 个月后', [Math.round(left / 30.44)]);
  return t('{0} 年后', [Math.round(left / 365.25)]);
}

/** 进了提醒窗口（还剩天数 ≤ 提前几天）或过期没处理；自动续费的过了就自己滚走，不算过期 */
export function inRemindWindow(item: DueItem, today: string): boolean {
  if (item.endedAt) return false;
  const left = dueDaysLeft(item, today);
  return left <= item.remindDays && (left >= 0 || !item.autoRenew);
}

export type DueGroup = 'overdue' | 'soon' | 'month' | 'later';
/** 已逾期 / 7 天内 / 本月 / 以后 */
export function dueGroup(item: DueItem, today: string): DueGroup {
  if (item.dueDate < today) return 'overdue';
  if (dueDaysLeft(item, today) <= 7) return 'soon';
  return item.dueDate.slice(0, 7) === today.slice(0, 7) ? 'month' : 'later';
}

export const toCny = (amount: number, currency: Currency) => amount * CURRENCIES[currency].toCny;

/** 按每月折算的人民币；金额不固定和不重复的不算 */
export function monthlyCny(item: DueItem): number {
  if (item.amount === null || item.cycle === 'none') return 0;
  const perMonth = item.cycle === 'days' ? (item.amount * 30.44) / Math.max(1, item.everyDays) : item.amount / CYCLE_MONTHS[item.cycle];
  return toCny(perMonth, item.currency);
}

/** 页面顶部三张卡片：每月固定、本月还要付（含过期没付的）、按类别每月多少 */
export function dueStats(items: DueItem[], today: string) {
  const active = items.filter((i) => !i.endedAt);
  const d = parseIsoDate(today);
  const monthEnd = formatIsoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  let monthCny = 0;
  let monthCount = 0;
  let variable = 0;
  for (const item of active) {
    for (let date: string | null = item.dueDate; date && date <= monthEnd; date = nextDueDate({ ...item, dueDate: date })) {
      monthCount += 1;
      if (item.amount === null) variable += 1;
      else monthCny += toCny(item.amount, item.currency);
    }
  }
  const byCategory = new Map<DueCategory, number>();
  for (const item of active) byCategory.set(item.category, (byCategory.get(item.category) ?? 0) + monthlyCny(item));
  const monthly = active.reduce((sum, i) => sum + monthlyCny(i), 0);
  return {
    monthly,
    yearly: monthly * 12,
    monthCny,
    monthCount,
    /** 本月要付里金额不固定、没算进去的笔数 */
    variable,
    byCategory: [...byCategory].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([category, cny]) => ({ category, cny })),
  };
}

/** 一段日子里实际付了多少（折成人民币）和几笔，来自付款记录 */
export function dueSpend(items: DueItem[], start: string, end: string) {
  let cny = 0;
  let count = 0;
  for (const item of items) {
    for (const p of item.payments) {
      if (p.date < start || p.date > end) continue;
      cny += toCny(p.amount, p.currency ?? item.currency);
      count += 1;
    }
  }
  return { cny, count };
}

/** 「约 ¥1,651」用的整数人民币 */
export const roundCny = (cny: number) => `¥${Math.round(cny).toLocaleString('en-US')}`;
