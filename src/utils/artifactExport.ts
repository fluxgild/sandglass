import { deliverySize, deliveryTime } from '../domain/delivery';
import { gradeTerms } from '../domain/grade';
import { layerTitle, MOTIFS } from '../domain/motifs';
import { MOOD_LABELS, reviewWritten } from '../domain/dailyReview';
import type { dailyLayer } from '../domain/dailyLayer';
import type { TodayStats } from '../domain/telemetry';
import {
  DELIVERABLE_STATUS_LABEL,
  type DailyReview,
  type DayGrade,
  type FocusSession,
  type MotifKey,
  type NoteItem,
  type Project,
  type DeliveryRecord,
  type Task,
} from '../domain/types';
import { formatHoursShort, formatTimeHHMM, isoDateOfTs, todayIso } from './date';
import { notesForPhase, resolveNoteRef } from '../domain/noteRefs';
import { deliverableMaterials, deliverableNotes, externalUrl, isNoteEvidence, materialName, type Material } from '../domain/deliverables';
import { resolveCssColor } from '../domain/projectColors';

import { t as _t } from '../i18n';
function reportMaterial(m: Pick<Material, 'kind' | 'name' | 'value'>, includeLinks: boolean) {
  // 旧资料可能直接用完整路径或 URL 作名称，默认只导出可读的名称。
  const label = /^(?:~?\/|[a-z]+:\/\/)/i.test(m.name) ? materialName(m.kind, m.name) : m.name;
  const url = m.kind === 'link' && includeLinks ? externalUrl(m.value) : null;
  return url && /^https?:/.test(url) ? `[${label}](<${url}>)` : label;
}

function deliveryLines(record: DeliveryRecord, includeLinks: boolean, full: boolean) {
  return [
    (record.confirmedAt === null ? _t('旧验收依据 · 未记录当时版本') : _t('确认交付 · ') + deliveryTime(record.confirmedAt)) + ' · ' + record.title,
    ...(record.note ? [_t('验收说明 · ') + record.note] : []),
    ...(record.criteria === undefined ? [_t('验收条件 · 当时未记录')] : record.criteria.length
      ? record.criteria.map(c => (c.checkedOn ? _t('已勾选 ') + c.checkedOn : _t('未勾选')) + ' · ' + c.title)
      : [_t('当时未设验收条件')]),
    ...record.materials.map(m => {
      const label = reportMaterial(m, includeLinks);
      const name = m.kind === 'link' ? label : materialName(m.kind, m.value);
      const details = m.sha256 ? [deliverySize(m.size!), deliveryTime(m.modified!), 'SHA-256 ' + (full ? m.sha256 : m.sha256.slice(0, 12)),
        m.kept ? _t('已留存副本') : _t('未留副本')] : [_t('仅记引用')];
      return [label === name ? label : label + '（' + name + '）', ...details].join(' · ');
    }),
    ...record.notes.map(n => _t('笔记《') + (n.title || _t('未命名笔记')) + '》'),
  ];
}

export function deliveryMarkdown(record: DeliveryRecord) {
  return [_t('## 交付清单'), '', ...deliveryLines(record, false, true).map(line => '- ' + line)].join('\n');
}

