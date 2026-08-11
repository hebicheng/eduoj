import { useSyncExternalStore } from 'react';
import {
  getLanguageCatalog,
  getLanguageKeys,
  subscribeLanguageCatalog,
  type LanguageOption,
} from '../utils/languageCatalog';

/**
 * 订阅后端下发的语言目录。
 * 首屏返回内置兜底目录，GET /api/languages 到达后自动触发重渲染。
 */
export function useLanguageCatalog(): LanguageOption[] {
  return useSyncExternalStore(subscribeLanguageCatalog, getLanguageCatalog, getLanguageCatalog);
}

/** 只关心 key 列表时用这个（引用稳定，可直接进依赖数组） */
export function useLanguageKeys(): string[] {
  return useSyncExternalStore(subscribeLanguageCatalog, getLanguageKeys, getLanguageKeys);
}
