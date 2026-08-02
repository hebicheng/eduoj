import type { User } from '../types';
import { http } from '../api/http';
import { clearToken, getToken, setToken } from './token';

interface LoginResponse {
  user: User;
  token: string;
}

/** POST /api/auth/login —— 账号密码登录，成功后落 token，后续请求自动带 Authorization 头 */
async function login(username: string, password: string): Promise<User> {
  const result = await http.post<LoginResponse>('/api/auth/login', { username, password });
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

/** GET /api/auth/me —— 刷新页面后用本地 token 换取当前登录用户，没有 token 或 token 失效时返回 null */
async function me(): Promise<User | null> {
  if (!getToken()) return null;
  try {
    return await http.get<User>('/api/auth/me');
  } catch {
    clearToken();
    return null;
  }
}

export const session = { login, logout, me };
