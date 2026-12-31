import { appBase } from '../lib/basePath';
import type { ApiEnvelope, ApiErrorBody } from '../types';
import { clearAllTokens, getRefreshToken, getToken, setRefreshToken, setToken } from '../auth/token';

// ── 静默续期（refresh token） ──
// 任何接口返回 401（且后端明确为"会话失效" UNAUTHORIZED）时，先尝试用 refresh token 换发新的
// access（并轮转 refresh）再重放原请求，避免用户在做题/比赛途中被硬弹登录。
// 续期结果三种结局：
//  - 成功：重放原请求；
//  - 明确失效（后端 401/403 拒绝 refresh）：清登录态并广播 auth:expired，由 App 统一引导重登；
//  - 瞬时失败（网络错误/超时/5xx）：保留 token、绝不登出，抛出可重试错误交给调用方/轮询重试。
// 并发的多个 401 共享同一次刷新；跨标签页用 Web Locks API 串行，避免并发续期互相轮转冲突。
type RefreshResult =
  | { ok: true; token: string; refreshToken: string | null }
  | { ok: false; definitive: boolean };

let refreshPromise: Promise<RefreshResult> | null = null;

/** 全局"登录态已失效"事件：App 层监听后同步 currentUser、提示并跳登录（不再由 http 直接跳转） */
function notifyAuthExpired() {
  try {
    window.dispatchEvent(new Event('auth:expired'));
  } catch {
    // 极端环境下忽略
  }
}

function doRefresh(): Promise<RefreshResult> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return Promise.resolve({ ok: false, definitive: true });
  // 用裸 fetch，避免走 request() 再次触发 401 拦截造成递归；带超时防止刷新挂起拖死并发请求
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  return fetch(buildUrl('/api/auth/refresh'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
    signal: controller.signal,
  })
    .then(async (res): Promise<RefreshResult> => {
      if (res.status === 401 || res.status === 403) {
        return { ok: false, definitive: true }; // 后端明确拒绝：refresh 已失效
      }
      if (!res.ok) {
        return { ok: false, definitive: false }; // 5xx 等瞬时故障：保留登录态
      }
      const env = await res.json().catch(() => null);
      if (!env?.data?.token) return { ok: false, definitive: false };
      setToken(env.data.token);
      if (env.data.refreshToken) setRefreshToken(env.data.refreshToken);
      return { ok: true, token: env.data.token, refreshToken: env.data.refreshToken ?? null };
    })
    .catch((): RefreshResult => ({ ok: false, definitive: false })) // 网络错误/超时：瞬时，不登出
    .finally(() => clearTimeout(timer));
}

/** 获取一次有效的续期结果（并发去重 + 跨标签页 Web Locks 串行） */
function refreshOnce(): Promise<RefreshResult> {
  if (!refreshPromise) {
    refreshPromise = (async (): Promise<RefreshResult> => {
      const locks = typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : null;
      if (!locks) return doRefresh();
      try {
        // 拿到锁后再读取 refresh token（localStorage 跨 tab 共享）：前一个 tab 轮转后这里读到的是最新值
        return await locks.request('eduoj_token_refresh', () => doRefresh());
      } catch {
        return doRefresh();
      }
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

/** 尝试续期：先单飞一次；瞬时失败退避后最多再试一次，仍失败返回瞬时结果（调用方不登出） */
async function attemptRefresh(): Promise<RefreshResult> {
  const first = await refreshOnce();
  if (first.ok || first.definitive) return first;
  await new Promise((resolve) => setTimeout(resolve, 700));
  return refreshOnce();
}

// 真实的请求基地址；留空表示同源相对路径（由 MSW 拦截，或部署时由反向代理转发到后端）。
export const BASE_URL = import.meta.env.VITE_API_BASE_URL || appBase;

export class ApiError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;

  constructor(status: number, body: ApiErrorBody) {
    super(body.message);
    this.name = 'ApiError';
    this.code = body.code;
    this.status = status;
    this.details = body.details;
  }
}

/** 判断是否为"资源不存在"（404）：详情页据此渲染统一 ResourceNotFound */
export function isNotFoundError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

// 权限拒绝与资源消失都不能用缓存内容兜底。其他错误仍可按页面策略重试。
export function isAccessError(error: unknown): error is ApiError {
  return error instanceof ApiError && (error.status === 403 ||
    (error.status === 401 && (error.code === 'UNAUTHORIZED' || error.code === 'UNKNOWN')));
}

export function isUnavailable(error: unknown): error is ApiError {
  return isAccessError(error) || isNotFoundError(error);
}

export function actionError(error: unknown, fallback: string) {
  return isUnavailable(error) ? error.message : fallback;
}

type Query = Record<string, string | number | boolean | undefined>;

interface RequestOptions {
  blob?: boolean;
  keepalive?: boolean;
  query?: Query;
  body?: unknown;
  /** 超时毫秒数，默认 15s；传 0 表示不超时 */
  timeoutMs?: number;
  /** 外部取消信号（页面卸载/切换时中止在途请求，docs/19 P1-4） */
  signal?: AbortSignal;
  /** 内部标记：本次请求已用 refresh 续期重试过一次，防止 401 死循环 */
  refreshed?: boolean;
}

/** 默认请求超时（P1-4）：防止后端无响应时请求悬挂 */
const DEFAULT_TIMEOUT_MS = 15_000;

function buildUrl(path: string, query?: Query): string {
  const url = new URL(BASE_URL + path, window.location.origin);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === '') continue;
      url.searchParams.set(key, String(value));
    }
  }
  return BASE_URL ? url.toString() : url.pathname + url.search;
}

