import type { Task } from '../../domain/types';

import { t } from '../../i18n';
const names = {
  default: t('默认排序'),
  due: t('截止日最早'), dueDesc: t('截止日最晚'),
  priority: t('高优先在前'), priorityDesc: t('低优先在前'),
  newest: t('最近创建'), oldest: t('最早创建'),
  shortest: t('耗时最短'), longest: t('耗时最长'),
};
export type TaskOrder = keyof typeof names;
export const isTaskOrder = (v: unknown): v is TaskOrder => typeof v === 'string' && Object.prototype.hasOwnProperty.call(names, v);
export const orderOptions = (Object.keys(names) as TaskOrder[]).map(value => ({ value, label: names[value] }));

export const rank = { high: 0, medium: 1, low: 2 };
export function compareTasks(order: TaskOrder, a: Task, b: Task) {
  switch (order) {
    case 'due':
    case 'dueDesc':
      // 没有截止日的任务始终排在有日期的后面。
      if (!a.dueDate || !b.dueDate) return Number(!!b.dueDate) - Number(!!a.dueDate);
      return a.dueDate.localeCompare(b.dueDate) * (order === 'due' ? 1 : -1);
    case 'priority': return rank[a.priority] - rank[b.priority];
    case 'priorityDesc': return rank[b.priority] - rank[a.priority];
    case 'newest': return b.createdAt - a.createdAt;
    case 'oldest': return a.createdAt - b.createdAt;
    case 'shortest': return a.estimatedMinutes - b.estimatedMinutes;
    case 'longest': return b.estimatedMinutes - a.estimatedMinutes;
    case 'default': return 0;
  }
}
