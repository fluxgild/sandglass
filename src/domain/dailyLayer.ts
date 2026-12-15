import { deliverableTouched } from './deliverables';
import type { TodayStats } from './telemetry';
import { DELIVERABLE_STATUS_LABEL, type DayGrade, type FocusSession, type Project } from './types';
import { isoDateOfTs, shiftIso } from '../utils/date';

/**
 * 界面和导出卡共用同一份项目分钟、目标刻度和四项统计。
 * stats 是那一天的统计（过去的日子按那天的记录算）；grade 今天是实时评级，过去取日结，没有日结为 null。
 */
import { t } from '../i18n';
export function dailyLayer(
  stats: TodayStats,
  projects: Project[],
  goalHours: number,
  day: { sessions: FocusSession[]; grade: DayGrade | null; today: boolean },
) {
  const date = stats.todayDate;
  // 过去的日子按那天日结里的目标画，之后改了每日目标也不变
  const goalMinutes = !day.today && day.grade ? day.grade.goalMinutes : Math.max(60, Math.round(goalHours * 60));
  const scale = Math.max(stats.focusMinutes, goalMinutes);
  const strata = stats.strata.filter((s) => s.minutes > 0).map((s) => ({ ...s, width: s.minutes / scale }));
  const touched = new Set([...strata, ...stats.completedToday].map((s) => s.projectId));
  // 这天换过状态、勾过验收条件或改过的交付物；状态取到这天为止的最后一条记录
  const changed = projects.flatMap((p) => {
    const updated = p.deliverables.filter((d) => deliverableTouched(d, date, date)).map((d) => {
      const upTo = d.statusHistory.filter((h) => h.date <= date);
      return { ...d, status: upTo.length ? upTo[upTo.length - 1].status : d.status };
    });
    if (updated.length) touched.add(p.id);
    return updated;
  }).sort((a, b) => b.updatedAt - a.updatedAt);
  const projectCount = projects.filter((p) => touched.has(p.id)).length;

  const before = shiftIso(date, -7);
  const average = Math.round(day.sessions
    .filter((s) => { const d = isoDateOfTs(s.endedAt); return d >= before && d < date; })
    .reduce((sum, s) => sum + s.durationMinutes, 0) / 7);
  const diff = stats.focusMinutes - average;
  const compare = !stats.focusMinutes ? ''
    : !average ? t('专注 {0} 分钟', [stats.focusMinutes])
    : Math.abs(diff) < 10 ? t('专注和前 7 天平均差不多')
    : t('专注比前 7 天平均{0} {1} 分钟', [diff > 0 ? '多' : '少', Math.abs(diff)]);
  const did = [projectCount && t('推进了 {0} 个项目', [projectCount]), stats.doneCount && t('完成 {0} 项', [stats.doneCount])].filter(Boolean).join('、');
  const summary = [did, compare].filter(Boolean).join('；') || t('{0}没有记录投入或成果', [day.today ? '今天' : '这天']);

  const metrics = [
    { label: '专注', value: t('{0} 分钟', [stats.focusMinutes]), detail: stats.manualMinutes ? t('含补记 {0} 分钟', [stats.manualMinutes]) : '' },
    { label: '完成', value: t('{0} 项', [stats.doneCount]), detail: '' },
    { label: t('推进的项目'), value: t('{0} 个', [projectCount]), detail: '' },
    // 过去的日子只记到日期，分不出先后，不说「最近」
    { label: t('交付变化'), value: t('{0} 项', [changed.length]), detail: !changed.length ? ''
      : day.today ? t('最近更新「{0}」· {1}', [changed[0].title, DELIVERABLE_STATUS_LABEL[changed[0].status]])
      : `「${changed[0].title}」· ${DELIVERABLE_STATUS_LABEL[changed[0].status]}${changed.length > 1 ? t('，还有 {0} 项', [changed.length - 1]) : ''}` },
  ];
  return { date, today: day.today, grade: day.grade, goalMinutes, strata, summary, metrics };
}