async function request<T, M = Record<string, unknown>>(method: string, path: string, options: RequestOptions = {}): Promise<ApiEnvelope<T, M>> {
  const token = getToken();
  // FormData 走 multipart：交给浏览器自动填 boundary，不要手动写 Content-Type
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  // P1-4：内部超时 + 外部取消信号合并为一个 AbortController
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timeoutTimer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  const onOuterAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', onOuterAbort, { once: true });
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method,
      keepalive: options.keepalive,
      headers: {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: options.body === undefined
        ? undefined
        : isFormData ? (options.body as FormData) : JSON.stringify(options.body),
      signal: controller.signal,
    });
  } catch (error) {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    options.signal?.removeEventListener('abort', onOuterAbort);
    if (error instanceof DOMException && error.name === 'AbortError') {
      // 超时或外部取消：统一为可读错误，不再悬挂
      throw new ApiError(408, { code: 'TIMEOUT', message: options.signal?.aborted ? '请求已取消' : '请求超时，请稍后重试' });
    }
    throw error;
  }

  if (timeoutTimer) clearTimeout(timeoutTimer);
  options.signal?.removeEventListener('abort', onOuterAbort);

  if (response.ok && options.blob) return { data: await response.blob() as T };
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    // 网关可能返回空响应或 HTML。没有业务文案时也保留 HTTP 状态的语义。
    const body = payload?.error;
    const fallback = response.status === 403 ? '当前账号无权执行此操作'
      : response.status === 401 ? '请先登录'
      : response.status === 404 ? '请求的内容不存在' : '请求失败，请稍后重试';
    const errorBody: ApiErrorBody = {
      code: body?.code ?? 'UNKNOWN',
      message: typeof body?.message === 'string' && body.message.trim() ? body.message.trim() : fallback,
      details: body?.details,
    };
    if (response.status === 401) {
      // 仅当后端明确为"会话失效"(UNAUTHORIZED)才走续期/登出；业务类 401（如未来的 2FA）直接抛给调用方
      const sessionInvalid = errorBody.code === 'UNAUTHORIZED' || (!!body && body.code === undefined);
      if (sessionInvalid && !options.refreshed) {
        const result = await attemptRefresh();
        if (result.ok) {
          return request<T, M>(method, path, { ...options, refreshed: true });
        }
        if (result.definitive) {
          // refresh 明确失效：清登录态，广播事件由 App 统一跳登录（保留来源页以便登录后回跳）
          clearAllTokens();
          notifyAuthExpired();
          throw new ApiError(response.status, errorBody);
        }
        // refresh 瞬时失败：保留 token、不登出，抛出可重试错误（轮询/下次操作自然恢复）
        throw new ApiError(0, { code: 'RETRYABLE', message: '网络异常，请检查网络后重试' });
      }
      // 已续期重放后仍 401，或业务类 401：确为会话失效则清理，否则原样抛出
      if (sessionInvalid) {
        clearAllTokens();
        notifyAuthExpired();
      }
    }
    throw new ApiError(response.status, errorBody);
  }

  return payload as ApiEnvelope<T, M>;
}

export const http = {
  async download(path: string) {
    return (await request<Blob>('GET', path, { blob: true, timeoutMs: 0 })).data;
  },
  async image(path: string, signal?: AbortSignal) {
    return (await request<Blob>('GET', path, { blob: true, signal })).data;
  },
  async get<T>(path: string, query?: Query, signal?: AbortSignal): Promise<T> {
    const { data } = await request<T>('GET', path, { query, signal });
    return data;
  },
  async getEnvelope<T, M = Record<string, unknown>>(path: string, query?: Query, signal?: AbortSignal): Promise<ApiEnvelope<T, M>> {
    return request<T, M>('GET', path, { query, signal });
  },
  async post<T>(path: string, body?: unknown): Promise<T> {
    const { data } = await request<T>('POST', path, { body });
    return data;
  },
  /**
   * 页面卸载/离开场景的尽力送达上报（keepalive：请求在页面卸载后仍会被发出）。
   * 无响应读取、不抛错；用于审计事件等低价值高可靠需求的最后兜底。
   */
  postKeepalive(path: string, body?: unknown): void {
    const token = getToken();
    // keepalive 请求体上限 64KB，事件上报体积很小
    try {
      void fetch(buildUrl(path), {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body ?? {}),
      });
    } catch {
      // 卸载窗口异常时静默丢弃（尽力而为）
    }
  },
  async postForm<T>(path: string, formData: FormData, timeoutMs?: number): Promise<T> {
    const { data } = await request<T>('POST', path, { body: formData, timeoutMs });
    return data;
  },
  async put<T>(path: string, body?: unknown): Promise<T> {
    const { data } = await request<T>('PUT', path, { body });
    return data;
  },
  async patch<T>(path: string, body?: unknown, keepalive = false): Promise<T> {
    const { data } = await request<T>('PATCH', path, { body, keepalive });
    return data;
  },
  async delete<T>(path: string): Promise<T> {
    const { data } = await request<T>('DELETE', path);
    return data;
  },
};
