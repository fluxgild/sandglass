import { useEffect, useRef } from 'react';
import { LayoutGroup, motion } from 'framer-motion';
import { createPortal } from 'react-dom';
import { EndDayDialog } from '../components/EndDayDialog';
import { Plus } from 'lucide-react';
import { AttentionColumn } from './today/AttentionColumn';
import { useSandglassStore } from '../store/useSandglassStore';
import { PageAction, PageActionButton } from '../components/PageHeaderSlots';
import { useHomeModel, type HomeModel, useHomeEntrance } from './today/useHomeModel';
import { CalmHome } from './today/CalmHome';
import { FocusBand } from './today/FocusBand';
import { SideColumn } from './today/SideColumn';

/* ================================================================
 * 推进态：主视觉缩成焦点带左侧仪表，其余模块按主题动效入场
 * ================================================================ */
import { t } from '../i18n';
function DetailHome({ m }: { m: HomeModel }) {
  const entrance = useHomeEntrance();
  return (
    <motion.div variants={entrance.variants.container} initial={entrance.initial} animate="show" className="flex flex-col gap-8 pb-4">
      <FocusBand m={m} />
      <div className="grid grid-cols-1 items-start gap-8 xl:grid-cols-[minmax(0,1.55fr)_minmax(300px,1fr)]">
        <SideColumn m={m} />
        <AttentionColumn health={m.health} tasks={m.tasks} todayStats={m.todayStats} lookaheadDays={m.settings.deliverableLookaheadDays} variants={m.motion.item} />
      </div>
    </motion.div>
  );
}

/* ================================================================
 * 入口：两种形态 + 滚轮 / 方向键切换
 * ================================================================ */
export function TodayView() {
  const m = useHomeModel();
  const homeMode = m.settings.homeMode;
  const setHomeMode = useSandglassStore((s) => s.setHomeMode);
  const openTaskDialog = useSandglassStore((s) => s.openTaskDialog);
  const arranging = useSandglassStore(s => s.endDay && !s.resumePrompt);
  const closeEndDay = useSandglassStore(s => s.closeEndDay);
  const rootRef = useRef<HTMLDivElement>(null);

  const switchTo = (mode: 'calm' | 'detail') => {
    const scroller = rootRef.current?.closest('main');
    if (scroller) scroller.scrollTop = 0;
    setHomeMode(mode);
  };

  // 滚轮：意境态向下滚进入推进态；推进态在顶部停稳后继续上滚回到意境态
  useEffect(() => {
    const root = rootRef.current;
    const scroller = root?.closest('main') as HTMLElement | null;
    if (!scroller) return;
    let acc = 0;
    const lockedUntil = performance.now() + 700;
    let atTopSince = scroller.scrollTop <= 0 ? performance.now() : Infinity;
    const onScroll = () => {
      if (scroller.scrollTop <= 0) {
        if (atTopSince === Infinity) atTopSince = performance.now();
      } else {
        atTopSince = Infinity;
        acc = 0;
      }
    };
    const onWheel = (e: WheelEvent) => {
      if (e.target instanceof Element && e.target.closest('dialog, [role="dialog"]')) return;
      const now = performance.now();
      if (now < lockedUntil || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (homeMode === 'calm') {
        if (e.deltaY > 0) {
          acc += e.deltaY;
          if (acc > 40) setHomeMode('detail');
        } else acc = 0;
        return;
      }
      if (scroller.scrollTop > 0 || now - atTopSince < 380) {
        acc = 0;
        return;
      }
      if (e.deltaY < 0) {
        acc -= e.deltaY;
        if (acc > 90) setHomeMode('calm');
      } else acc = 0;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el as HTMLElement).isContentEditable)) return;
      if (document.querySelector('[role="dialog"], dialog[open]')) return;
      if (homeMode === 'calm' && e.key === 'ArrowDown') {
        e.preventDefault();
        setHomeMode('detail');
      } else if (homeMode === 'detail' && e.key === 'ArrowUp' && scroller.scrollTop <= 0) {
        e.preventDefault();
        setHomeMode('calm');
      }
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    scroller.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      scroller.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
    };
  }, [homeMode, setHomeMode]);

  return (
    <div ref={rootRef} className={homeMode === 'calm' ? 'h-full' : undefined}>
      <PageAction>
        <PageActionButton icon={Plus} label={t('新建任务')} onClick={() => openTaskDialog()} />
      </PageAction>
      <LayoutGroup id="home">
        {homeMode === 'calm' ? <CalmHome m={m} onExpand={() => switchTo('detail')} /> : <DetailHome m={m} />}
      </LayoutGroup>
      {arranging && createPortal(<EndDayDialog onClose={closeEndDay} />, document.body)}
    </div>
  );
}
