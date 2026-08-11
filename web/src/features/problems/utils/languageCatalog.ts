/**
 * 语言目录运行时缓存。
 *
 * 数据源：后端 GET /api/languages（最终对齐判题机 registry.go）。
 * App 启动时拉取一次并写入这里，之后 code.ts 的 toJudgerKey/toDisplayKey/judgerKeyToMonaco
 * 等同步函数都读这份缓存，组件无需改成异步。
 *
 * FALLBACK_LANGUAGES 只在「接口尚未返回」或「接口失败」时兜底，保证首屏和离线可用；
 * 它不是第二份事实源，新增语言请改后端 LanguageCatalog.java。
 */

import type { LanguageOption } from '../../../shared/types';

export type { LanguageOption };

/** 接口未就绪时的兜底目录（与后端 LanguageCatalog.java 保持一致） */
export const FALLBACK_LANGUAGES: LanguageOption[] = [
  { key: 'c', displayName: 'C', monaco: 'c', fileExtension: '.c', compilerLabel: 'gcc -O2 -std=c11' },
  { key: 'cpp17', displayName: 'C++17', monaco: 'cpp', fileExtension: '.cpp', compilerLabel: 'g++ -O2 -std=c++17' },
  { key: 'java21', displayName: 'Java 21', monaco: 'java', fileExtension: '.java', compilerLabel: 'OpenJDK 21 (javac)' },
  { key: 'python3', displayName: 'Python 3', monaco: 'python', fileExtension: '.py', compilerLabel: 'CPython 3' },
  { key: 'go', displayName: 'Go', monaco: 'go', fileExtension: '.go', compilerLabel: 'go build' },
];

let catalog: LanguageOption[] = FALLBACK_LANGUAGES;
let keys: string[] = FALLBACK_LANGUAGES.map((l) => l.key);
let byKey = new Map(FALLBACK_LANGUAGES.map((l) => [l.key, l]));
let byDisplay = new Map(FALLBACK_LANGUAGES.map((l) => [l.displayName, l]));

const listeners = new Set<() => void>();

function rebuild(list: LanguageOption[]) {
  catalog = list;
  keys = list.map((l) => l.key);
  byKey = new Map(list.map((l) => [l.key, l]));
  byDisplay = new Map(list.map((l) => [l.displayName, l]));
}

/** 写入后端下发的语言目录；空数组视为无效，保留当前目录 */
export function setLanguageCatalog(list: LanguageOption[] | null | undefined) {
  if (!Array.isArray(list) || list.length === 0) return;
  const valid = list.filter((l) => l && typeof l.key === 'string' && l.key);
  if (valid.length === 0) return;
  rebuild(valid.map((l) => ({
    key: l.key,
    displayName: l.displayName || l.key,
    monaco: l.monaco || 'plaintext',
    fileExtension: l.fileExtension || '.txt',
    compilerLabel: l.compilerLabel || '',
  })));
  listeners.forEach((fn) => fn());
}

/** 当前语言目录（引用稳定，仅在 setLanguageCatalog 后变化，可直接作为 useSyncExternalStore 快照） */
export function getLanguageCatalog(): LanguageOption[] {
  return catalog;
}

/** 当前全部语言 key（引用稳定） */
export function getLanguageKeys(): string[] {
  return keys;
}

export function findByKey(key: string): LanguageOption | undefined {
  return byKey.get(key);
}

export function findByDisplay(displayName: string): LanguageOption | undefined {
  return byDisplay.get(displayName);
}

/** 订阅目录变更，返回取消订阅函数（供 useSyncExternalStore 使用） */
export function subscribeLanguageCatalog(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
