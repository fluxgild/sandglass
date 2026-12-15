import { useState } from 'react';
import { Segmented } from '../components/Segmented';
import { motion } from 'framer-motion';
import { Plus } from 'lucide-react';
import { PageAction, PageActionButton } from '../components/PageHeaderSlots';
import { useSessionState } from '../hooks/useSessionState';
import { useTaskDefaults } from '../hooks/useTaskDefaults';
import { useSandglassStore } from '../store/useSandglassStore';
import { todayIso } from '../utils/date';
import { DayPanel } from './calendar/DayPanel';
import { GanttView } from './calendar/GanttView';
import { MonthView } from './calendar/MonthView';
import { WeekView } from './calendar/WeekView';

import { t } from '../i18n';
export type CalendarMode = 'gantt' | 'week' | 'month';
const TABS: Array<{ key: CalendarMode; label: string }> = [
  { key: 'gantt', label: t('甘特') },
  { key: 'week', label: '周' },
  { key: 'month', label: '月' },
];

/** 甘特时间轴页：页签「甘特 | 周 | 月」，周和月翻到哪、右侧打开哪天换页再回来还在 */
export function CalendarView() {
  const openTaskDialog = useSandglassStore((s) => s.openTaskDialog);
  const [viewMode, setViewMode] = useSessionState<CalendarMode>('calendar.viewMode', 'gantt');
  const [anchor, setAnchor] = useSessionState('calendar.anchor', () => todayIso());
  const [day, setDay] = useSessionState<string | null>('calendar.day', null);

  useTaskDefaults(viewMode === 'gantt' ? undefined : null, undefined, day);
  const [expanded, setExpanded] = useSessionState<string | null>('calendar.dayPhase', null);
  const [phaseSelection, setPhaseSelection] = useState(0);
  function changeMode(mode: CalendarMode) {
    if (mode === viewMode) return;
    if (day && mode !== 'gantt') setAnchor(day);
    setViewMode(mode);
  }
  const tabs = <Segmented label={t('时间轴视图')} value={viewMode} options={TABS} onChange={changeMode} />;

  if (viewMode === 'gantt') return <GanttView tabs={tabs} />;
  function closeDay() {
    document.getElementById('calendar-date-' + day)?.focus({ preventScroll: true });
    setDay(null);
    setExpanded(null);
  }
  const props = {
    tabs,
    anchor,
    setAnchor: (date: string) => {
      setAnchor(date);
      setDay(null);
      setExpanded(null);
    },
    selectedDay: day,
    onPickDay: (date: string | null, projectId?: string, phaseId?: string) => {
      setDay(date);
      if (phaseId) setPhaseSelection((n) => n + 1);
      setExpanded(projectId && phaseId ? JSON.stringify([projectId, phaseId]) : null);
    },
    panel: day && <DayPanel key={day} date={day} phaseSelection={phaseSelection} expanded={expanded} setExpanded={setExpanded} onClose={closeDay} />,
  };
  return (
    <motion.div className="@container flex flex-col gap-3">
      <PageAction>
        <PageActionButton icon={Plus} label={t('新建任务')} onClick={() => openTaskDialog()} />
      </PageAction>
      {viewMode === 'week' ? <WeekView {...props} /> : <MonthView {...props} />}
    </motion.div>
  );
}
