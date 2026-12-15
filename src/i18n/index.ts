import { LOCALES, type Locale } from './types';

/**
 * 翻译引擎。
 *
 * 设计：以项目原有简体中文原文作为 key（gettext 风格）。
 * - zh-Hans：直接返回原文，零查表、零行为变化（测试断言的也是原文）。
 * - zh-Hant：查繁体字典（由 OpenCC 从原文生成，覆盖完整）。
 * - en：查英文字典，缺失时回原文——宁可显示中文，也不显示 key 或空白。
 *
 * 增量翻译因此是安全的：没翻到的条目自动退回原文。
 */

type Dict = Record<string, string>;

const dicts: Partial<Record<Locale, Dict>> = {};
let current: Locale = 'zh-Hant';
const listeners = new Set<() => void>();

export function registerDict(locale: Locale, dict: Dict) {
  dicts[locale] = dict;
}

export function getLocale(): Locale {
  return current;
}

function applyHtmlLang(locale: Locale) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale === 'en' ? 'en' : locale === 'zh-Hant' ? 'zh-Hant' : 'zh-CN';
}

export function setLocale(locale: Locale) {
  if (locale === current) return;
  current = locale;
  applyHtmlLang(locale);
  for (const fn of listeners) fn();
}

/** 首帧就设好 html lang，避免中文界面被浏览器按错误语言处理断行与字体 */
export function initLocale(locale: Locale) {
  current = locale;
  applyHtmlLang(locale);
}

export function subscribeLocale(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** 插值：t('已打开 {0}', [path]) */
export type Vars = readonly (string | number | null | undefined)[] | Record<string, string | number | null | undefined>;

function interpolate(text: string, vars?: Vars): string {
  if (!vars) return text;
  if (Array.isArray(vars)) {
    return text.replace(/\{(\d+)\}/g, (whole, i: string) => {
      const v = vars[Number(i)];
      return v === undefined ? whole : String(v);
    });
  }
  return text.replace(/\{(\w+)\}/g, (whole, k: string) => {
    const v = (vars as Record<string, string | number | null | undefined>)[k];
    return v === undefined ? whole : String(v);
  });
}

export function translate(locale: Locale, key: string, vars?: Vars): string {
  if (locale === 'zh-Hans' || !key) return interpolate(key, vars);
  const hit = dicts[locale]?.[key];
  return interpolate(hit ?? key, vars);
}

/** 全局翻译，供 .ts 业务逻辑与非组件代码使用（组件内也用它，避免 hook 改造成本） */
export function t(key: string, vars?: Vars): string {
  return translate(current, key, vars);
}

/** 明确指定语言的翻译，用于导出、通知这类不跟随当前界面的场景 */
export function tIn(locale: Locale, key: string, vars?: Vars): string {
  return translate(locale, key, vars);
}

export function hasDict(locale: Locale): boolean {
  return dicts[locale] !== undefined;
}

export function dictSize(locale: Locale): number {
  return Object.keys(dicts[locale] ?? {}).length;
}

export function localeList(): Locale[] {
  return [...LOCALES];
}
