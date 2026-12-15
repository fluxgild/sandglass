import { Component, type ErrorInfo, type ReactNode } from 'react';

/** 根级兜底：渲染出错时给出说明和重新加载，而不是整窗白屏。数据已按防抖落盘，重新加载会从本地读回 */
import { t } from '../i18n';
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(t('[sandglass] 渲染出错'), error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="flex h-screen items-center justify-center p-8" style={{ background: 'var(--bg-window)', color: 'var(--ink-primary)' }}>
        <div className="w-full max-w-[460px] rounded-[var(--radius-xl)] p-6" style={{ background: 'var(--bg-surface)', border: '1px solid var(--hairline-strong)' }}>
          <h1 className="text-[15px] font-semibold">{t('界面出了点问题')}</h1>
          <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
            {t('数据保存在本机，重新加载会从本地读回。如果反复出现，可以把下面的错误信息贴到 GitHub issue 里。')}
          </p>
          <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap rounded-[var(--radius-md)] p-3 text-[11px]" style={{ background: 'var(--badge-bg)', color: 'var(--ink-secondary)' }}>
            {error.message || String(error)}
          </pre>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 h-8 rounded-[var(--radius-btn)] px-3 text-xs font-semibold"
            style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
          >
            {t('重新加载')}
          </button>
        </div>
      </div>
    );
  }
}
