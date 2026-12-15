import { useEffect, useId, useRef } from 'react';
import { RotateCcw } from 'lucide-react';
import { useSandglassStore } from '../store/useSandglassStore';
import { useCompletionMotion } from '../theme/completionMotion';
import { isImeKey } from '../utils/ime';

/** 新一轮换了项目或主动收工时，请用户更新上一轮项目的「上次停在」。没动过的输入框显示项目此刻的原文。 */
import { t } from '../i18n';
export function ResumePromptBand() {
  const prompt = useSandglassStore(s => s.resumePrompt);
  const project = useSandglassStore(s => s.projects.find(p => p.id === prompt?.projectId && p.status !== 'done'));
  const edit = useSandglassStore(s => s.editResumeDraft);
  const resolve = useSandglassStore(s => s.resolveResumePrompt);
  const playing = useCompletionMotion();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (prompt && !project) resolve(false);
  }, [project, prompt, resolve]);
  useEffect(() => {
    if (prompt?.reason === 'end-day' && !playing) input.current?.focus();
  }, [playing, prompt?.projectId, prompt?.reason]);

  if (!prompt || !project || playing) return null;
  return (
    <form aria-label={t('更新上次停在')} className="sg-l1 col-span-full flex w-full flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 text-left text-xs"
      onSubmit={e => e.preventDefault()}>
      <label htmlFor={inputId} className="flex min-w-0 max-w-full items-center gap-1.5 text-[var(--ink-secondary)]">
        <RotateCcw size={13} className="shrink-0 text-[var(--accent-ink)]" />
        <span className="truncate font-medium" title={project.title}>{project.title}</span>
        <span className="shrink-0">{t('· 更新上次停在')}</span>
      </label>
      <input id={inputId} ref={input} type="text" maxLength={500} aria-label={project.title + t(' · 上次停在')}
        placeholder={t('停在哪、下次先做什么')}
        className="h-8 min-w-[10rem] flex-1 rounded-[var(--radius-sm)] border border-[var(--hairline-strong)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent)]"
        value={prompt.draft ?? project.resumeNote}
        onChange={e => edit(e.target.value)}
        onKeyDown={e => {
          if (isImeKey(e.nativeEvent)) return;
          if (e.key === 'Enter' || e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            resolve(e.key === 'Enter');
          }
        }} />
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <button type="button" onClick={() => resolve(true)} aria-label={t('保存上次停在')}
          className="h-8 rounded-[var(--radius-btn)] px-2.5 font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-soft)]">{t('保存')}</button>
        <button type="button" onClick={() => resolve(false)}
          className="h-8 rounded-[var(--radius-btn)] px-2 text-[var(--ink-muted)] hover:bg-[var(--bg-hover)]">{t('跳过')}</button>
      </div>
    </form>
  );
}
