import type { User } from '../types';
import { ApiError, http } from '../api/http';
import { clearAllTokens, getRefreshToken, getToken, setRefreshToken, setToken } from './token';

interface LoginResponse {
  user: User;
  token: string;
  refreshToken: string;
}

/** POST /api/auth/login —— 账号密码登录，成功后落 access + refresh token；remember=true 时 refresh 有效期 30 天 */
async function login(username: string, password: string, captchaVerification: string, remember: boolean): Promise<User> {
  const result = await http.post<LoginResponse>('/api/auth/login', { username, password, captchaVerification, remember });
  setToken(result.token);
  if (result.refreshToken) setRefreshToken(result.refreshToken);
  return result.user;
}

/** POST /api/auth/logout —— 让后端也失效 token（含 refresh），再清本地存储 */
async function logout(): Promise<void> {
  try {
    if (getToken()) {
      const refresh = getRefreshToken();
      await http.post('/api/auth/logout', refresh ? { refreshToken: refresh } : undefined);
    }
  } finally {
    clearAllTokens();
  }
}

/**
 * GET /api/auth/me —— 刷新页面后用本地 token 换取当前登录用户。
 * - 无 token：返回 null（未登录）。
 * - 后端明确 401（token 失效）：http 层已清理 token 并广播 auth:expired（App 负责提示/跳转），这里只返回 null。
 * - 网络错误 / 超时等瞬时失败：保留 token，仅返回 null，避免硬刷新时 MSW Service Worker
 *   重注册等瞬态异常误杀会话；并自动重试一次以在 SW 就绪后恢复。
 */
async function me(retry = true): Promise<User | null> {
  if (!getToken()) return null;
  try {
    return await http.get<User>('/api/auth/me');
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    if (retry) {
      await new Promise((resolve) => window.setTimeout(resolve, 400));
      return me(false);
    }
    return null;
  }
}

export const session = { login, logout, me };
