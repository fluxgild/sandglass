import { DELIVERABLE_STATUS_LABEL as statusNames, PROJECT_STATUS_LABEL as projectStatus, TASK_BOARD_LABEL as board,
  type Deliverable, type NoteItem, type Project, type Task } from './types';
import { deliverableMaterials, isNoteEvidence, type DeliverableInput } from './deliverables';
import { taskRatio } from './workProgress';
import { phaseCode, phaseName } from './phase';
import { waitKey } from './waiting';
import { uid } from './taskPatch';
import { isoDateOfTs } from '../utils/date';

import { t as _t } from '../i18n';
export type Change = { field: string; before: string; after: string };
const objects = ['project', 'phase', 'delivery', 'task', 'note', 'review', 'focus'] as const;
const actions = ['submit', 'resubmit', 'reject', 'deliver', 'finish', 'reopen', 'create', 'edit', 'remove', 'steps'] as const;
export type Activity = {
  id: string;
  at: number;
  agent?: string;
  projectId: string | null;
  phaseId: string | null;
  object: typeof objects[number];
  objectId: string;
  title: string;
  action: typeof actions[number];
  changes: Change[];
  note?: string;
  statusIndex?: number;
  priorUndated?: boolean; // 旧卡首次改状态时，序号 0 只代表原状态
  recordId?: string;
};
export type TimelineItem = Activity & { date: string; legacy?: true };

// clientInfo 由 MCP 客户端自行声明，只保留可识别的产品名。
export function agentLabel(name: unknown): string {
  if (typeof name === 'string') {
    const key = name.toLowerCase().replace(/[-_ ]/g, '');
    if (/^(codex|codexcli|codexmcpclient|openaicodex)$/.test(key)) return 'Codex';
    if (/^(claudecode|claudeai|claudedesktop)$/.test(key)) return key === 'claudecode' ? 'Claude Code' : 'Claude';
    if (key === 'claude') return 'Claude';
    if (key === 'opencode') return 'OpenCode';
    if (key === 'antigravity') return 'Antigravity';
    if (key === 'workbuddy') return 'WorkBuddy';
    if (key === 'pi') return 'Pi';
  }
  return _t('本地 Agent');
}

// 不保留调用参数、文件位置或正文。短文本中常见的密钥也不写入历程。
function safe(value: string) {
  return /(?:bearer\s+|(?:token|password|secret|api[_-]?key|密码|密钥)\s*[:=：]|(?:sk-|ghp_|github_pat_)\S{8,}|-----BEGIN .*PRIVATE KEY)/i.test(value)
    ? _t('已隐藏敏感内容') : value;
}
export function activity(item: Omit<Activity, 'id' | 'at'>, at = Date.now()): Activity {
  return { ...item, id: uid('evt'), at, title: safe(item.title), note: item.note && safe(item.note),
    changes: item.changes.map(c => ({ field: safe(c.field), before: safe(c.before), after: safe(c.after) })) };
}

export function normalizeActivity(rows: unknown): Activity[] {
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  const result: Activity[] = [];
  for (const r of rows) {
    if (!r || !r.id || typeof r.id !== 'string' || seen.has(r.id) || !Number.isFinite(r.at) || r.at <= 0 ||
        !objects.includes(r.object) || !actions.includes(r.action) || typeof r.title !== 'string' || typeof r.objectId !== 'string' ||
        !(r.projectId === null || typeof r.projectId === 'string') || !(r.phaseId === null || typeof r.phaseId === 'string') ||
        !Array.isArray(r.changes) || !r.changes.every((c: Change) => c && typeof c.field === 'string' && typeof c.before === 'string' && typeof c.after === 'string')) continue;
    seen.add(r.id);
    result.push({ id: r.id, at: r.at, agent: r.agent ? agentLabel(r.agent) : undefined, projectId: r.projectId,
      phaseId: r.phaseId, object: r.object, objectId: r.objectId, title: r.title, action: r.action,
      note: typeof r.note === 'string' ? r.note : undefined, changes: r.changes.map(({ field, before, after }: Change) => ({ field, before, after })),
      recordId: typeof r.recordId === 'string' ? r.recordId : undefined,
      priorUndated: r.priorUndated === true || undefined,
      statusIndex: Number.isInteger(r.statusIndex) ? r.statusIndex : undefined });
  }
  return result;
}

