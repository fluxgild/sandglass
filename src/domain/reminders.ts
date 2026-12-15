import type { AppSettings, DailyReview, DueItem, Project } from './types';
import { shiftIso, todayIso } from '../utils/date';
import { reviewWritten } from './dailyReview';
import { dueRelative, priceLabel } from './dueItems';

/**
 * 一条待发的系统通知。由前端根据数据算好，交给 Rust 后台线程按时发出
 * （窗口隐藏到状态栏时 WebView 的定时器会被节流，不可靠）。
 */
import { t as _t } from '../i18n';
export interface Reminder {
  /** 稳定 id：同一天同一类提醒只发一次（`review:2026-11-27`） */
  id: string;
  title: string;
  body: string;
  /** 最早发送时刻（毫秒时间戳） */
  fireAt: number;
  /** 超过这个时刻还没发就放弃（例如那天 App 一直没开） */
  expiresAt: number;
}

type ReminderSettings = Pick<
  AppSettings,
  | 'notificationsEnabled'
  | 'reviewReminderEnabled'
  | 'reviewReminderTime'
  | 'deliverableReminderEnabled'
  | 'deliverableReminderTime'
>;

/** 往后排几天（含今天）。App 常驻时每天跨午夜会重算，2 天足够兜住睡眠唤醒 */
const HORIZON_DAYS = 2;
/** 交付摘要里最多点名几项，其余写「等 N 项」 */
const NAME_LIMIT = 2;

const atTime = (iso: string, hhmm: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return null;
  const [y, mo, d] = iso.split('-').map(Number);
  return new Date(y, mo - 1, d, Number(m[1]), Number(m[2])).getTime();
};

const endOfDay = (iso: string): number => {
  const [y, mo, d] = iso.split('-').map(Number);
  return new Date(y, mo - 1, d, 23, 59, 59).getTime();
};


const nameList = (titles: string[]) =>
  titles.length <= NAME_LIMIT
    ? titles.map((t) => `「${t}」`).join('、')
    : _t('{0} 等 {1} 项', [titles.slice(0, NAME_LIMIT).map((t) => `「${t}」`).join('、'), titles.length]);

/** 某天早上的交付摘要：当天到期、次日到期、已逾期（未交付且未作废的） */
export function deliverableDigest(projects: Project[], day: string): { title: string; body: string } | null {
  const tomorrow = shiftIso(day, 1);
  const dueToday: string[] = [];
  const dueTomorrow: string[] = [];
  let overdue = 0;
  for (const p of projects) {
    if (p.status === 'done') continue;
    for (const d of p.deliverables) {
      if (!d.targetDate || d.status === 'delivered') continue;
      if (d.targetDate === day) dueToday.push(d.title);
      else if (d.targetDate === tomorrow) dueTomorrow.push(d.title);
      else if (d.targetDate < day) overdue += 1;
    }
  }
  if (dueToday.length + dueTomorrow.length + overdue === 0) return null;

  const title =
    dueToday.length > 0
      ? _t('流沙 · 今天有 {0} 项交付到期', [dueToday.length])
      : dueTomorrow.length > 0
        ? _t('流沙 · 明天有 {0} 项交付到期', [dueTomorrow.length])
        : _t('流沙 · 有 {0} 项交付已逾期', [overdue]);
  const parts: string[] = [];
  if (dueToday.length > 0) parts.push(_t('今天：{0}', [nameList(dueToday)]));
  if (dueTomorrow.length > 0) parts.push(_t('明天：{0}', [nameList(dueTomorrow)]));
  if (overdue > 0 && (dueToday.length > 0 || dueTomorrow.length > 0)) parts.push(_t('另有 {0} 项已逾期', [overdue]));
  if (parts.length === 0) parts.push(_t('打开「首页」看看临近交付，更新状态或改期'));
  return { title, body: parts.join('；') };
}

/** 到期事项：提前 N 天和到期当天各一条，上午 9 点（F8） */
const DUE_REMIND_TIME = '09:00';
export function dueReminders(items: DueItem[], day: string): Array<{ id: string; title: string; body: string }> {
  const out: Array<{ id: string; title: string; body: string }> = [];
  for (const item of items) {
    if (item.endedAt) continue;
    const onDay = item.dueDate === day;
    if (!onDay && !(item.remindDays > 0 && shiftIso(item.dueDate, -item.remindDays) === day)) continue;
    const when = dueRelative(onDay ? 0 : item.remindDays);
    const price = priceLabel(item);
    out.push({
      id: `due:${item.id}:${item.dueDate}:${onDay ? 'day' : 'ahead'}`,
      title: `${item.title}${/^\d/.test(when) ? ' ' : ''}${when}${item.autoRenew ? _t('自动续费') : _t('到期')}`,
      body: item.autoRenew ? _t('{0}不想续，记得去取消', [price ? `${price}。` : '']) : [price, item.note].filter(Boolean).join(' · '),
    });
  }
  return out;
}

/**
 * 算出接下来要发的提醒。已发过的（`fired`）与已过期的不再排。
 * - 交付摘要：每天 `deliverableReminderTime`，当天无事则不发；App 晚于该时间才打开时当天补发一次。
 * - 复盘提醒：每天 `reviewReminderTime`，当天复盘已写就不发。
 */
export function buildReminderPlan(
  input: { projects: Project[]; dailyReviews: DailyReview[]; dueItems?: DueItem[]; settings: ReminderSettings },
  now: number = Date.now(),
  fired: ReadonlySet<string> = new Set(),
): Reminder[] {
  const { projects, dailyReviews, dueItems = [], settings } = input;
  if (!settings.notificationsEnabled) return [];
  const today = todayIso(new Date(now));
  const out: Reminder[] = [];

  for (let i = 0; i < HORIZON_DAYS; i += 1) {
    const day = shiftIso(today, i);
    const expiresAt = endOfDay(day);

    if (settings.deliverableReminderEnabled) {
      const fireAt = atTime(day, settings.deliverableReminderTime);
      const digest = fireAt === null ? null : deliverableDigest(projects, day);
      if (fireAt !== null && digest) out.push({ id: `deliverables:${day}`, ...digest, fireAt, expiresAt });
    }

    if (settings.reviewReminderEnabled) {
      const fireAt = atTime(day, settings.reviewReminderTime);
      const written = reviewWritten(dailyReviews.find((r) => r.date === day));
      if (fireAt !== null && !written) {
        out.push({
          id: `review:${day}`,
          title: _t('流沙 · 今天的复盘还没写'),
          body: _t('花一分钟记下进展、卡点和明天的第一步。'),
          fireAt,
          expiresAt,
        });
      }
    }

    const dueAt = atTime(day, DUE_REMIND_TIME)!;
    for (const r of dueReminders(dueItems, day)) out.push({ ...r, fireAt: dueAt, expiresAt });
  }

  return out.filter((r) => !fired.has(r.id) && r.expiresAt > now).sort((a, b) => a.fireAt - b.fireAt);
}
