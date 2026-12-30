import { useCallback } from 'react';
import { api } from '../api';
import { useRemoteData } from './useRemoteData';

/** 详情和代码独立返回。切换记录时，旧结果不得进入新记录。 */
export function useSubmissionDetail(id?: string) {
  const fetchDetail = useCallback(async () => id ? api.getSubmission(id) : null, [id]);
  const fetchCode = useCallback(async () => {
    if (!id) return null;
    try {
      return { id, code: await api.getSubmissionCode(id), error: null };
    } catch (e) {
      return { id, code: null, error: e instanceof Error ? e.message : '无法查看代码' };
    }
  }, [id]);
  const detail = useRemoteData(fetchDetail, null, !!id);
  const source = useRemoteData(fetchCode, null, !!id);
  const current = source.data?.id === id ? source.data : null;
  return {
    detail: detail.data?.id === id ? detail.data : null,
    failed: detail.failed,
    retry: detail.refresh,
    code: current?.code ?? null,
    codeError: current?.error,
  };
}