const priority = { low: '低', medium: '中', high: '高' };
const display = (v: unknown) => v === true ? '是' : v === false ? '否' : String(v ?? '') || _t('未设置');
const length = (v?: string | null) => (v?.length ?? 0) + _t(' 字');
export function diff(field: string, a: unknown, b: unknown): Change[] {
  if ((a ?? '') === (b ?? '')) return [];
  const before = display(a), after = display(b);
  if (before !== after) return [{ field, before, after }];
  return [{ field, before: a ? before : _t('（空）'), after: b ? after : _t('（空）') }];
}
export function textDiff(field: string, a?: string | null, b?: string | null): Change[] {
  if ((a ?? '') === (b ?? '')) return [];
  return [{ field, before: length(a), after: length(b) + (a?.length === b?.length ? _t('（已修改）') : '') }];
}
function deliveryAction(d: Deliverable, index: number): Activity['action'] {
  switch (d.statusHistory[index]?.status) {
    case 'review': return d.statusHistory.slice(0, index).some(h => h.status === 'rework' || h.status === 'review') ? 'resubmit' : 'submit';
    case 'rework': return 'reject';
    case 'delivered': return 'deliver';
    default: return 'edit';
  }
}
function listDiff(field: string, a: unknown[], b: unknown[]) {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  return [{ field, before: a.length + _t(' 项'), after: b.length + _t(' 项') + (a.length === b.length ? _t('（已调整）') : '') }];
}
export function deliveryChanges(previous: Project, p: Project, d: Deliverable, old: Deliverable | undefined,
  patch: DeliverableInput, beforeNotes: NoteItem[], notes: NoteItem[], agent?: string) {
  const evidence = (items: NoteItem[]) => items.filter(n => n.projectId === p.id && isNoteEvidence(n, d.id)).map(n => n.id);
  const index = d.statusHistory.length - 1;
  const transition = index >= 0 && old?.status !== d.status;
  const receipt = d.records?.at(-1);
  const confirmed = receipt && receipt.id !== old?.records?.at(-1)?.id && receipt.confirmedAt != null;
  const statusAction = transition ? deliveryAction(d, index) : 'edit';
  const action = confirmed ? 'deliver' : !old && statusAction === 'edit' ? 'create' : statusAction;
  if (!agent && !confirmed && (!transition || action === 'create')) return [];
  const changes = [
    ...diff('状态', old && statusNames[old.status], statusNames[d.status]),
    ...(agent ? [
      ...diff(_t('名称'), old?.title, d.title), ...diff(_t('目标日期'), old?.targetDate, d.targetDate),
      ...diff(_t('所属阶段'), phaseTitle(p, old?.milestoneId), phaseTitle(p, d.milestoneId)),
      ...textDiff(_t('交付结果'), old?.outcomeNote, d.outcomeNote),
      ...listDiff(_t('验收条件'), old?.criteria ?? [], d.criteria),
      ...listDiff(_t('关联材料'), old ? deliverableMaterials(previous, old) : [], deliverableMaterials(p, d)),
      ...(patch.evidenceNoteIds ? listDiff(_t('验收笔记'), evidence(beforeNotes), evidence(notes)) : []),
    ] : []),
  ];
  if (!confirmed && !changes.length) return [];
  return [activity({ object: 'delivery', objectId: d.id, projectId: p.id, phaseId: d.milestoneId, title: d.title,
    agent, action, changes, priorUndated: transition && old?.statusHistory.length === 0 || undefined, recordId: confirmed ? receipt.id : undefined, statusIndex: transition ? index : undefined,
    note: transition && !confirmed && (action === 'reject' || action === 'submit' || action === 'resubmit')
      ? (patch.transitionNote ?? patch.outcomeNote)?.trim() : undefined }, confirmed ? receipt.confirmedAt! : Date.now())];
}

