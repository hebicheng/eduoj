import { useCallback } from 'react';
import { api } from '../../../shared/api';
import { useRemoteData } from '../../../shared/hooks/useRemoteData';

/** 题解数据 hook:加载 + 保存(唯一官方题解, 每题 1 条) */
export function useSolution(problemId: string, contextType?: string, contextId?: string, enabled = true) {
  const fetchData = useCallback(() => api.getSolution(problemId, contextType, contextId),
    [problemId, contextType, contextId]);
  const { data: solution, update: setSolution, loading, failed, error, refresh: load } =
    useRemoteData(fetchData, null, Boolean(problemId && enabled));

  const save = useCallback(async (contentMarkdown: string, language?: string) => {
    if (!enabled) throw new Error('答题讨论区未开启');
    const updated = await api.saveSolution(problemId, { contentMarkdown, language, contextType, contextId });
    setSolution(updated);
    return updated;
  }, [problemId, contextType, contextId, enabled, setSolution]);

  const remove = useCallback(async () => {
    await api.deleteSolution(problemId);
    setSolution(null);
  }, [problemId, setSolution]);

  return { solution, setSolution, loading, failed, error, load, save, remove };
}
