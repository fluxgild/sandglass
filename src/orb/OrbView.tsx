import { isWindows } from '../platform/system';
import { Fragment, useRef } from 'react';
import { Pause } from 'lucide-react';
import { MotifIcon } from '../components/MotifIcon';
import type { MotifKey } from '../domain/types';
import { ORB_DRAG_THRESHOLD, type DurationParts, type OrbFace } from './orbFace';

/** 数字和单位同一行，不折行；单位用小号灰字 */
import { t } from '../i18n';
function Duration({ parts, color }: { parts: DurationParts; color?: string }) {
  return (
    <span className="font-mono-num shrink-0 whitespace-nowrap font-semibold" style={{ color: color ?? 'var(--ink-primary)' }}>
      {parts.map(([value, unit]) => (
        <Fragment key={unit}>
          {value}
          <span className="ml-px mr-0.5 text-[10px] font-medium last:mr-0" style={{ color: 'var(--ink-muted)' }}>
            {unit}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/**
 * 悬浮小条（2.7.7 U7）：工作台收起后留在「流沙」标记处（拖过就在拖到的地方），系统毛玻璃底 + 主题色淡淡一层，鼠标移上去更实。
 * 点一下展开工作台；按住移动超过几像素算拖动，交给窗口拖动；右键出菜单。
 */
export function OrbView({
  face,
  motif,
  onRestore,
  onDragStart,
  onMenu,
}: {
  face: OrbFace;
  motif: MotifKey;
  onRestore: () => void;
  onDragStart: () => void;
  onMenu: () => void;
}) {
  const press = useRef<{ id: number; x: number; y: number } | null>(null);
  const focus = face.kind === 'focus' ? face : null;
  const muted = focus?.paused ? 'var(--ink-muted)' : undefined;

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={t('{0}。点击展开工作台', [face.label])}
      title={face.label}
      className={isWindows ? 'sg-orb sg-orb-windows' : 'sg-orb'}
      onPointerDown={(e) => {
        if (e.button !== 0 || e.isPrimary === false) return;
        // WebView2 的第一帧移动就可能越过整个小条，让数字外层持续接收事件。
        if (isWindows) e.currentTarget.setPointerCapture(e.pointerId);
        press.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (!p || p.id !== e.pointerId || Math.hypot(e.clientX - p.x, e.clientY - p.y) <= ORB_DRAG_THRESHOLD) return;
        press.current = null;
        onDragStart();
      }}
      onPointerUp={(e) => {
        const p = press.current;
        if (!p || p.id !== e.pointerId) return;
        press.current = null;
        if (isWindows && Math.hypot(e.clientX - p.x, e.clientY - p.y) > ORB_DRAG_THRESHOLD) return;
        onRestore();
      }}
      onPointerCancel={(e) => {
        if (press.current?.id === e.pointerId) press.current = null;
      }}
      onLostPointerCapture={(e) => {
        if (press.current?.id === e.pointerId) press.current = null;
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        press.current = null;
        onMenu();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onRestore();
        }
      }}
    >
      {focus?.paused ? (
        <Pause size={13} strokeWidth={2.2} style={{ color: muted }} aria-hidden />
      ) : (
        <MotifIcon motif={motif} size={14} className="shrink-0 text-[var(--accent)]" />
      )}
      {focus ? (
        <>
          <span className="text-[13px]">
            <Duration parts={focus.parts} color={muted} />
          </span>
          {/* 进度条占剩下的宽度，时长长了它就短一些 */}
          <span className="ml-auto h-[3px] min-w-[8px] max-w-[28px] flex-1 overflow-hidden rounded-full" style={{ background: 'var(--hairline-strong)' }} aria-hidden>
            <span
              className="block h-full rounded-full"
              style={{ width: `${Math.round(focus.progress * 100)}%`, background: muted ?? 'var(--accent)', transition: 'width 600ms linear' }}
            />
          </span>
        </>
      ) : (
        <span className="flex items-baseline gap-1 whitespace-nowrap text-[12px] font-medium" style={{ color: 'var(--ink-secondary)' }}>
          今天
          <Duration parts={face.parts} />
        </span>
      )}
    </div>
  );
}
