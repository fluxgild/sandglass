import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

/**
 * 侧栏右缘的竖向拖动条：按住左右拖改宽度，双击复原，聚焦后左右键微调。
 * 只上报「按下时宽度 + 位移」的原始值，吸附、收起、限制范围由使用方决定。
 */
import { t } from '../i18n';
export function ResizeHandle({
  label,
  value,
  min,
  max,
  onDrag,
  onDragEnd,
  onReset,
  onStep,
  title = t('拖动调整宽度，双击恢复默认'),
  className = '',
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onDrag: (raw: number) => void;
  onDragEnd: (raw: number) => void;
  onReset: () => void;
  onStep: (delta: number) => void;
  title?: string;
  className?: string;
}) {
  const start = useRef<{ x: number; w: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const finish = (e: ReactPointerEvent<HTMLDivElement>, commit: boolean) => {
    const s = start.current;
    if (!s) return;
    start.current = null;
    setDragging(false);
    document.documentElement.classList.remove('sg-col-resizing');
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    onDragEnd(commit ? s.w + e.clientX - s.x : s.w);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      title={title}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        start.current = { x: e.clientX, w: value };
        e.currentTarget.setPointerCapture(e.pointerId);
        // 拖动途中鼠标可能离开细条：整页保持拖动光标、不选中文字
        document.documentElement.classList.add('sg-col-resizing');
        setDragging(true);
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (s) onDrag(s.w + e.clientX - s.x);
      }}
      onPointerUp={(e) => finish(e, true)}
      onPointerCancel={(e) => finish(e, false)}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        onStep(e.key === 'ArrowLeft' ? -16 : 16);
      }}
      className={`group absolute inset-y-0 -right-[4px] z-20 w-[7px] cursor-col-resize outline-none ${className}`}
    >
      <span
        className="absolute inset-y-0 left-[3px] w-px transition-colors group-hover:bg-[var(--accent)] group-focus-visible:bg-[var(--accent)]"
        style={{ background: dragging ? 'var(--accent)' : undefined }}
      />
    </div>
  );
}
