import { useCallback } from 'react';
import { api } from '../../../shared/api';
import { useRemoteData } from '../../../shared/hooks/useRemoteData';
import type { Discussion } from '../../../shared/types';

const empty: Discussion[] = [];

/** 讨论区数据 hook(社区讨论 CRUD + 点赞) */
export function useDiscussion(problemId: string, contextType?: string, contextId?: string, enabled = true) {
  const fetchData = useCallback(() => api.listDiscussions(problemId, contextType, contextId),
    [problemId, contextType, contextId]);
  const { data: discussions, update: setDiscussions, loading, failed, error, refresh } =
    useRemoteData(fetchData, empty, Boolean(problemId && enabled));

  const post = useCallback(async (title: string, contentMarkdown: string) => {
    if (!enabled) throw new Error('答题讨论区未开启');
    const d = await api.createDiscussion(problemId, { title, contentMarkdown, contextType, contextId });
    setDiscussions((prev) => [d, ...prev.filter((item) => item.id !== d.id)]);
  }, [problemId, contextType, contextId, enabled, setDiscussions]);

  const vote = useCallback(async (discussionId: string) => {
    const res = await api.voteDiscussion(discussionId);
    setDiscussions((prev) => prev.map((d) => d.id === discussionId
      ? { ...d, upvoteCount: res.upvoteCount, myUpvoted: res.myUpvoted }
      : d));
  }, [setDiscussions]);

  return { discussions, setDiscussions, loading, failed, error, refresh, post, vote };
}
