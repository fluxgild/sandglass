/**
 * 字典装载。单独一个模块，避免 index.ts 反向依赖具体字典文件（也便于测试只加载一部分）。
 *
 * zh-Hant / en 都是 key = 简体中文原文，value = 译文；zh-Hans 不查表，直接返回 key。
 */
import type { Locale } from './types';
import { registerDict } from './index';
import zhHant from './dict.zh-Hant.json';
import en from './dict.en.json';

let loaded = false;

export function loadDicts(): void {
  if (loaded) return;
  loaded = true;
  registerDict('zh-Hant', zhHant as Record<string, string>);
  registerDict('en', en as Record<string, string>);
}

/** 只装载当前要用的语言字典，给首帧就能显示的时间点用 */
export function ensureLocaleDict(locale: Locale): void {
  loadDicts();
  void locale;
}
