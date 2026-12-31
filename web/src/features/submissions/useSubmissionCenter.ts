import { isUnavailable } from '../../shared/api/http';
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
  const [error, setError] = useState<Error | null>(null);
  const [pageNo, setPageNo] = useState(1);
  const [pageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<SubmissionSummary>({ total: 0, accepted: 0, acceptanceRate: 0, today: 0 });

  const sequence = useRef(0);
  const load = useCallback(async () => {
    const seq = ++sequence.current;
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
      if (seq !== sequence.current) return;
      setSubmissions(res.data ?? []);
      setTotal(res.page?.total ?? 0);
      setStats(summary);
    } catch (e) {
      if (seq !== sequence.current) return;
      if (isUnavailable(e)) setSubmissions([]);
      setError(e instanceof Error ? e : new Error());
    } finally {
      if (seq === sequence.current) setLoading(false);
    }
  }, [mine, currentUser?.id, pageNo, pageSize, filter?.verdict, filter?.keyword]);

  useEffect(() => {
    void load();
    return () => { sequence.current++; };
  }, [load]);

  const activeIds = useMemo(() => submissions.filter(s => s.verdict === 'PENDING' ||
    ['queued', 'compiling', 'running'].includes(s.judgeStatus ?? '')).map(s => s.id).join(','), [submissions]);

  useEffect(() => {
    if (!activeIds || loading || error) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const seq = sequence.current;
    let timer: number | undefined;
    let running = false;
    const schedule = () => {
      if (!signal.aborted && !document.hidden && seq === sequence.current) timer = window.setTimeout(poll, 2000);
    };
    const poll = async () => {
      if (running || signal.aborted || document.hidden || seq !== sequence.current) return;
      running = true;
      try {
        const { data } = await api.listSubmissions({ contextType: 'public', ids: activeIds,
          userId: mine ? currentUser?.id : undefined, pageNo: 1, pageSize }, signal);
        if (signal.aborted || seq !== sequence.current) return;
        const updates = new Map(data.map(row => [row.id, row]));
        const settled = data.some(row => row.verdict !== 'PENDING');
        if (settled || updates.size !== activeIds.split(',').length) {
          // Refresh filters, totals and summary together when a row leaves the active set.
          void load();
          return;
        }
        setSubmissions(rows => rows.map(row => updates.get(row.id) ?? row));
      } catch (cause) {
        if (!signal.aborted && seq === sequence.current && isUnavailable(cause)) {
          setSubmissions([]);
          setError(cause);
        }
      } finally {
        running = false;
        schedule();
      }
    };
    const resume = () => {
      window.clearTimeout(timer);
      if (!document.hidden) void poll();
    };
    document.addEventListener('visibilitychange', resume);
    schedule();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [load, activeIds, loading, error, mine, currentUser?.id, pageSize]);

  // 原地更新一条提交(用于重判后 UI 同步)
  const upsertSubmission = useCallback((updated: Submission) => {
    setSubmissions((prev) => prev.map((s) => s.id === updated.id ? { ...s, ...updated } : s));
  }, []);

  return { submissions, problems: [] as Problem[], loading, error, stats, refresh: load, upsertSubmission, pageNo, setPageNo, total, pageSize };
}
