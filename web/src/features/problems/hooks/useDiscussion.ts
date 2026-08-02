import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../shared/api';
import type { Comment, Discussion } from '../../../shared/types';

/** 讨论区数据 hook(社区讨论 CRUD + 点赞) */
export function useDiscussion(problemId: string, contextType?: string, contextId?: string, enabled = true) {
  const [discussions, setDiscussions] = useState<Discussion[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(() => {
    if (!problemId || !enabled) {
      setDiscussions([]);
      return;
    }
    setLoading(true);
    api.listDiscussions(problemId, contextType, contextId)
      .then((items) => setDiscussions(items))
      .finally(() => setLoading(false));
  }, [problemId, contextType, contextId, enabled]);

  useEffect(() => { refresh(); }, [refresh]);

  const post = useCallback(async (title: string, contentMarkdown: string) => {
    if (!enabled) throw new Error('答题讨论区未开启');
    const d = await api.createDiscussion(problemId, { title, contentMarkdown, contextType, contextId });
    setDiscussions((prev) => [d, ...prev]);
    return d;
  }, [problemId, contextType, contextId, enabled]);

  const vote = useCallback(async (discussionId: string) => {
    const res = await api.voteDiscussion(discussionId);
    setDiscussions((prev) => prev.map((d) => d.id === discussionId
      ? { ...d, upvoteCount: res.upvoteCount, myUpvoted: res.myUpvoted }
      : d));
  }, []);

  return { discussions, setDiscussions, loading, refresh, post, vote };
}

/** 评论数据 hook(题解/讨论共用) */
export function useComments(parentType: 'solutions' | 'discussions', parentId: string | undefined) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(() => {
    if (!parentId) return;
    setLoading(true);
    api.listComments(parentType, parentId).then((items) => setComments(items)).finally(() => setLoading(false));
  }, [parentType, parentId]);

  useEffect(() => { refresh(); }, [refresh]);

  const post = useCallback(async (contentMarkdown: string) => {
    if (!parentId) return;
    const c = await api.createComment(parentType, parentId, contentMarkdown);
    setComments((prev) => [...prev, c]);
  }, [parentType, parentId]);

  return { comments, loading, refresh, post };
}
