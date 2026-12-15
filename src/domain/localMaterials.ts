import type { Project } from './types';

/** 设置里默认只从项目资料移除。失效绑定可在用户确认后连同本项目的交付引用一起解除。 */
import { t } from '../i18n';
export function planLocalRemoval(project: Project, id: string, includeCards: boolean) {
  const resource = project.localPaths.find(l => l.id === id);
  if (!resource) return;
  const cards = project.deliverables.filter(d => d.materialRefs.some(r => r.id === id));
  const count = cards.filter(d => d.materialRefs.some(r => r.id === id && r.evidence)).length;
  const warning = count ? t('其中 {0} 张卡把它作为验收依据，交付状态和日期会保留。', [count]) : '';
  const confirm = includeCards ? {
    title: t('解除「{0}」的绑定？', [resource.label]),
    message: t('将从本项目{0}移除这份材料。{1}磁盘文件和其他项目的绑定会保留。', [cards.length ? '和 ' + cards.length + ' 张交付卡' : '', warning]),
    danger: true, confirmLabel: t('解除绑定'),
  } : undefined;
  function apply() {
    const updatedAt = Date.now();
    const localPaths = !includeCards && cards.length
      ? project.localPaths.map(l => l.id === id ? { ...l, deliverableOnly: true } : l)
      : project.localPaths.filter(l => l.id !== id);
    const deliverables = !includeCards ? project.deliverables : project.deliverables.map(d => cards.includes(d)
      ? { ...d, materialRefs: d.materialRefs.filter(r => r.id !== id), updatedAt } : d);
    return { ...project, localPaths, deliverables, updatedAt };
  }
  return { confirm, apply };
}
