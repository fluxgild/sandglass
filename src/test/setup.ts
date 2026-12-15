import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { clearSessionState } from '../hooks/useSessionState';
import { initLocale } from '../i18n';
import { DEFAULT_SETTINGS } from '../data/seed';

// 页面在内存里记住的视角、筛选和本机偏好不跨测试
// 测试断言的是简体中文原文（中文即 key）。默认繁体只在真实运行环境生效，
// 测试里固定回简体，避免 763 个断言因为默认语言变化而失败。
initLocale('zh-Hans');
// 默认设置在真实运行环境是 zh-Hant（繁体）；测试断言简体原文，这里把默认值也固定回简体，
// 这样 store 的初始 settings 与 createSeedSnapshot() 出来的快照都不会把界面切走。
DEFAULT_SETTINGS.locale = 'zh-Hans';

afterEach(() => {
  clearSessionState();
  if (typeof window !== 'undefined') window.localStorage.clear();
});
