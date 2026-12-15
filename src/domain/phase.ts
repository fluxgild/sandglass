/**
 * 「阶段」的统一叫法：名词只用「阶段」（不再混用「里程碑」），编号写作「阶段1」。
 * 标题里用户自己写的「阶段一：」前缀在展示时去掉，避免出现「阶段1 阶段一：…」。
 */
import { t } from '../i18n';
export const phaseName = (title: string) => title.replace(/^阶段[一二三四五六七八九十\d]+\s*[：:]\s*/, '');
export const phaseCode = (idx: number) => t('阶段{0}', [idx + 1]);

/**
 * 阶段的唯一顺序：按开始日期，其次按截止日期（同日保持原顺序）。
 * 存储、编号（阶段1/2…）、进度里的「当前阶段」、Agent 默认挂靠的阶段都用这一顺序。
 */
/** 阶段超期天数：没完成且截止日已过才算，否则 0 */
export function phaseOverdueDays(ms: { done: boolean; date: string }, today: string): number {
  if (ms.done || !ms.date || ms.date >= today) return 0;
  const [y1, m1, d1] = ms.date.split('-').map(Number);
  const [y2, m2, d2] = today.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

export function sortPhases<T extends { startDate: string; date: string }>(phases: T[]): T[] {
  return [...phases].sort(
    (a, b) => (a.startDate || a.date).localeCompare(b.startDate || b.date) || a.date.localeCompare(b.date),
  );
}
