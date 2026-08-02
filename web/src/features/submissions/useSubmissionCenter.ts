import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../shared/api';
import type { Problem, Submission, SubmissionSummary, User } from '../../shared/types';

/**
 * 全站提交中心数据 hook。
 * 支持全局公开视图、题目视图、上下文视图。
 */
export function useSubmissionCenter(params: {
  currentUser: User | null;
  mine?: boolean;
  filter?: { verdict?: string; keyword?: string };
}) {
  const { currentUser, mine = false, filter } = params;

  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageNo, setPageNo] = useState(1);
  const [pageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<SubmissionSummary>({ total: 0, accepted: 0, acceptanceRate: 0, today: 0, thisMonth: 0, pending: 0 });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const apiFilter: Record<string, string> = { contextType: 'public', pageNo: String(pageNo), pageSize: String(pageSize) };
    if (mine && currentUser) apiFilter.userId = currentUser.id;
    if (filter?.verdict) apiFilter.verdict = filter.verdict;
    if (filter?.keyword) apiFilter.keyword = filter.keyword;

    try {
      const [res, summary] = await Promise.all([
        api.listSubmissions(apiFilter),
        api.getSubmissionSummary('public', mine && currentUser ? currentUser.id : undefined),
      ]);
      // problemTitle / problemDifficulty 由 SubmissionService 列表接口 JOIN 填充,不再查 Problems
      setSubmissions(res.data ?? []);
      setTotal(res.page?.total ?? 0);
      setStats(summary);
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [mine, currentUser?.id, pageNo, pageSize, filter?.verdict, filter?.keyword]);

  useEffect(() => { load(); }, [load]);

  // 轮询: 当有提交处于 queued/compiling/running 状态时,每 2s 查询最新状态
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    const hasActive = submissions.some(
      (s) => s.judgeStatus === 'queued' || s.judgeStatus === 'compiling' || s.judgeStatus === 'running',
    );
    if (hasActive && !pollingRef.current) {
      pollingRef.current = setInterval(async () => {
        // 查找所有 active 提交 ID
        const activeIds = submissions
          .filter((s) => s.judgeStatus === 'queued' || s.judgeStatus === 'compiling' || s.judgeStatus === 'running')
          .map((s) => s.id);
        if (activeIds.length === 0) return;
        // 批量查询最新状态
        const updates = await Promise.all(
          activeIds.map((id) => api.getSubmission(id).catch(() => null)),
        );
        const updated = updates.filter(Boolean) as Submission[];
        if (updated.length > 0) {
          setSubmissions((prev) => {
            // 实际内容没变时返回同一引用,避免触发依赖 submissions 的 effect 无限循环
            let changed = false;
            const next = prev.map((s) => {
              const found = updated.find((u) => u.id === s.id);
              if (found && (found.judgeStatus !== s.judgeStatus || found.verdict !== s.verdict)) {
                changed = true;
                return { ...s, ...found };
              }
              return s;
            });
            return changed ? next : prev;
          });
        }
      }, 2000);
    } else if (!hasActive && pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
    return () => {
      if (pollingRef.current) { clearInterval(pollingRef.current); pollingRef.current = null; }
    };
  }, [submissions]);

  // 原地更新一条提交(用于重判后 UI 同步)
  const upsertSubmission = useCallback((updated: Submission) => {
    setSubmissions((prev) => prev.map((s) => s.id === updated.id ? { ...s, ...updated } : s));
  }, []);

  return { submissions, problems: [] as Problem[], loading, error, stats, refresh: load, upsertSubmission, pageNo, setPageNo, total, pageSize };
}