export function buildProjectPhaseReportMarkdown(
  project: Project,
  tasks: Task[],
  sessions: FocusSession[],
  milestoneId?: string | null,
  notes: NoteItem[] = [],
  includeLinks = false,
): string {
  const targetMilestone = milestoneId
    ? project.milestones.find((m) => m.id === milestoneId) ?? null
    : null;

  const projTasks = tasks.filter(
    (t) => t.projectId === project.id && (!targetMilestone || t.milestoneId === targetMilestone.id),
  );
  const doneTasks = projTasks.filter((t) => t.done);
  const openTasks = projTasks.filter((t) => !t.done);
  // 单阶段报告只统计归属该阶段任务的专注；整项目报告统计全部专注
  const scopedTaskIds = new Set(projTasks.map((t) => t.id));
  const projMinutes = sessions
    .filter(
      (s) =>
        s.projectId === project.id &&
        (!targetMilestone || (s.taskId !== null && scopedTaskIds.has(s.taskId))),
    )
    .reduce((acc, s) => acc + s.durationMinutes, 0);

  const deliverables = project.deliverables.filter(
    (d) => !targetMilestone || d.milestoneId === targetMilestone.id,
  );

  const lines: string[] = [
    `# ${project.title}${targetMilestone ? ` · ${targetMilestone.title}` : ''}`,
    '',
    _t('- **报告日期**：{0}', [todayIso()]),
    ...(project.stakeholder ? [_t('- **服务对象**：{0}', [project.stakeholder])] : []),
    ...(targetMilestone
      ? [_t('- **阶段周期**：{0} ~ {1}（{2}）', [targetMilestone.startDate, targetMilestone.date, targetMilestone.done ? '已完成' : '推进中'])]
      : [_t('- **项目周期**：{0} ~ {1}', [project.startDate, project.deadline ?? '持续推进'])]),
    _t('- **任务闭环**：{0} / {1} 项 · 累计投入 {2}', [doneTasks.length, projTasks.length, formatHoursShort(projMinutes)]),
  ];

  // 先写目标再写结论
  if (targetMilestone?.goal) lines.push('', _t('## 阶段目标'), targetMilestone.goal);
  if (targetMilestone?.summary) {
    lines.push('', _t('## 阶段性总结'), targetMilestone.summary);
  } else if (!targetMilestone && project.milestones.some((m) => m.goal || m.summary)) {
    lines.push('', _t('## 各阶段总结'));
    for (const ms of project.milestones) {
      const text = ms.goal ? [_t('目标：{0}', [ms.goal]), ms.summary && _t('结论：{0}', [ms.summary])].filter(Boolean).join('；') : ms.summary;
      if (text) lines.push(`- **${ms.title}**（${ms.startDate} ~ ${ms.date}）：${text}`);
    }
  }

  if (deliverables.length > 0) {
    lines.push('', _t('## 交付物与验收情况'));
    for (const d of deliverables) {
      const changedOn = d.statusHistory[d.statusHistory.length - 1]?.date;
      lines.push(`- [${DELIVERABLE_STATUS_LABEL[d.status]}] **${d.title}**${changedOn ? `（${changedOn}）` : ''}${d.outcomeNote ? `：${d.outcomeNote}` : ''}`);
      for (const c of d.criteria) lines.push(`  - [${c.checkedOn ? 'x' : ' '}] ${c.title}${c.checkedOn ? ' · ' + c.checkedOn : ''}`);
      if (d.records?.length) {
        for (const record of d.records) {
          const [title, ...items] = deliveryLines(record, includeLinks, false);
          lines.push('  - ' + title, ...items.map(label => '    - ' + label));
        }
        continue;
      }
      const evidence = [
        ...deliverableMaterials(project, d).filter(m => m.evidence).map(m => reportMaterial(m, includeLinks)),
        ...deliverableNotes(notes, project.id, d.id).filter(n => isNoteEvidence(n, d.id)).map(n => _t('笔记《{0}》', [n.title || '未命名笔记'])),
      ];
      if (evidence.length) lines.push(_t('  - 验收依据（未记录当时版本）'), ...evidence.map(label => '    - ' + label));
    }
  }

  if (doneTasks.length > 0) {
    lines.push('', _t('## 已完成任务'));
    for (const t of doneTasks) {
      lines.push(`- [x] ${t.title}${t.actualMinutes ? ` (${t.actualMinutes}m)` : ''}`);
    }
  }

  if (openTasks.length > 0) {
    lines.push('', _t('## 进行中 / 下一步'));
    for (const t of openTasks) {
      lines.push(`- [ ] ${t.title}`);
    }
  }

  // 相关笔记：单阶段 = 关联到该阶段或其交付物 / 任务；整项目 = 本项目里所有做过关联的笔记
  const relatedNotes = targetMilestone
    ? notesForPhase(notes, project, tasks, targetMilestone.id)
    : notes
        .filter((n) => n.projectId === project.id && n.refs.length > 0)
        .sort((a, b) => b.updatedAt - a.updatedAt);
  if (relatedNotes.length > 0) {
    lines.push('', _t('## 相关笔记'));
    for (const n of relatedNotes) {
      const linkedTo = n.refs
        .map((r) => resolveNoteRef(r, project, tasks)?.label)
        .filter(Boolean)
        .join('、');
      lines.push(`- ${n.title || _t('未命名笔记')}（${isoDateOfTs(n.updatedAt)}${linkedTo ? _t(' · 关联 {0}', [linkedTo]) : ''}）`);
    }
  }

  const resources = [
    ...project.links.filter(l => !l.deliverableOnly).map(l => reportMaterial({ kind: 'link', name: l.label, value: l.url }, includeLinks)),
    ...project.localPaths.filter(l => !l.deliverableOnly).map(l => reportMaterial({ kind: l.kind, name: l.label, value: l.path }, false)),
  ];
  if (resources.length) lines.push('', _t('## 项目资料'), ...resources.map(label => '- ' + label));

  return lines.join('\n');
}

