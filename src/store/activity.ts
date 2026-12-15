import { activity, diff, projectChanges, taskChanges, textDiff, type Activity } from '../domain/activity';
import type { SandglassStore, SetStore } from './types';

import { t as _t } from '../i18n';
function changes(s: SandglassStore, patch: Partial<SandglassStore>, agent?: string) {
  const rows: Activity[] = [];
  const projects = patch.projects ?? s.projects;
  if (projects !== s.projects) {
    const old = new Map(s.projects.map(p => [p.id, p]));
    for (const p of projects) {
      const before = old.get(p.id);
      if (p !== before) rows.push(...projectChanges(p, before, s.tasks, agent));
    }
  }
  if (patch.tasks && patch.tasks !== s.tasks) {
    // 普通任务只追踪助手动过的对象。一次批量顺延不挤满交付历程。
    const tracked = agent ? null : new Set([...s.pendingActivity, ...s.activity]
      .filter(e => e.agent && e.object === 'task').map(e => e.objectId));
    if (!tracked || tracked.size) {
      const previous = new Map(s.tasks.map(t => [t.id, t]));
      for (const task of patch.tasks) {
        const was = previous.get(task.id);
        previous.delete(task.id);
        if (task !== was && (!tracked || tracked.has(task.id))) rows.push(...taskChanges(task, was, projects, agent));
      }
      for (const t of previous.values()) {
        if (!tracked || tracked.has(t.id)) rows.push(activity({ agent, object: 'task', objectId: t.id, projectId: t.projectId,
          phaseId: t.milestoneId, title: t.title, action: 'remove', changes: diff(_t('任务'), _t('存在'), _t('已删除')) }));
      }
    }
  }
  if (agent && patch.notes && patch.notes !== s.notes) {
    const previous = new Map(s.notes.map(n => [n.id, n]));
    for (const n of patch.notes) {
      const was = previous.get(n.id);
      if (was === n) continue;
      const fields = [...diff(_t('标题'), was?.title, n.title), ...textDiff(_t('正文'), was?.content, n.content)];
      if (fields.length) rows.push(activity({ agent, object: 'note', objectId: n.id, projectId: n.projectId,
        phaseId: n.refs.find(r => r.kind === 'milestone')?.id ?? null, title: n.title || _t('未命名笔记'), action: was ? 'edit' : 'create', changes: fields }));
    }
  }
  if (agent && patch.dailyReviews) {
    const previous = new Map(s.dailyReviews.map(r => [r.date, r]));
    for (const r of patch.dailyReviews) {
      const was = previous.get(r.date);
      if (was === r) continue;
      const fields = [...textDiff(_t('收获'), was?.winNote, r.winNote), ...textDiff(_t('阻碍'), was?.blockerNote, r.blockerNote),
        ...textDiff(_t('下一步'), was?.nextStepNote, r.nextStepNote), ...diff(_t('心情'), was?.mood, r.mood), ...diff(_t('情绪标签'), was?.emotions?.join('、'), r.emotions?.join('、'))];
      if (fields.length) rows.push(activity({ agent, object: 'review', objectId: r.date, projectId: null, phaseId: null,
        title: r.date + _t(' 复盘'), action: was ? 'edit' : 'create', changes: fields }));
    }
  }
  return rows;
}

// 来源绑定到这次操作使用的 setter。等待确认期间，用户的其他编辑仍走自己的 setter。
export function activitySetter(set: SetStore, agent?: string): SetStore {
  return (update, replace?: boolean) => {
    if (replace) throw new Error(_t('不能通过历程替换全部数据'));
    set(s => {
      const patch = typeof update === 'function' ? update(s) : update;
      if (patch.pendingActivity) return patch; // 交付操作自行关联当次说明与清单，包括保存失败的回退
      const rows = changes(s, patch, agent);
      if (patch.projects && patch.projects.length < s.projects.length) {
        const ids = new Set(patch.projects.map(p => p.id));
        const keep = (e: Activity) => !e.projectId || ids.has(e.projectId);
        return { ...patch, activity: s.activity.filter(keep), pendingActivity: [...rows, ...s.pendingActivity.filter(keep)] };
      }
      return rows.length ? { ...patch, pendingActivity: [...rows, ...s.pendingActivity] } : patch;
    });
  };
}
