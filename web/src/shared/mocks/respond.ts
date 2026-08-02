import { HttpResponse } from 'msw';
import { DomainError } from './db';

const DELAY_MS = 180;

/** 模拟真实网络延迟，让 loading 态在开发环境也可见 */
export function delay(ms = DELAY_MS) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function ok<T>(data: T, options?: { status?: number; page?: { pageNo: number; pageSize: number; total: number }; meta?: unknown }) {
  await delay();
  return HttpResponse.json({ data, ...(options?.page ? { page: options.page } : {}), ...(options?.meta ? { meta: options.meta } : {}) }, { status: options?.status ?? 200 });
}

/** 统一捕获 handler 里抛出的 DomainError（401/403/404），转换成规格书约定的 { error: {...} } 响应体 */
export async function guarded(run: () => Promise<Response> | Response) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof DomainError) {
      return HttpResponse.json({ error: { code: error.code, message: error.message } }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : '服务器内部错误';
    return HttpResponse.json({ error: { code: 'INTERNAL_ERROR', message } }, { status: 500 });
  }
}
