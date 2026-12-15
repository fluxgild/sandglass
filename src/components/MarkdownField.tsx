import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import { CodeXml, Eye } from 'lucide-react';
import './markdownField.css';

import { t } from '../i18n';
const WritingArea = lazy(() => import('./WritingArea'));

export interface MarkdownFieldProps {
  value: string;
  onChange: (text: string) => void;
  label: string;
  placeholder?: string;
  rows?: number;
  className?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
}

export function MarkdownField({ rows = 2, className = 'text-xs', ...props }: MarkdownFieldProps) {
  const field = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; start: number; height: number } | null>(null);
  const [height, setHeight] = useState<number>();
  const [source, setSource] = useState(false);
  const [visible, setVisible] = useState(() => !!props.autoFocus || typeof IntersectionObserver === 'undefined');

  // 很多阶段同时展开时，先挂载接近视口的编辑器。滚走后保留撤销栈和光标。
  useEffect(() => {
    if (visible) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) setVisible(true);
    }, { rootMargin: '360px' });
    observer.observe(field.current!);
    return () => observer.disconnect();
  }, [visible]);

  const measure = () => field.current!.firstElementChild!.getBoundingClientRect().height;
  const resize = (px: number) => {
    const min = Math.ceil(parseFloat(getComputedStyle(field.current!).fontSize || '12') * 1.625 * rows + 12);
    setHeight(Math.max(min, Math.min(Math.round(px), Math.floor(window.innerHeight * 0.7))));
  };
  const hint = source ? t('恢复即时排版') : t('显示 Markdown 原文');

  return <div ref={field} className={'sg-writing ' + className} inert={props.disabled} aria-disabled={props.disabled}
    style={{ '--writing-min': (rows * 1.625) + 'em', '--writing-height': height && 'min(' + height + 'px, 70vh)',
      '--writing-limit': height ? '70vh' : 'min(280px, 45vh)' } as CSSProperties}>
    <div className="sg-writing-area">
      {visible && <Suspense fallback={null}><WritingArea {...props} source={source} /></Suspense>}
    </div>
    <div className="sg-writing-edge">
      <div role="separator" aria-orientation="horizontal" tabIndex={0} aria-label={t('调整') + props.label + t('高度')}
        aria-valuenow={height} aria-valuetext={height ? height + t(' 像素') : t('自动高度')}
        title={t('上下拖动调整高度，双击恢复自动高度')} className="sg-writing-grip"
        onPointerDown={e => {
          if (e.button !== 0 || drag.current) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, start: e.clientY, height: measure() };
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (d?.id === e.pointerId) resize(d.height + e.clientY - d.start);
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onDoubleClick={() => setHeight(undefined)}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === 'Home') setHeight(undefined);
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') resize(measure() + (e.key === 'ArrowUp' ? -32 : 32));
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      />
      <button className="sg-writing-mode" type="button" aria-label={hint} title={hint} aria-pressed={source}
        onMouseDown={e => e.preventDefault()} onClick={() => setSource(!source)}>
        {source ? <Eye size={14}/> : <CodeXml size={14}/>}
      </button>
    </div>
  </div>;
}
