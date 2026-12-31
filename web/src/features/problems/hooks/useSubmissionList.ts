import { isUnavailable } from '../../../shared/api/http';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../shared/api';
import type { Submission } from '../../../shared/types';
import type { ProblemMode } from '../utils/routing';

/**
 * 提交列表加载与刷新。
 * 用 ref 记录 problemId/contextId 变化以在 hash 导航回同一题时也能触发刷新。
 */
export function useSubmissionList(problemId: string, user: { id: string }, mode: ProblemMode, contextId?: string) {
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const sequence = useRef(0);
  const lastLoadSig = useRef<string>('');

  const refresh = useCallback(() => {
    const sig = `${problemId}|${mode}|${contextId ?? ''}|${user.id}`;
    if (sig === lastLoadSig.current) return;
    lastLoadSig.current = sig;
    const id = ++sequence.current;
    setError(null);
    // 匿名用户没有自己的提交记录：不发请求，直接置空
    // （若请求，后端会按 public 上下文返回该题其他用户的公开提交，导致解题页状态误判；提交中心不受影响）
    if (user.id === '__guest__') {
      setLoading(false);
      setSubmissions([]);
      return;
    }
    setLoading(true);
    api.listSubmissions({ problemId, contextType: mode, contextId, userId: user.id, pageSize: 100 }).then((res) => {
      if (id === sequence.current) setSubmissions(res.data ?? []);
    }).catch((cause) => {
      if (id !== sequence.current) return;
      if (isUnavailable(cause)) setSubmissions([]);
      setError(cause);
    }).finally(() => {
      if (id === sequence.current) setLoading(false);
    });
  }, [problemId, user.id, mode, contextId]);

  // 进入页面 + 任何依赖变化时刷新
  useEffect(() => {
    setSubmissions([]);
    refresh();
    return () => { ++sequence.current; lastLoadSig.current = ''; };
  }, [refresh]);

  /** 手动在提交成功后立刻刷新一次（绕过 sig 去重） */
  const forceRefresh = useCallback(() => {
    lastLoadSig.current = '';
    refresh();
  }, [refresh]);

  const upsertSubmission = useCallback((submission: Submission) => {
    setSubmissions((items) => {
      const exists = items.some((item) => item.id === submission.id);
      const next = exists
        ? items.map((item) => item.id === submission.id ? { ...item, ...submission } : item)
        : [submission, ...items];
      return next.slice().sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
    });
  }, []);

  useEffect(() => {
    const hasActive = submissions.some((item) => item.judgeStatus === 'queued' || item.judgeStatus === 'compiling' || item.judgeStatus === 'running');
    if (!hasActive) return;
    const timer = window.setInterval(forceRefresh, 2000);
    return () => window.clearInterval(timer);
  }, [submissions, forceRefresh]);

  return { submissions, loading, failed: !!error, error, refresh, forceRefresh, setSubmissions, upsertSubmission };
}
