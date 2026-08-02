import { useCallback, useEffect, useState } from 'react';
import { api } from '../../shared/api';
import type { Problem, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/**
 * 题目管理页数据获取 + 指标派生 hook — 三角色共用。
 *
 * 数据范围由调用方通过 `owner` 决定（'mine' 自己的 / 'all' 全站），
 * hook 本身不做角色判断，避免把能力混进数据层。
 */
export function useManageProblems(
  user: User,
  toast: ToastFn,
  owner: 'mine' | 'all',
  manageScope?: 'teacher' | 'admin',
) {
  const [problems, setProblems] = useState<Problem[]>([]);

  const refresh = useCallback(() =>
    api.listProblems({ owner, manageScope }).then((items) => {
      setProblems(items.filter((item) => item.kind !== 'context'));
    }).catch((e) => {
      toast('error', `加载失败：${e instanceof Error ? e.message : String(e)}`);
      setProblems([]);
    }), [owner, manageScope, toast]);

  useEffect(() => { refresh(); }, [refresh, user?.id]);

  const pending = problems.filter((p) => p.reviewStatus === 'pending');
  const published = problems.filter((p) => p.status === 'published');
  const rejected = problems.filter((p) => p.reviewStatus === 'rejected');
  const courseReady = problems.filter((p) => p.visibility === 'course' || p.courseId).length;
  const readyForReview = problems.filter((p) => p.status === 'published' && p.assetScope !== 'public' && p.reviewStatus !== 'pending');
  const publicAssets = problems.filter((p) => p.assetScope === 'public').length;
  const highRefCount = problems.filter((p) => (p.referenceCount ?? 0) >= 8).length;

  return {
    problems,
    refresh,
    // 状态计数
    pending,
    published,
    rejected,
    // KPI 派生
    pendingCount: pending.length,
    publishedCount: published.length,
    rejectedCount: rejected.length,
    courseReady,
    readyForReview,
    readyForReviewCount: readyForReview.length,
    publicAssets,
    highRefCount,
    draftCount: problems.filter((p) => p.status === 'draft').length,
    retiredCount: problems.filter((p) => p.status === 'retired').length,
    total: problems.length,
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