function phaseTitle(project: Project | undefined, id?: string | null) {
  if (!project || !id) return;
  const index = project.milestones.findIndex(m => m.id === id);
  return index < 0 ? undefined : phaseCode(index) + ' · ' + phaseName(project.milestones[index].title);
}
export function projectChanges(p: Project, old: Project | undefined, tasks: Task[], agent?: string): Activity[] {
  const events: Activity[] = [];
  if (agent) {
    const changes = [
      ...diff(_t('名称'), old?.title, p.title), ...diff('状态', old && projectStatus[old.status], projectStatus[p.status]),
      ...diff(_t('开始日期'), old?.startDate, p.startDate), ...diff('截止日期', old?.deadline, p.deadline),
      ...diff(_t('重点项目'), old?.pinned, p.pinned), ...diff(_t('分类'), old?.tag, p.tag), ...diff(_t('颜色'), old?.color, p.color),
      ...diff(_t('跟进日期'), old?.blockedFollowUpDate, p.blockedFollowUpDate),
      ...textDiff(_t('项目说明'), old?.description, p.description), ...textDiff(_t('相关方'), old?.stakeholder, p.stakeholder),
      ...textDiff(_t('受阻原因'), old?.blockedReason, p.blockedReason), ...textDiff(_t('上次停在'), old?.resumeNote, p.resumeNote),
    ];
    if (changes.length) events.push(activity({ agent, object: 'project', objectId: p.id, projectId: p.id, phaseId: null,
      title: p.title, action: old ? 'edit' : 'create', changes }));
  }
  if (!old) return events;
  if (old.milestones !== p.milestones) {
    const previous = new Map(old.milestones.map(m => [m.id, m]));
    for (const m of p.milestones) {
      const was = previous.get(m.id);
      if (was === m || (!agent && !!was?.done === m.done)) continue;
      const changes = [
        ...diff(_t('收尾'), was?.done, m.done), ...diff(_t('名称'), was?.title, m.title),
        ...diff(_t('开始日期'), was?.startDate, m.startDate), ...diff('截止日期', was?.date, m.date),
        ...textDiff(_t('目标'), was?.goal, m.goal), ...textDiff(_t('结论'), was?.summary, m.summary),
      ];
      const ratio = !was?.done && m.done ? taskRatio(tasks.filter(t => t.projectId === p.id && t.milestoneId === m.id)) : '—';
      if (changes.length) events.push(activity({ agent, projectId: p.id, note: ratio === '—' ? undefined : _t('收尾时任务完成 ') + ratio, phaseId: m.id, object: 'phase', objectId: m.id, title: m.title,
        action: !was?.done && m.done ? 'finish' : was?.done && !m.done ? 'reopen' : was ? 'edit' : 'create', changes }));
    }
  }
  return events;
}

export function taskChanges(t: Task, old: Task | undefined, projects: Project[], agent?: string): Activity[] {
  const project = projects.find(p => p.id === t.projectId);
  const previous = old?.projectId === t.projectId ? project : projects.find(p => p.id === old?.projectId);
  const delivery = (p?: Project, id?: string | null) => p?.deliverables.find(d => d.id === id)?.title;
  function relation(field: string, fromId?: string | null, toId?: string | null, from?: string, to?: string) {
    if ((fromId ?? null) === (toId ?? null)) return [];
    const label = (id?: string | null, name?: string) => id && (from === to && name ? name + ' · ' + id : name || id);
    return diff(field, label(fromId, from), label(toId, to));
  }
  const before = new Map(old?.subtasks.map(s => [s.id, s]));
  const waiting = (x?: Task) => x?.waitingOn
    ? [projects.find(p => p.id === x.waitingOn?.projectId)?.title, x.waitingFor].filter(Boolean).join(' / ')
    : x?.waitingFor;
  const target = (w: Task['waitingOn']) => w && waitKey(w.kind, w.projectId, w.id);
  const distinguish = waiting(old) === waiting(t) && target(old?.waitingOn) !== target(t.waitingOn);
  const waitLabel = (x?: Task) => distinguish && x?.waitingOn
    ? waiting(x) + ' · ' + (x.waitingOn.kind === 'task' ? _t('任务') : _t('交付物')) + ' ' + x.waitingOn.id
    : waiting(x);
  const changes = [
    ...diff('截止日期', old?.dueDate, t.dueDate), ...diff('排期', old?.scheduledDate, t.scheduledDate),
    ...diff('状态', old && board[old.boardStatus], board[t.boardStatus]),
    ...diff(_t('名称'), old?.title, t.title), ...diff(_t('优先级'), old && priority[old.priority], priority[t.priority]),
    ...relation(_t('所属项目'), old?.projectId, t.projectId, previous?.title, project?.title),
    ...relation(_t('所属阶段'), old?.milestoneId, t.milestoneId, phaseTitle(previous, old?.milestoneId), phaseTitle(project, t.milestoneId)),
    ...relation(_t('支撑交付物'), old?.deliverableId, t.deliverableId, delivery(previous, old?.deliverableId), delivery(project, t.deliverableId)),
    ...diff(_t('预估分钟'), old?.estimatedMinutes, t.estimatedMinutes), ...diff(_t('跟进日期'), old?.followUpDate, t.followUpDate),
    ...diff(_t('开始时间'), old?.scheduledStart, t.scheduledStart), ...diff(_t('结束时间'), old?.scheduledEnd, t.scheduledEnd),
    ...diff(_t('今日主推'), old?.isFocus, t.isFocus), ...diff(_t('重复'), old?.recurrence, t.recurrence),
    ...diff(_t('等待事项'), waitLabel(old), waitLabel(t)), ...textDiff(_t('任务说明'), old?.notes, t.notes),
  ];
  let added = 0;
  for (const step of t.subtasks) {
    const was = before.get(step.id);
    before.delete(step.id);
    if (!was) added++;
    changes.push(...diff(_t('子步骤'), was?.title, step.title));
    if (was && was.done !== step.done) changes.push(...diff(_t('子步骤 · ') + step.title, was.done ? _t('已完成') : _t('待办'), step.done ? _t('已完成') : _t('待办')));
  }
  for (const step of before.values()) changes.push(...diff(_t('子步骤'), step.title, _t('已移除')));
  return changes.length ? [activity({ agent, projectId: t.projectId, phaseId: t.milestoneId, object: 'task', objectId: t.id,
    title: t.title, action: !old ? 'create' : added === changes.length ? 'steps' : 'edit', changes })] : [];
}


