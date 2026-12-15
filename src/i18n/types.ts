/** 支持的界面语言。zh-Hans 为项目原有文案（源语言），其余由字典提供。 */
export type Locale = 'zh-Hant' | 'zh-Hans' | 'en';

export const LOCALES: Locale[] = ['zh-Hant', 'zh-Hans', 'en'];

/** 设置页与首启引导里的语言名称，一律用该语言自己的写法 */
export const LOCALE_LABEL: Record<Locale, string> = {
  'zh-Hant': '繁體中文',
  'zh-Hans': '简体中文',
  en: 'English',
};

/** 语言选择的补充说明，跟着界面语言走 */
export const LOCALE_HINT: Record<Locale, Record<Locale, string>> = {
  'zh-Hant': {
    'zh-Hant': '介面語言',
    'zh-Hans': '界面语言',
    en: 'Interface language',
  },
  'zh-Hans': {
    'zh-Hant': '介面語言',
    'zh-Hans': '界面语言',
    en: 'Interface language',
  },
  en: {
    'zh-Hant': 'Language',
    'zh-Hans': 'Language',
    en: 'Language',
  },
};

export const isLocale = (value: unknown): value is Locale =>
  typeof value === 'string' && (LOCALES as string[]).includes(value);
