import { useListRequest } from '../../shared/hooks/useListRequest';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../shared/api';
import type { Problem, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 题目管理端 tab → 后端过滤参数（docs/19 服务端分页） */
export interface ProblemManageQuery {
  tab: string;
  search: string;
  difficulty?: string;
  pageNo: number;
  pageSize: number;
}

/**
 * 题目管理页数据获取 + 指标派生 hook — 三角色共用（docs/19 服务端分页）。
 *
 * 列表走后端 DB 分页（LIMIT/OFFSET + total），KPI/tab 计数由后端 meta.counts 聚合
 * （一次查询按 ownerType/assetScope/reviewStatus/status 分组），不再全量拉取前端过滤。
 */
export function useManageProblems(
  user: User,
  toast: ToastFn,
  owner: 'mine' | 'all',
  manageScope: 'teacher' | 'admin' | undefined,
  query: ProblemManageQuery,
) {
  const [items, setItems] = useState<Problem[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});

  const request = useListRequest();
  const { run } = request;
  const refresh = useCallback(() => {
    const tab = query.tab;
    const scopeFilter: Record<string, string | undefined> = {};
    if (tab === 'public') scopeFilter.assetScope = 'public';
    else if (tab === 'personal') scopeFilter.assetScope = 'personal';
    else if (tab === 'teacher') scopeFilter.ownerType = 'teacher';
    else if (tab === 'admin') scopeFilter.ownerType = 'admin';
    else if (tab === 'review') scopeFilter.reviewStatus = 'pending';
    // 比赛/课程/练习题目 tab：context 题（kind=context），按 sourceContextType 区分
    else if (tab === 'contest') scopeFilter.contextType = 'contest';
    else if (tab === 'course') scopeFilter.contextType = 'course';
    else if (tab === 'practice') scopeFilter.contextType = 'practice';
    const isContextTab = tab === 'contest' || tab === 'course' || tab === 'practice';
    run(() => api.listProblemsPage({
      owner,
      manageScope,
      ...scopeFilter,
      difficulty: query.difficulty || undefined,
      search: query.search || undefined,
      pageNo: query.pageNo,
      pageSize: query.pageSize,
    }), (envelope) => {
      setItems(envelope.data.filter((item) => isContextTab || item.kind !== 'context'));
      setTotal(envelope.page?.total ?? envelope.data.length);
      setCounts((envelope.meta?.counts as Record<string, number> | undefined) ?? {});
    });
  }, [owner, manageScope, query.tab, query.search, query.difficulty, query.pageNo, query.pageSize, run]);

  useEffect(() => { refresh(); }, [refresh, user?.id]);

  const n = (key: string) => counts[key] ?? 0;

  return {
    items,
    request,
    refresh,
    total,
    // tab 计数（后端聚合）
    totalCount: n('total') || total,
    pendingCount: n('review.pending'),
    publishedCount: n('status.published'),
    rejectedCount: n('review.rejected'),
    draftCount: n('status.draft'),
    retiredCount: n('status.retired'),
    teacherCount: n('owner.teacher'),
    adminCount: n('owner.admin'),
    publicCount: n('scope.public'),
    personalCount: n('scope.personal'),
    courseReady: n('visibility.course'),
    readyForReviewCount: n('readyForReview'),
    publicAssets: n('scope.public'),
    highRefCount: n('ref.high'),
    contextContestCount: n('context.contest'),
    contextCourseCount: n('context.course'),
    contextPracticeCount: n('context.practice'),
  };
}

/** 把 undefined-sentinel 状态转换为模态框的 { problemId, open } API — 三 wrapper 共用 */
export function useModalEditing() {
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  return {
    editing,
    setEditing,
    modalProblemId: editing === undefined ? null : editing,
    modalOpen: editing !== undefined,
    closeModal: () => setEditing(undefined),
    openCreate: () => setEditing(null),
    openEdit: (id: string) => setEditing(id),
  };
}
