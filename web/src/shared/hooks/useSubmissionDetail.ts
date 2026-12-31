import { actionError, isUnavailable } from '../api/http';
import { useCallback } from 'react';
import { api } from '../api';
import { useRemoteData } from './useRemoteData';

/** 详情和代码独立返回。切换记录时，旧结果不得进入新记录。 */
export function useSubmissionDetail(id?: string) {
  const fetchDetail = useCallback(async () => id ? api.getSubmission(id) : null, [id]);
  const fetchCode = useCallback(async () => id ? { id, code: await api.getSubmissionCode(id) } : null, [id]);
  const detail = useRemoteData(fetchDetail, null, !!id);
  const source = useRemoteData(fetchCode, null, !!id);
  const current = detail.data?.id === id && !detail.failed ? detail.data : null;
  const hasCode = current && !source.loading && !source.failed && source.data?.id === id;
  return {
    detail: current,
    failed: detail.failed,
    error: detail.error,
    retry: () => { void detail.refresh(); void source.refresh(); },
    code: hasCode ? source.data?.code ?? null : null,
    codeError: source.failed ? actionError(source.error, '提交代码加载失败') : null,
    retryCode: source.failed && !isUnavailable(source.error) ? source.refresh : undefined,
  };
}
