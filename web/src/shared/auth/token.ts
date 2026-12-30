import { appBase } from '../lib/basePath';
// 只负责 token 的存取，被 shared/api/http.ts（读取，用于加 Authorization 头）
// 和 shared/auth/session.ts（登录写入 / 登出清除）共同依赖，避免二者相互 import 造成循环依赖。

const TOKEN_KEY = appBase + 'eduoj_token';
const REFRESH_KEY = appBase + 'eduoj_refresh';

export function getToken(): string | null {
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string) {
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  window.localStorage.removeItem(TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  return window.localStorage.getItem(REFRESH_KEY);
}

export function setRefreshToken(token: string) {
  window.localStorage.setItem(REFRESH_KEY, token);
}

export function clearRefreshToken() {
  window.localStorage.removeItem(REFRESH_KEY);
}

/** 同时清除 access + refresh（登出 / 续期失败跳转登录时调用） */
export function clearAllTokens() {
  clearToken();
  clearRefreshToken();
}
