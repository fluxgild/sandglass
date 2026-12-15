import { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { X } from 'lucide-react';
import guideSource from '../../docs/guide.md?raw';
import { Dialog } from './Dialog';
import { ConceptMap } from './ConceptMap';
import { splitGuide, useGuideStore } from '../hooks/useGuide';

import { t } from '../i18n';
export function GuideDialog() {
  const { isOpen, section, close, go } = useGuideStore();
  const sections = useMemo(() => splitGuide(guideSource), []);
  const current = sections[Math.min(section, sections.length - 1)];

  return (
    <Dialog open={isOpen} onClose={close} size="xl" ariaLabel={t('使用指南')}>
      <div className="flex min-h-0 flex-1">
        <nav className="flex w-[180px] shrink-0 flex-col gap-0.5 overflow-y-auto p-3" style={{ background: 'var(--bg-window)', borderRight: '1px solid var(--hairline)' }} aria-label={t('指南目录')}>
          <div className="sg-label mb-2 px-2 pt-1">{t('使用指南')}</div>
          {sections.map((s, i) => {
            const on = s === current;
            return (
              <button
                key={s.title}
                type="button"
                onClick={() => go(i)}
                aria-current={on ? 'page' : undefined}
                className="rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  background: on ? 'var(--bg-surface)' : undefined,
                  color: on ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                  fontWeight: on ? 600 : 500,
                  boxShadow: on ? 'var(--shadow-card)' : undefined,
                }}
              >
                {s.title}
              </button>
            );
          })}
        </nav>
        <div className="relative flex min-w-0 flex-1 flex-col">
          <button type="button" onClick={close} aria-label={t('关闭指南')} className="absolute right-3 top-3 z-10 rounded p-1.5 hover:bg-[var(--bg-hover)]" style={{ color: 'var(--ink-muted)' }}>
            <X size={15} />
          </button>
          <article key={current.title} className="sg-prose sg-guide min-h-0 flex-1 overflow-y-auto px-7 pb-7 pt-5 text-[13.5px]">
            <h2 className="sg-display !mt-0 !text-[20px]">{current.title}</h2>
            {section === 0 && (
              <div className="my-4 rounded-[var(--radius-md)] p-4" style={{ background: 'var(--bg-window)', border: '1px solid var(--hairline)' }}>
                <ConceptMap compact />
              </div>
            )}
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{current.body}</ReactMarkdown>
          </article>
          <div className="flex items-center justify-between px-7 py-3 text-xs" style={{ borderTop: '1px solid var(--hairline)', color: 'var(--ink-muted)' }}>
            <button type="button" disabled={section === 0} onClick={() => go(section - 1)} className="rounded px-2 py-1 hover:bg-[var(--bg-hover)] disabled:invisible">
              ← {sections[section - 1]?.title}
            </button>
            <span className="font-mono-num">
              {section + 1} / {sections.length}
            </span>
            <button type="button" disabled={section >= sections.length - 1} onClick={() => go(section + 1)} className="rounded px-2 py-1 hover:bg-[var(--bg-hover)] disabled:invisible">
              {sections[section + 1]?.title} →
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