/** 日报里的评级：总分一行，下面三项各一行 */
function gradeMarkdown(g: DayGrade): string[] {
  if (!g.grade) return [_t('- **推进评级**：休息（没有安排、专注和推进）')];
  return [
    _t('- **推进评级**：{0} · {1} 分', [g.grade, g.score]),
    ...gradeTerms(g).map((t) => `  - ${t.label}${t.weight === null ? '' : `（${t.weight}%）`}：${t.text}${t.detail ? `，${t.detail}` : ''}`),
  ];
}

/** past：过去的某天，评级取日结（没有为 null），那天排了几项已经算不回来，完成只写项数 */
export function buildMarkdownDailyReport(
  todayStats: TodayStats,
  projects: Project[],
  review: DailyReview | undefined,
  motif: MotifKey,
  past?: { grade: DayGrade | null },
): string {
  const m = MOTIFS[motif];
  const projMap = new Map(projects.map((p) => [p.id, p.title]));
  const grade = past ? past.grade : todayStats.grade;
  const lines: string[] = [
    _t('# {0} · 每日沉淀报告 ({1})', [m.name, todayStats.todayDate]),
    '',
    ...(grade ? gradeMarkdown(grade) : []),
    _t('- **有效专注**：{0}{1}', [formatHoursShort(todayStats.focusMinutes), todayStats.manualMinutes > 0 ? `（含补记 ${formatHoursShort(todayStats.manualMinutes)}）` : '']),
    _t('- **完成任务**：{0}', [past ? `${todayStats.doneCount} 项` : `${todayStats.doneCount} / ${todayStats.totalCount} (${todayStats.completionRate}%)`]),
    '',
    past ? _t('## 当天完成清单') : _t('## 今日完成清单'),
  ];

  if (todayStats.completedToday.length === 0) {
    lines.push(past ? _t('- 当天没有完成的任务') : _t('- 今日暂无已完成任务'));
  } else {
    for (const task of todayStats.completedToday) {
      const time = task.completedAt ? formatTimeHHMM(task.completedAt) : '--:--';
      const proj = task.projectId ? projMap.get(task.projectId) ?? '' : task.isQuickWin ? 'Quick Win' : _t('日常');
      lines.push(`- \`${time}\` ${task.title}${proj ? `（${proj}）` : ''}`);
    }
  }

  if (reviewWritten(review)) {
    const feeling = [review.mood && MOOD_LABELS[review.mood - 1], review.emotions.join('、')].filter(Boolean).join(' · ');
    lines.push('', _t('## 晚间复盘'));
    if (feeling) lines.push(_t('- **心情**：{0}', [feeling]));
    if (review.winNote) lines.push(_t('- **最有进展**：{0}', [review.winNote]));
    if (review.blockerNote) lines.push(_t('- **卡点复盘**：{0}', [review.blockerNote]));
    if (review.nextStepNote) lines.push(_t('- **明日首步**：{0}', [review.nextStepNote]));
  }

  return lines.join('\n');
}

