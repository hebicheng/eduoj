import { appBase, appHref } from './basePath';

export function normalizeAppPath(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '/';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function currentAppRoute(): string {
  const { pathname, search } = window.location;
  const path = pathname === appBase || pathname.startsWith(appBase + '/')
    ? pathname.slice(appBase.length) : pathname;
  return (path || '/') + search;
}

/**
 * 全局离开守卫（编辑页未保存修改保护）：
 * - 编辑页通过 setLeaveGuard 注册/注销"是否有未保存修改"（见 shared/hooks/useLeaveGuard）
 * - navigate() 在 pathname 变化且守卫生效时拦截，广播 onRouteBlocked 交由上层确认
 * - 确认后调用 forceNavigate 绕过守卫真正导航
 */
let leaveGuard: (() => boolean) | null = null;
const routeBlockedListeners = new Set<(target: string) => void>();

export function setLeaveGuard(fn: (() => boolean) | null) {
  leaveGuard = fn;
}

/** 当前是否有未保存修改（编辑页注册的守卫返回 true） */
export function hasPendingLeave(): boolean {
  return leaveGuard ? leaveGuard() : false;
}

/** 监听"导航被未保存修改拦截"，返回取消订阅函数 */
export function onRouteBlocked(fn: (target: string) => void): () => void {
  routeBlockedListeners.add(fn);
  return () => { routeBlockedListeners.delete(fn); };
}

/** 通知"导航被拦截"（供 App 层 popstate 回滚后触发确认） */
export function notifyRouteBlocked(target: string) {
  routeBlockedListeners.forEach((fn) => fn(target));
}

function performNavigation(path: string, options: { replace?: boolean }) {
  const current = currentAppRoute();
  if (current === path) return;
  history[options.replace ? 'replaceState' : 'pushState']({}, '', appHref(path));
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function navigate(path: string, options: { replace?: boolean } = {}) {
  const next = normalizeAppPath(path);
  const current = currentAppRoute();
  if (current === next) return;
  // 仅 pathname 变化视为"离开当前页面"；同页 query 调整（如 ?tab=、移除 fresh）不拦截
  const nextPath = next.split('?')[0];
  const currentPath = current.split('?')[0];
  if (leaveGuard?.() && nextPath !== currentPath) {
    notifyRouteBlocked(next);
    return;
  }
  performNavigation(next, options);
}

/** 用户确认放弃未保存修改后强制导航（绕过守卫，避免 popstate 回滚死循环） */
export function forceNavigate(path: string, options: { replace?: boolean } = {}) {
  leaveGuard = null;
  performNavigation(normalizeAppPath(path), options);
}

/**
 * 用户个人主页链接（/profile?userId=<id>）。
 * 个人主页以数字 userId 定位，mock 环境的字符串 id（如 u-stu）无法解析，返回 null 不跳转，避免坏链接。
 */
export function profileHref(userId: string | number | null | undefined): string | null {
  if (userId === null || userId === undefined) return null;
  const raw = String(userId).trim();
  return /^\d+$/.test(raw) ? `/profile?userId=${raw}` : null;
}

export function isKnownRoute(route: string) {
  if (route === '/' || route === '/login' || route.startsWith('/verify-email')) return true;
  if (route.startsWith('/forgot-password') || route.startsWith('/reset-password')
    || route.startsWith('/register') || route.startsWith('/activate')) return true;
  if (route.startsWith('/problems')) return true;
  if (route.startsWith('/contests') || route.startsWith('/contest/')) return true;
  if (route.startsWith('/practices') || route.startsWith('/practice/')) return true;
  if (route.startsWith('/collections')) return true;
  if (route.startsWith('/courses') || route.startsWith('/course')) return true;
  if (route.startsWith('/homework') || route.startsWith('/homeworks')) return true;
  if (route.startsWith('/exam') || route.startsWith('/exams')) return true;
  if (route.startsWith('/ranking')) return true;
  if (route.startsWith('/submissions')) return true;
  if (route.startsWith('/profile')) return true;
  if (route.split('?')[0] === '/feedback') return true;
  if (route.startsWith('/favorites')) return true;
  if (route.startsWith('/notifications')) return true;
  if (route.startsWith('/activities')) return true;
  if (route.startsWith('/teacher')) return true;
  if (route.startsWith('/admin')) return true;
  if (route.startsWith('/super')) return true;
  return false;
}
