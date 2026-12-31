import { appHref } from './basePath';

/** 与 index.html / PageLoading.css 共用同一张图，保留子路径前缀。 */
export const DEFAULT_SITE_MARK = appHref('/favicon.svg?v=fold');

/** 估算站名文本宽度（单位 em）：ASCII 按 0.62em，CJK 按 1em */
export function estimateTextWidth(name: string, fontSize: number): number {
  let units = 0;
  for (const ch of name) {
    units += /[\x00-\x7F]/.test(ch) ? 0.62 : 1;
  }
  return units * fontSize;
}

/**
 * 按可用宽度计算站名字号（菜单栏 / 登录页品牌）：
 * 从 17px 起按需递减，最小 9px，保证完整显示不换行不省略。
 */
export function fitBrandFontSize(name: string, available: number): number {
  let size = 17;
  while (size > 9 && estimateTextWidth(name, size) > available) size -= 0.5;
  return size;
}

/** 品牌站名拆分：以 OJ 结尾（不区分大小写）时返回前缀 + 高亮片段（如 EduOJ → Edu | OJ）；否则整名无高亮 */
export function splitBrand(name: string): { prefix: string; accent: string | null } {
  if (/oj$/i.test(name)) {
    return { prefix: name.slice(0, -2), accent: name.slice(-2) };
  }
  return { prefix: name, accent: null };
}

/** 站点公开信息变更事件名：系统设置保存后广播，全局（菜单栏/登录页/favicon）立即刷新 */
export const SITE_CHANGED_EVENT = 'eduoj:site-changed';