export function buildIcsExport(tasks: Task[]): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Sandglass//Workbench 2.0//CN',
  ];
  for (const t of tasks) {
    const date = t.scheduledDate ?? t.dueDate;
    if (!date) continue;
    const compactDate = date.replace(/-/g, '');
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${t.id}@sandglass.local`);
    if (t.scheduledStart) {
      const startTime = t.scheduledStart.replace(':', '') + '00';
      const endTime = (t.scheduledEnd ?? t.scheduledStart).replace(':', '') + '00';
      lines.push(`DTSTART:${compactDate}T${startTime}`);
      lines.push(`DTEND:${compactDate}T${endTime}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${compactDate}`);
    }
    lines.push(`SUMMARY:${t.title.replace(/\n/g, ' ')}`);
    if (t.notes) lines.push(`DESCRIPTION:${t.notes.replace(/\n/g, '\\n')}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

/**
 * Renders a crisp 2x HiDPI PNG Daily Artifact Receipt Card directly on an offscreen Canvas.
 */
export function renderDailyArtifactPng(
  card: ReturnType<typeof dailyLayer>,
  motif: MotifKey,
): string {
  const m = MOTIFS[motif];
  const width = 880;
  const g = card.grade;
  // 有评级时在评级下面写三项怎么算
  const terms = g?.grade ? gradeTerms(g) : [];
  const shift = terms.length ? terms.length * 36 + 14 : 0;
  const height = 830 + shift + card.strata.length * 42;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // 颜色全部取自当前主题的暗室色板，导出卡与全屏专注同一气质
  const v = (name: string, fallback: string) => resolveCssColor(`var(${name}, ${fallback})`);
  const bgColor = v('--bg-chamber', '#14110d');
  const ink = v('--ink-on-dark', '#f6f1e7');
  const inkMuted = v('--ink-on-dark-muted', '#b9ad9a');
  const inkAccent = v('--ink-on-dark-accent', '#f0b27a');
  const accent = v('--accent', '#b0602a');
  const displayFont =
    getComputedStyle(document.documentElement).getPropertyValue('--font-display').trim() ||
    '-apple-system, "PingFang SC", sans-serif';
  const sans = '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  const mono = '"SF Mono", Menlo, monospace';
  const radius = motif === 'forest' ? 10 : motif === 'tide' ? 22 : motif === 'meridian' ? 3 : 6;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);

  // 主题底纹：流沙细点阵 / 潮汐底部水光 / 星轨坐标网格
  if (motif === 'forest') {
    ctx.fillStyle = withAlpha(inkAccent, 0.1);
    for (let x = 0; x <= width; x += 48) {
      const h = 64 + Math.sin(x * 0.057) * 24;
      ctx.beginPath();
      ctx.moveTo(x - 25, height);
      ctx.lineTo(x, height - h);
      ctx.lineTo(x + 25, height);
      ctx.fill();
    }
  } else if (motif === 'sandglass') {
    ctx.fillStyle = withAlpha(ink, 0.07);
    for (let gy = 10; gy < height; gy += 16) for (let gx = 10; gx < width; gx += 16) ctx.fillRect(gx, gy, 2, 2);
  } else if (motif === 'tide') {
    const glow = ctx.createRadialGradient(width / 2, height * 1.15, 40, width / 2, height * 1.15, height * 0.9);
    glow.addColorStop(0, withAlpha(accent, 0.35));
    glow.addColorStop(1, withAlpha(accent, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.strokeStyle = withAlpha(ink, 0.06);
    ctx.lineWidth = 1;
    for (let gx = 0; gx <= width; gx += 40) {
      ctx.beginPath();
      ctx.moveTo(gx + 0.5, 0);
      ctx.lineTo(gx + 0.5, height);
      ctx.stroke();
    }
    for (let gy = 0; gy <= height; gy += 40) {
      ctx.beginPath();
      ctx.moveTo(0, gy + 0.5);
      ctx.lineTo(width, gy + 0.5);
      ctx.stroke();
    }
  }

  const pad = 52;
  const inner = width - pad * 2;
  const label = (text: string, x: number, y: number, font: string, color: string, maxWidth = inner) => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(text, x, y, maxWidth);
  };
  label(layerTitle(m, card.today ? _t('今日') : _t('当日')), pad, 80, `600 40px ${displayFont}`, ink);
  ctx.textAlign = 'right';
  label(card.date, width - pad, 74, `22px ${mono}`, inkAccent);
  ctx.textAlign = 'left';
  // 和沙层卡上的徽章同一套深浅：S 实底，A、B 浅底，C 只描边
  const badge = {
    S: { fill: inkAccent, text: bgColor },
    A: { fill: withAlpha(inkAccent, 0.26), text: inkAccent },
    B: { fill: withAlpha(ink, 0.12), text: ink },
    C: { fill: null, text: inkMuted },
  }[g?.grade ?? 'B'];
  const badgeText = g?.grade ? badge.text : inkMuted;
  roundRect(ctx, pad, 115, 68, 58, radius);
  if (badge.fill) {
    ctx.fillStyle = g?.grade ? badge.fill : withAlpha(ink, 0.1);
    ctx.fill();
  } else {
    ctx.strokeStyle = withAlpha(ink, 0.28);
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (g?.grade) {
    label(g.grade, pad + 20, 156, `700 36px ${mono}`, badgeText);
    label(_t('推进评级 · {0} 分', [g.score]), pad + 88, 151, `24px ${sans}`, inkAccent);
  } else {
    label(g ? _t('休息') : '—', g ? pad + 10 : pad + 24, 152, `600 24px ${sans}`, badgeText);
    label(g ? _t('推进评级') : _t('推进评级 · 这天没有评级记录'), pad + 88, 151, `24px ${sans}`, inkAccent);
  }
  terms.forEach((t, i) => {
    const ty = 212 + i * 36;
    label(`${t.label}${t.weight === null ? '' : ` ${t.weight}%`}`, pad, ty, `22px ${sans}`, inkMuted);
    // 卡片只写当天的数字（补记要写，折算规则不写）；太长就截断加省略号，不压扁字
    ctx.font = `22px ${sans}`;
    let text = t.text + (t.key === 'effort' && t.detail ? ` · ${t.detail}` : '');
    if (ctx.measureText(text).width > inner - 110) {
      while (text && ctx.measureText(text + '…').width > inner - 110) text = text.slice(0, -1);
      text += '…';
    }
    label(text, pad + 110, ty, `22px ${sans}`, ink);
  });
  const top = 221 + shift;
  label(card.summary, pad, top, `500 28px ${displayFont}`, ink);
  label(card.today ? _t('今日投入') : _t('当天投入'), pad, top + 69, `22px ${sans}`, inkMuted);
  ctx.textAlign = 'right';
  label(_t('目标 {0} 分钟', [card.goalMinutes]), width - pad, top + 69, `22px ${sans}`, inkMuted);
  ctx.textAlign = 'left';
  ctx.fillStyle = withAlpha(ink, 0.12);
  ctx.fillRect(pad, top + 89, inner, 22);
  let x = pad;
  let y = top + 149;
  for (const seg of card.strata) {
    ctx.fillStyle = resolveCssColor(seg.color);
    ctx.fillRect(x, top + 89, inner * seg.width, 22);
    x += inner * seg.width;
    ctx.fillRect(pad, y - 14, 14, 14);
    label(seg.label, pad + 26, y, `22px ${sans}`, inkMuted, inner - 180);
    ctx.textAlign = 'right';
    label(_t('{0} 分钟', [seg.minutes]), width - pad, y, `22px ${sans}`, inkMuted);
    ctx.textAlign = 'left';
    y += 42;
  }
  y += 16;
  for (const metric of card.metrics) {
    ctx.fillStyle = withAlpha(ink, 0.15);
    ctx.fillRect(pad, y, inner, 1);
    label(metric.label, pad, y + 45, `24px ${sans}`, inkMuted);
    ctx.textAlign = 'right';
    label(metric.value, width - pad, y + 45, `600 34px ${sans}`, ink);
    if (metric.detail) label(metric.detail, width - pad, y + 79, `21px ${sans}`, inkMuted);
    ctx.textAlign = 'left';
    y += 96;
  }
  label(m.exportFooter, pad, height - 32, `16px ${mono}`, inkMuted);
  return canvas.toDataURL('image/png');
}

/** 给 #rrggbb / rgb() 颜色加透明度；其他格式原样返回 */
function withAlpha(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (hex) {
    const n = parseInt(hex[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  const rgb = /^rgba?\(([^,]+),([^,]+),([^,)]+)/.exec(color.trim());
  if (rgb) return `rgba(${rgb[1].trim()}, ${rgb[2].trim()}, ${rgb[3].trim()}, ${alpha})`;
  return color;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
