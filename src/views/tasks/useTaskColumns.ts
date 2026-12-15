import { useLayoutEffect, useState, type RefObject } from 'react';
import { useLocalPref } from '../../hooks/useLocalPref';

import { t } from '../../i18n';
export const labels = { title: t('任务'), project: t('项目·阶段'), priority: t('优先级'), due: t('截止日'), status: '状态' };
export type Column = keyof typeof labels;
const initial: Column[] = ['title', 'project', 'priority', 'due', 'status'];
export const defaults = { title: 250, project: 165, priority: 76, due: 100, status: 78 };
export const minimum = { title: 130, project: 90, priority: 70, due: 76, status: 68 };
type Widths = Partial<typeof defaults>;
const maximum = (col: Column, available: number) => col === 'title' || col === 'project' ? Math.max(640, available) : 220;

export function useTaskColumns(viewport?: RefObject<HTMLDivElement | null>, hideProject = false) {
  const [available, setAvailable] = useState(0);
  useLayoutEffect(() => {
    const el = viewport?.current;
    if (!el) return;
    const measure = () => setAvailable(el.clientWidth - 16); // 行左右各 8px
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [viewport]);
  const [allColumns, saveColumns] = useLocalPref('sandglass.taskTable.order', initial,
    (v): v is Column[] => Array.isArray(v) && v.length === initial.length && v[0] === 'title' && initial.every((c) => v.includes(c)));
  // 只记录手动设过的列，旧版保存的整组列宽仍然有效。
  const [saved, save] = useLocalPref<Widths>('sandglass.taskTable.widths', {},
    (v): v is Widths => typeof v === 'object' && !!v && !Array.isArray(v) && Object.entries(v).every(([key, width]) => {
      const c = key as Column;
      return initial.includes(c) && typeof width === 'number' && width >= minimum[c] && width <= maximum(c, 4096);
    }));
  const [draft, setDraft] = useState<Widths | null>(null);
  const order = hideProject ? allColumns.filter(c => c !== 'project') : allColumns;
  const saveOrder = (columns: Column[]) => {
    const next = [...columns];
    if (hideProject) next.splice(allColumns.indexOf('project'), 0, 'project');
    saveColumns(next);
  };
  const extra = Math.max(0, available - order.reduce((width, key) => width + defaults[key], 0));
  const titleExtra = hideProject ? extra : Math.round(extra * 0.6);
  const auto = { ...defaults, title: defaults.title + titleExtra, project: defaults.project + extra - titleExtra };
  const widths = { ...auto, ...(draft ?? saved) };
  const limit = (c: Column) => maximum(c, Math.max(available, saved[c] ?? 0));
  function resize(c: Column, raw: number | null, commit: boolean) {
    const next = { ...saved };
    if (raw === null || raw === auto[c]) delete next[c];
    else next[c] = Math.round(Math.max(minimum[c], Math.min(limit(c), raw)));
    if (commit) { save(next); setDraft(null); }
    else setDraft(next);
  }
  return { order, saveOrder, widths, limit, resize, template: order.map((c) => widths[c] + 'px').join(' ') };
}
