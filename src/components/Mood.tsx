import { Angry, Frown, Laugh, Meh, Smile } from 'lucide-react';
import { MOOD_LABELS, moodColor } from '../domain/dailyReview';

import { t } from '../i18n';
const ICONS = [Angry, Frown, Meh, Smile, Laugh];

/** 心情图标；放在按钮里、旁边已经写了名字时传 named={false} */
export function MoodIcon({ mood, size = 16, onDark = false, named = true }: { mood: number; size?: number; onDark?: boolean; named?: boolean }) {
  const Icon = ICONS[mood - 1];
  return (
    <Icon
      size={size}
      className="shrink-0"
      style={{ color: moodColor(mood, onDark) }}
      {...(named ? { role: 'img', 'aria-label': t('心情{0}', [MOOD_LABELS[mood - 1]]) } : { 'aria-hidden': true })}
    />
  );
}
