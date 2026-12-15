import type { AppSettings, TimerSnapshot } from '../domain/types';
import { timerElapsedSeconds, timerIsActive } from '../platform/timerService';

/** 一段时长拆成「数字 + 单位」，单位用小字 */
import { t } from '../i18n';
export type DurationParts = Array<[value: string, unit: string]>;

/** 小条上的时长：自动是不到 1 小时写分钟、满 1 小时写几小时几分；也可以固定写分钟或小时 */
export function orbDuration(minutes: number, unit: AppSettings['orbUnit']): DurationParts {
  if (unit === 'minutes' || (unit === 'auto' && minutes < 60)) return [[String(minutes), t('分')]];
  if (unit === 'hours') return [[String(Number((minutes / 60).toFixed(2))), 'h']];
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? [[String(h), 'h'], [String(m), 'm']] : [[String(h), 'h']];
}

/** 小条上显示什么：番茄钟是剩余时长 + 进度，正计时是已过时长，不专注时是今天已专注的时长 */
export type OrbFace =
  | { kind: 'idle'; parts: DurationParts; label: string }
  | { kind: 'focus'; minutes: number; parts: DurationParts; progress: number; paused: boolean; label: string };

export function orbFace(timer: TimerSnapshot, focusMinutes: number, unit: AppSettings['orbUnit'], now = Date.now()): OrbFace {
  if (!timerIsActive(timer, now)) {
    const parts = orbDuration(Math.round(focusMinutes), unit);
    return { kind: 'idle', parts, label: t('今天已专注 {0}', [parts.map(([v, u]) => v + u).join('')]) };
  }
  const elapsed = timerElapsedSeconds(timer, now);
  const paused = !timer.running;
  if (timer.mode === 'stopwatch') {
    const minutes = Math.floor(elapsed / 60);
    // 正计时没有终点：进度按一小时走满一次
    return {
      kind: 'focus', minutes, parts: orbDuration(minutes, unit), progress: (elapsed % 3600) / 3600, paused,
      label: t('{0}已过 {1} 分钟', [paused ? '已暂停，' : '正计时，', minutes]),
    };
  }
  const target = Math.max(1, timer.targetSeconds);
  const remaining = Math.max(0, target - elapsed);
  const minutes = Math.ceil(remaining / 60);
  return {
    kind: 'focus',
    minutes,
    parts: orbDuration(minutes, unit),
    progress: Math.min(1, elapsed / target),
    paused,
    label: t('{0}还剩 {1} 分钟', [paused ? '已暂停，' : '专注中，', minutes]),
  };
}

/** 按下后移动超过这么多像素算拖动，不算点击 */
export const ORB_DRAG_THRESHOLD = 4;