// 老状态只精确到天。先用新记录的明确关联去重，再把旧清单与同日的交付状态一对一配对。
export function projectTimeline(project: Project, saved: Activity[], pending: Activity[] = []): TimelineItem[] {
  const events = saved.filter(e => e.projectId === project.id);
  const rows: TimelineItem[] = events.map(e => ({ ...e, date: isoDateOfTs(e.at) }));
  const statuses = new Set<string>(), records = new Set<string>(), closed = new Set<string>();
  const priorUndated = new Set<string>();
  for (const e of [...events, ...pending]) {
    if (e.projectId !== project.id) continue;
    if (e.statusIndex != null) statuses.add(e.objectId + ':' + e.statusIndex);
    if (e.priorUndated) priorUndated.add(e.objectId);
    if (e.recordId) records.add(e.recordId);
    if (e.object === 'phase' && e.action === 'finish') closed.add(e.objectId);
  }
  for (const d of project.deliverables) {
    const base = { object: 'delivery' as const, projectId: project.id, phaseId: d.milestoneId, objectId: d.id,
      title: d.title, legacy: true as const, changes: [] };
    const matches = new Map<string, number[]>();
    const dateOf = (i: number) => !i && priorUndated.has(d.id) ? '' : d.statusHistory[i].date;
    d.statusHistory.forEach((h, i) => {
      if (h.status === 'delivered' && !statuses.has(d.id + ':' + i)) {
        if (!matches.has(dateOf(i))) matches.set(dateOf(i), []);
        matches.get(dateOf(i))!.push(i);
      }
    });
    const firstReceipt = d.records?.find(r => r.confirmedAt != null);
    for (const r of (d.records ?? []).slice().reverse()) {
      if (records.has(r.id)) continue;
      const date = r.confirmedAt ? isoDateOfTs(r.confirmedAt) : '';
      const matched = date ? matches.get(date)?.pop() ?? matches.get('')?.pop() : [...matches.values()].find(a => a.length)?.shift();
      // 首次重交补出的旧清单，关联到它之前最近一次交付。事件由新到旧，同毫秒也按写入顺序区分。
      if (!date && matched == null && firstReceipt?.confirmedAt && records.has(firstReceipt.id)) {
        const first = rows.findIndex(e => e.recordId === firstReceipt.id);
        const mark = rows.find((e, i) => i > first && e.objectId === d.id && e.action === 'deliver' && !e.recordId);
        if (mark) {
          mark.recordId = r.id;
          continue;
        }
      }
      if (matched != null) statuses.add(d.id + ':' + matched);
      rows.push({ ...base, title: r.title, recordId: r.id, id: 'receipt:' + r.id, action: 'deliver', at: r.confirmedAt ?? 0,
        date: date || (matched != null ? dateOf(matched) : '') });
    }
    for (let i = d.statusHistory.length - 1; i >= 0; i--) {
      const key = d.id + ':' + i;
      if (statuses.has(key)) continue;
      const h = d.statusHistory[i];
      if (!i && h.status === 'not_started') continue;
      rows.push({ ...base, id: 'status:' + key, at: 0, date: dateOf(i), action: deliveryAction(d, i),
        changes: diff('状态', i ? statusNames[d.statusHistory[i - 1].status] : _t('未知'), statusNames[h.status]) });
    }
    if (!d.statusHistory.length && !d.records?.length && (d.status === 'delivered' || d.status === 'rework' || d.status === 'review')) {
      rows.push({ ...base, id: 'legacy:' + d.id, at: 0, date: '',
        action: d.status === 'delivered' ? 'deliver' : d.status === 'review' ? 'submit' : 'reject' });
    }
  }
  for (const m of project.milestones) {
    if (m.done && !closed.has(m.id)) rows.push({ id: 'phase:' + m.id, phaseId: m.id, projectId: project.id,
      object: 'phase', objectId: m.id, title: m.title, action: 'finish', legacy: true, at: 0, date: '', changes: [] });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);
}
