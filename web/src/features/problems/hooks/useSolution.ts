import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../shared/api';
import type { Solution } from '../../../shared/types';

/** 题解数据 hook:加载 + 保存(唯一官方题解, 每题 1 条) */
export function useSolution(problemId: string, contextType?: string, contextId?: string, enabled = true) {
  const [solution, setSolution] = useState<Solution | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    if (!problemId || !enabled) {
      setSolution(null);
      return;
    }
    setLoading(true);
    api.getSolution(problemId, contextType, contextId)
      .then((s) => setSolution(s))
      .catch(() => setSolution(null))
      .finally(() => setLoading(false));
  }, [problemId, contextType, contextId, enabled]);

  useEffect(() => { load(); }, [load]);

  const save = useCallback(async (contentMarkdown: string, language?: string) => {
    if (!enabled) throw new Error('答题讨论区未开启');
    const updated = await api.saveSolution(problemId, { contentMarkdown, language, contextType, contextId });
    setSolution(updated);
    return updated;
  }, [problemId, contextType, contextId, enabled]);

  const remove = useCallback(async () => {
    await api.deleteSolution(problemId);
    setSolution(null);
  }, [problemId]);

  return { solution, setSolution, loading, load, save, remove };
}
