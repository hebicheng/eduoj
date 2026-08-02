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

type Query = Record<string, string | number | boolean | undefined>;

interface RequestOptions {
  query?: Query;
  body?: unknown;
}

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
  const response = await fetch(buildUrl(path, options.query), {
    method,
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: options.body === undefined
      ? undefined
      : isFormData ? (options.body as FormData) : JSON.stringify(options.body),
  });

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
  async postForm<T>(path: string, formData: FormData): Promise<T> {
    const { data } = await request<T>('POST', path, { body: formData });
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
