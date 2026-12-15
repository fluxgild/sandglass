import { t } from '../i18n';
const DAY_MS = 86_400_000;
const CN_WEEKDAYS = [t('周日'), t('周一'), t('周二'), t('周三'), t('周四'), t('周五'), t('周六')];

export function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayIso(now = new Date()): string {
  return formatIsoDate(now);
}

export function isoDateOfTs(ts: number): string {
  return formatIsoDate(new Date(ts));
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function shiftIso(iso: string, deltaDays: number): string {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() + deltaDays);
  return formatIsoDate(d);
}

/**
 * 日期框里手打的写法：2026-12-08、2026/12/8、20261208、12-8、12/8、1208（今年）、今天、明天、+3（几天后）。
 * 全角数字和斜杠也认。认不出或没有这一天时给出原因；空串表示清空。
 */
export function parseDateInput(raw: string, today: string): { value: string } | { error: string } {
  const text = raw.normalize('NFKC').trim();
  if (!text) return { value: '' };
  if (text === '今天') return { value: today };
  if (text === '明天') return { value: shiftIso(today, 1) };
  const later = /^\+(\d{1,3})$/.exec(text);
  if (later) return { value: shiftIso(today, Number(later[1])) };
  const full = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  const short = full ? null : (/^(\d{1,2})[-/.](\d{1,2})$/.exec(text) ?? /^(\d{2})(\d{2})$/.exec(text));
  if (!full && !short) return { error: t('没认出这个日期，可以打 12-8、2026-12-08 或「明天」') };
  const [y, m, d] = full ? full.slice(1).map(Number) : [Number(today.slice(0, 4)), ...short!.slice(1).map(Number)];
  if (m < 1 || m > 12) return { error: t('没有 {0} 月', [m]) };
  const date = new Date(y, m - 1, d);
  if (date.getMonth() !== m - 1 || date.getDate() !== d) return { error: t('{0} 月没有 {1} 日', [m, d]) };
  return { value: formatIsoDate(date) };
}

/** 按自然月平移，月末自动夹到目标月最后一天（1/31 + 1 月 → 2/28 或 2/29） */
export function shiftMonthIso(iso: string, deltaMonths: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const targetFirst = new Date(y, m - 1 + deltaMonths, 1);
  const lastDay = new Date(targetFirst.getFullYear(), targetFirst.getMonth() + 1, 0).getDate();
  return formatIsoDate(new Date(targetFirst.getFullYear(), targetFirst.getMonth(), Math.min(d, lastDay)));
}

export function daysFromToday(iso: string, refToday = todayIso()): number {
  const a = parseIsoDate(refToday).getTime();
  const b = parseIsoDate(iso).getTime();
  return Math.round((b - a) / DAY_MS);
}

export function formatTimeHHMM(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatTimerMMSS(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatHoursShort(minutes: number): string {
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const h = minutes / 60;
  return `${h.toFixed(h >= 10 ? 0 : 1)}h`;
}

export function formatFriendlyDate(iso: string): string {
  const d = parseIsoDate(iso);
  return t('{0} 月 {1} 日 {2}', [d.getMonth() + 1, d.getDate(), CN_WEEKDAYS[d.getDay()]]);
}

export function isoWeekNumber(date = new Date()): number {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil(((target.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7);
}

export function weekdayShort(iso: string): string {
  return CN_WEEKDAYS[parseIsoDate(iso).getDay()];
}

export function getWeekDates(anchorIso: string): string[] {
  const anchor = parseIsoDate(anchorIso);
  const offsetToMon = (anchor.getDay() + 6) % 7;
  const mon = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - offsetToMon);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i);
    return formatIsoDate(d);
  });
}

export function getMonthGrid(anchorIso: string): Array<{ date: string; inMonth: boolean }> {
  const anchor = parseIsoDate(anchorIso);
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const total = Math.ceil((offset + daysInMonth) / 7) * 7;
  return Array.from({ length: total }, (_, i) => {
    const d = new Date(year, month, 1 - offset + i);
    return { date: formatIsoDate(d), inMonth: d.getMonth() === month };
  });
}

export function minutesUntilTime(hhmm: string, now = new Date()): number {
  const [h, m] = hhmm.split(':').map(Number);
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0);
  return Math.round((target.getTime() - now.getTime()) / 60_000);
}
