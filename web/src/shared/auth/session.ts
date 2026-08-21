import type { User } from '../types';
import { ApiError, http } from '../api/http';
import { clearToken, getToken, setToken } from './token';

interface LoginResponse {
  user: User;
  token: string;
}

/** POST /api/auth/login —— 账号密码登录，成功后落 token，后续请求自动带 Authorization 头 */
async function login(username: string, password: string, captchaVerification: string): Promise<User> {
  const result = await http.post<LoginResponse>('/api/auth/login', { username, password, captchaVerification });
  setToken(result.token);
  return result.user;
}

/** POST /api/auth/logout —— 让后端也失效 token，再清本地存储 */
async function logout(): Promise<void> {
  try {
    if (getToken()) await http.post('/api/auth/logout');
  } finally {
    clearToken();
  }
}

/**
 * GET /api/auth/me —— 刷新页面后用本地 token 换取当前登录用户。
 * - 无 token：返回 null（未登录）。
 * - 后端明确 401（token 失效）：清本地 token，返回 null。
 * - 网络错误 / 超时等瞬时失败：保留 token，仅返回 null，避免硬刷新时 MSW Service Worker
 *   重注册等瞬态异常误杀会话；并自动重试一次以在 SW 就绪后恢复。
 */
async function me(retry = true): Promise<User | null> {
  if (!getToken()) return null;
  try {
    return await http.get<User>('/api/auth/me');
  } catch (error) {
    // 仅"token 确实失效"才清本地登录态；瞬时失败一律保留 token 以便重试恢复。
    if (error instanceof ApiError && error.status === 401) {
      clearToken();
      return null;
    }
    if (retry) {
      await new Promise((resolve) => window.setTimeout(resolve, 400));
      return me(false);
    }
    return null;
  }
}

export const session = { login, logout, me };
