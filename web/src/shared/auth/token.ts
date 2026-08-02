// 只负责 token 的存取，被 shared/api/http.ts（读取，用于加 Authorization 头）
// 和 shared/auth/session.ts（登录写入 / 登出清除）共同依赖，避免二者相互 import 造成循环依赖。

const TOKEN_KEY = 'eduoj_token';

export function getToken(): string | null {
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string) {
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  window.localStorage.removeItem(TOKEN_KEY);
}
