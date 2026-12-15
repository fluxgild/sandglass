import { getLocale } from './index';

/**
 * 模块级文案对象（导航名、状态名、主题语汇……）在 import 时就求值了，
 * 切语言不会重新计算。用 live() 包一层 Proxy，每次读取时用当前语言重新构造。
 *
 *   export const NAV_LABEL = live(() => ({ today: t('首页'), ... }));
 *
 * 读、写、展开、Object.keys 都照常工作；只是每次拿到的都是当下语言的版本。
 */
export function live<T extends object>(factory: () => T): T {
  let cached: T | undefined;
  let cachedLocale = '';
  const current = (): T => {
    const locale = getLocale();
    if (!cached || cachedLocale !== locale) {
      cached = factory();
      cachedLocale = locale;
    }
    return cached;
  };
  return new Proxy({} as T, {
    get(_target, prop) {
      return Reflect.get(current(), prop);
    },
    has(_target, prop) {
      return Reflect.has(current(), prop);
    },
    ownKeys() {
      return Reflect.ownKeys(current());
    },
    getOwnPropertyDescriptor(_target, prop) {
      const desc = Reflect.getOwnPropertyDescriptor(current(), prop);
      // Proxy 不变量要求可配置
      return desc ? { ...desc, configurable: true } : undefined;
    },
    set(_target, prop, value) {
      return Reflect.set(current(), prop, value);
    },
  });
}
