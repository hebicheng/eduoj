import type { ApiEnvelope, ApiErrorBody } from '../types';
import { clearToken, getToken } from '../auth/token';
import { navigate } from '../lib/router';

// 真实的请求基地址；留空表示同源相对路径（由 MSW 拦截，或部署时由反向代理转发到后端）。
const BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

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

type Query = Record<string, string | number | boolean | undefined>;

interface RequestOptions {
  query?: Query;
  body?: unknown;
  /** 超时毫秒数，默认 15s；传 0 表示不超时 */
  timeoutMs?: number;
  /** 外部取消信号（页面卸载/切换时中止在途请求，docs/19 P1-4） */
  signal?: AbortSignal;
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

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401) {
      clearToken();
      if (!window.location.pathname.startsWith('/login')) navigate('/login', { replace: true });
    }
    const errorBody: ApiErrorBody = payload?.error || { code: 'UNKNOWN', message: '请求失败，请稍后重试' };
    throw new ApiError(response.status, errorBody);
  }

  return payload as ApiEnvelope<T, M>;
}

export const http = {
  async get<T>(path: string, query?: Query): Promise<T> {
    const { data } = await request<T>('GET', path, { query });
    return data;
  },
  async getEnvelope<T, M = Record<string, unknown>>(path: string, query?: Query): Promise<ApiEnvelope<T, M>> {
    return request<T, M>('GET', path, { query });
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
  async postForm<T>(path: string, formData: FormData): Promise<T> {
    const { data } = await request<T>('POST', path, { body: formData });
    return data;
  },
  async put<T>(path: string, body?: unknown): Promise<T> {
    const { data } = await request<T>('PUT', path, { body });
    return data;
  },
  async patch<T>(path: string, body?: unknown): Promise<T> {
    const { data } = await request<T>('PATCH', path, { body });
    return data;
  },
  async delete<T>(path: string): Promise<T> {
    const { data } = await request<T>('DELETE', path);
    return data;
  },
};
