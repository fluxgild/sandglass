import type { DailyReview } from './types';

/** 心情 1–5 的名字，下标 0 是 1 分 */
import { t } from '../i18n';
import { live } from '../i18n/live';

export const MOOD_LABELS = live(() => [t('很差'), t('较差'), t('一般'), t('不错'), t('很好')]) as readonly string[];

/** 情绪标签：固定一组，可以多选 */
/**
 * 情绪值会直接写进每日复盘数据，所以这里保持最终存储值（中文原文），不随界面语言变化。
 * 显示时用 t(e) 包裹即可；切语言不会改变已保存的数据。
 */
export const EMOTIONS = ['平静', '专注', '满足', '兴奋', '焦虑', '疲惫', '烦躁', '低落'] as const;

/** 写了字、选了心情或情绪，都算写了复盘 */
export const reviewWritten = (r: DailyReview | undefined): r is DailyReview =>
  !!r && (r.mood !== null || r.emotions.length > 0 || [r.winNote, r.blockerNote, r.nextStepNote].some((s) => s.trim().length > 0));

/** 心情 1–5 的颜色（各主题的 --mood-N，从红到绿）；深色卡上和浅色字混一下提亮 */
export const moodColor = (mood: number, onDark = false) =>
  onDark ? `color-mix(in srgb, var(--mood-${mood}) 78%, var(--ink-on-dark))` : `var(--mood-${mood})`;
