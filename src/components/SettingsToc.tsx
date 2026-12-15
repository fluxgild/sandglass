import { useEffect, useRef, useState, type RefObject } from 'react';
import { motion, useReducedMotionConfig } from 'framer-motion';

import { t } from '../i18n';
type TocItem = { el: HTMLElement; label: string };

/**
 * 设置页内目录（2.7.6 U2）：从页面里带 data-toc 的分节生成，不另维护一份列表。
 * 宽的时候是左侧一列、跟着滚动停在顶部；窄的时候收成页面顶部的一行。点击滚到对应位置，滚动时高亮当前所在的一节。
 */
export function SettingsToc({ contentRef }: { contentRef: RefObject<HTMLElement | null> }) {
  const [items, setItems] = useState<TocItem[]>([]);
  const [active, setActive] = useState(0);
  const jump = useRef<{ top: number; phase: 'pending' | 'moving' | 'arrived' } | null>(null);
  const reduceMotion = useReducedMotionConfig();

  // 目录排在内容前面，布局阶段内容的 ref 还没挂上，所以放到 useEffect 里收集
  useEffect(() => {
    const root = contentRef.current;
    if (!root) return;
    setItems(
      [...root.querySelectorAll<HTMLElement>('[data-toc]')].map((el) => ({ el, label: el.dataset.toc ?? '' })),
    );
  }, [contentRef]);

  useEffect(() => {
    const scroller = items[0]?.el.closest('main');
    if (!scroller) return;

    const onScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = scroller;
      if (jump.current) {
        // 页底的两节可能落在同一位置。抵达时保留所选项，离开后再跟随章节。
        if (Math.abs(scrollTop - jump.current.top) <= 1) {
          jump.current.phase = 'arrived';
          return;
        }
        if (jump.current.phase !== 'arrived') {
          jump.current.phase = 'moving';
          return;
        }
        jump.current = null;
      }
      if (scrollTop <= 0) {
        setActive(0);
        return;
      }
      let i = items.length - 1;
      if (scrollTop + clientHeight < scrollHeight - 4) {
        const line = scroller.getBoundingClientRect().top + clientHeight * 0.08;
        while (i > 0 && items[i].el.getBoundingClientRect().top > line) i--;
      }
      setActive(i);
    };
    const takeOver = () => {
      if (!jump.current) return;
      if (jump.current.phase !== 'arrived') scroller.scrollTo({ top: scroller.scrollTop, behavior: 'instant' });
      jump.current = null;
      onScroll();
    };
    const events = new AbortController();
    const options = { passive: true, signal: events.signal };
    scroller.addEventListener('scroll', onScroll, options);
    scroller.addEventListener('scrollend', () => {
      // 新点击尚未开始滚动时，忽略上一次滚动的结束事件。
      if (jump.current?.phase === 'moving') {
        jump.current = null;
        onScroll();
      }
    }, options);
    scroller.addEventListener('wheel', (e) => { if (e.deltaY && !e.ctrlKey) takeOver(); }, options);
    scroller.addEventListener('touchmove', takeOver, options);
    scroller.addEventListener('keydown', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (e.defaultPrevented || target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const scrollKey = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key);
      if (scrollKey || (e.key === ' ' && !target?.closest('button'))) takeOver();
    }, options);
    // 浮层滚动条挂在 body 上，按下时会阻止冒泡。
    document.addEventListener('pointerdown', (e) => {
      if (e.target instanceof Element && e.target.matches('.sg-scroll-thumb')) takeOver();
    }, { ...options, capture: true });
    onScroll();
    return () => events.abort();
  }, [items]);

  // 只滚主区：scrollIntoView 会连带滚动外层 overflow: hidden 的容器，把顶栏顶出窗口
  const go = (i: number) => {
    setActive(i);
    const el = items[i].el;
    const scroller = el.closest('main');
    if (!scroller) return;
    const offset = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 4;
    const top = Math.max(0, Math.min(offset, scroller.scrollHeight - scroller.clientHeight));
    jump.current = { top, phase: Math.abs(scroller.scrollTop - top) <= 1 ? 'arrived' : 'pending' };
    scroller.scrollTo({ top, behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  if (items.length === 0) return null;

  // 两种排法都渲染，由外层容器宽度决定显示哪一种（容器查询，和窗口宽度、侧栏宽度都对得上）
  return (
    <>
      <nav aria-label={t('设置目录')} className="-mx-1 mb-1 flex gap-1 overflow-x-auto pb-1 @min-[940px]:hidden">
        {items.map((it, i) => (
          <button
            key={it.label}
            type="button"
            onClick={() => go(i)}
            aria-current={i === active ? 'location' : undefined}
            className="shrink-0 rounded-[var(--radius-sm)] px-2 py-1 text-xs transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: i === active ? 'var(--ink-primary)' : 'var(--ink-muted)', fontWeight: i === active ? 600 : 500 }}
          >
            {it.label}
          </button>
        ))}
      </nav>
      <nav aria-label={t('设置目录')} className="sticky top-1 hidden flex-col gap-0.5 pt-1 @min-[940px]:flex">
        {items.map((it, i) => (
          <button
            key={it.label}
            type="button"
            onClick={() => go(i)}
            aria-current={i === active ? 'location' : undefined}
            className="relative rounded-[var(--radius-sm)] py-1.5 pl-3 pr-2 text-left text-[12.5px] transition-colors hover:text-[var(--ink-primary)]"
            style={{ color: i === active ? 'var(--ink-primary)' : 'var(--ink-muted)', fontWeight: i === active ? 600 : 500 }}
          >
            {i === active && (
              <motion.span
                layoutId="settings-toc-mark"
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="absolute inset-y-1.5 left-0 w-[2px] rounded-full"
                style={{ background: 'var(--accent)' }}
              />
            )}
            {it.label}
          </button>
        ))}
      </nav>
    </>
  );
}
