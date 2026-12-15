// WebView2 supplies the native Windows user agent even when the app is started outside Tauri CLI.
import { t } from '../i18n';
export const isWindows = typeof navigator !== 'undefined' && navigator.userAgent.includes('Windows NT');
if (isWindows && typeof document !== 'undefined') document.documentElement.dataset.platform = 'windows';

export const keys = isWindows
  ? { search: 'Ctrl+K', create: 'Ctrl+N', submit: 'Ctrl+Enter', sidebar: 'Ctrl+B' }
  : { search: '⌘K', create: '⌘N', submit: '⌘↵', sidebar: '⌃⌘S' };
export const fileManager = isWindows ? t('文件资源管理器') : t('访达');
export const trayName = isWindows ? t('系统托盘') : t('macOS 状态栏');
export const pathHint = isWindows ? t('C:\\资料\\项目 或绝对路径') : t('~/Projects/my-repo 或绝对路径');
