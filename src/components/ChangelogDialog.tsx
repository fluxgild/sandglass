import { useMemo, useState, type AnchorHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUpRight, X } from 'lucide-react';
import changelogSource from '../../CHANGELOG.md?raw';
import { Dialog } from './Dialog';
import { parseChangelog, versionLabel } from '../utils/changelog';
import { APP_VERSION } from '../platform/updateService';
import { desktopBridge } from '../platform/desktop';

import { t } from '../i18n';
const RELEASES = 'https://github.com/Zhong0118/sandglass/releases';

// 正文里的链接交给系统浏览器打开，不在应用窗口里跳走
function ExternalLink({ href, children }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        if (href) void desktopBridge.openExternal(href);
      }}
    >
      {children}
    </a>
  );
}

/** 应用内的更新日志：内容随安装包打包（来自 CHANGELOG.md），不联网 */
export function ChangelogDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const versions = useMemo(() => parseChangelog(changelogSource), []);
  const [picked, setPicked] = useState(0);
  const current = versions[Math.min(picked, versions.length - 1)];
  if (!current) return null;

  return createPortal(
    <Dialog open={open} onClose={onClose} size="xl" ariaLabel={t('更新日志')}>
      <div className="flex min-h-0 flex-1">
        <nav className="flex w-[180px] shrink-0 flex-col gap-0.5 overflow-y-auto p-3" style={{ background: 'var(--bg-window)', borderRight: '1px solid var(--hairline)' }} aria-label={t('版本')}>
          <div className="sg-label mb-2 px-2 pt-1">{t('更新日志')}</div>
          {versions.map((v, i) => {
            const on = v === current;
            return (
              <button
                key={v.version}
                type="button"
                onClick={() => setPicked(i)}
                aria-current={on ? 'page' : undefined}
                className="flex items-baseline justify-between gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  background: on ? 'var(--bg-surface)' : undefined,
                  color: on ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                  fontWeight: on ? 600 : 500,
                  boxShadow: on ? 'var(--shadow-card)' : undefined,
                }}
              >
                <span className="num">{versionLabel(v.version)}</span>
                <span className="num text-[11px] font-normal" style={{ color: 'var(--ink-muted)' }}>
                  {v.date.length === 10 ? v.date.slice(5) : v.date}
                </span>
              </button>
            );
          })}
        </nav>
        <div className="relative flex min-w-0 flex-1 flex-col">
          <button type="button" onClick={onClose} aria-label={t('关闭更新日志')} className="absolute right-3 top-3 z-10 rounded p-1.5 hover:bg-[var(--bg-hover)]" style={{ color: 'var(--ink-muted)' }}>
            <X size={15} />
          </button>
          <article key={current.version} className="sg-prose sg-guide min-h-0 flex-1 overflow-y-auto px-7 pb-7 pt-5 text-[13.5px]">
            <h2 className="sg-display !mt-0 flex items-center gap-2 !text-[20px]">
              {versionLabel(current.version)}
              {current === versions[0] && <span className="sg-chip">{t('最新')}</span>}
              {current.version === APP_VERSION && <span className="sg-chip">{t('当前版本')}</span>}
            </h2>
            <p className="num !mt-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
              {current.date}
              {current.note && ` · ${current.note}`}
            </p>
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ExternalLink }}>
              {current.body}
            </ReactMarkdown>
          </article>
          <div className="flex items-center justify-between px-7 py-3 text-xs" style={{ borderTop: '1px solid var(--hairline)', color: 'var(--ink-muted)' }}>
            <span>
              {t('当前安装')} <span className="num">v{APP_VERSION}</span>
            </span>
            <button type="button" onClick={() => void desktopBridge.openExternal(RELEASES)} className="flex items-center gap-1 rounded px-2 py-1 hover:bg-[var(--bg-hover)]">
              GitHub Releases
              <ArrowUpRight size={12} />
            </button>
          </div>
        </div>
      </div>
    </Dialog>,
    document.body,
  );
}
