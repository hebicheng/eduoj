import { actionError } from '../../../shared/api/http';
import { RequestFailure } from '../../../shared/components/RequestFailure';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { AppLink } from '../../../shared/ui/AppLink';
import { Heart, MessageSquare, MoreHorizontal, Pencil, Reply, Share2, Star, Trash2 } from 'lucide-react';
import { formatDistanceStrict } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../shared/api';
import { profileHref } from '../../../shared/lib/router';
import type { Comment, Discussion, User } from '../../../shared/types';
import { ConfirmDialog, Avatar, MarkdownToolbarEditor, RichText } from '../../../shared/ui';

/* ── 工具 ── */
const timeAgo = (iso: string) => formatDistanceStrict(new Date(iso), new Date(), { addSuffix: true, locale: zhCN });

/* ── 扁平评论:找出某条评论的"被回复者"名字 ── */
function findParentAuthor(comment: Comment, allComments: Comment[]): string | null {
  if (comment.parentId) {
    const parent = allComments.find((c) => c.id === comment.parentId);
    if (parent && parent.authorName) return parent.authorName;
  }
  return null;
}

/* ══════════════════════════════════════════════════════════════
 * 讨论卡片
 * ══════════════════════════════════════════════════════════════ */
export function DiscussionCard({
  discussion,
  index,
  isAdmin,
  currentUser,
  onVote,
  promoting,
  onPromote,
  onDeleted,
  onUpdated,
  buildShareUrl,
  toast,
}: {
  discussion: Discussion;
  index: number;
  isAdmin: boolean;
  currentUser: User | null;
  onVote: (id: string) => Promise<void>;
  promoting: boolean;
  onPromote: (d: Discussion) => Promise<void>;
  onDeleted: (discussionId: string) => void;
  onUpdated: (d: Discussion) => void;
  buildShareUrl: (discussionId: string) => string;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [showComments, setShowComments] = useState(false);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentsError, setCommentsError] = useState<Error | null>(null);
  const [voting, setVoting] = useState(false);
  const [justVoted, setJustVoted] = useState(false);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  // 菜单 / 弹窗
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isAuthor = currentUser != null && String(currentUser.id) === String(discussion.authorId);
  const canEdit = isAuthor;
  const canDelete = isAuthor || isAdmin;

  const loadedRef = useRef(false);
  const loadComments = useCallback(() => {
    setLoadingComments(true);
    setCommentsError(null);
    api.listComments('discussions', discussion.id)
      .then(setComments)
      .catch(error => { setComments([]); setCommentsError(error); })
      .finally(() => setLoadingComments(false));
  }, [discussion.id]);

  useEffect(() => {
    if (!showComments || loadedRef.current) return;
    loadedRef.current = true;
    loadComments();
  }, [showComments, loadComments]);
  useEffect(() => { loadedRef.current = false; }, [discussion.id]);

  // 菜单:点击外部关闭
  useEffect(() => {
    if (!menuOpen) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [menuOpen]);

  const handleVote = async () => {
    if (voting) return;
    setVoting(true);
    try {
      await onVote(discussion.id);
      setJustVoted(true);
      window.setTimeout(() => setJustVoted(false), 400);
    } catch (error) {
      toast('error', actionError(error, '点赞操作失败，请重试'));
    } finally {
      setVoting(false);
    }
  };

  // 提交回复
  const submitReply = useCallback(async (content: string) => {
    if (!content.trim()) return;
    const replyToCommentId = replyingTo === 'discussion' ? undefined : (replyingTo ?? undefined);
    const newComment = await api.createComment('discussions', discussion.id, content, replyToCommentId);
    setComments((prev) => [...prev, newComment]);
    setReplyingTo(null);
    if (!showComments) setShowComments(true);
  }, [discussion.id, replyingTo, showComments]);

  // 删除讨论
  const doDeleteDiscussion = async () => {
    try {
      await api.deleteDiscussion(discussion.id);
      onDeleted(discussion.id);
    } catch (error) { toast('error', actionError(error, '删除讨论失败，请重试')); }
  };

  // 保存内联编辑
  const saveEdit = useCallback(async (title: string, content: string) => {
    if (!content.trim()) return toast('error', '请输入讨论内容');
    let updated: Discussion;
    try {
      updated = await Promise.race([
        api.updateDiscussion(discussion.id, { title: title.trim() || '讨论', contentMarkdown: content }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 10_000)),
      ]);
    } catch (e) {
      console.error('[DiscussionCard] saveEdit failed', e);
      return toast('error', e instanceof Error && e.message === 'timeout' ? '请求超时,请检查网络' : '保存失败,请稍后重试');
    }
    onUpdated(updated);
    setEditing(false);
    toast('success', '讨论已更新');
  }, [discussion.id, onUpdated, toast]);

  // 回复数量: 优先使用后端返回的 replyCount
  const replyCount = showComments || loadedRef.current ? comments.length : discussion.replyCount;

  return (
    <>
    <article id={`discussion-${discussion.id}`} className={`lc-card discussion-card ${discussion.myUpvoted ? 'is-upvoted' : ''}`}>
      {/* 元信息 */}
      <header className="discussion-meta">
        <Avatar name={discussion.authorName} avatarText={discussion.authorAvatarText} avatarUrl={discussion.authorAvatarUrl} size="sm" />
        <div className="discussion-meta-text">
          {profileHref(discussion.authorId) ? (
            <AppLink className="author" href={profileHref(discussion.authorId)!}>{discussion.authorName}</AppLink>
          ) : <span className="author">{discussion.authorName}</span>}
          <span className="dot-sep">·</span>
          <time className="t-xs" title={discussion.createdAt}>{timeAgo(discussion.createdAt)}</time>
          {isAuthor && <span className="dc-tag-author">作者</span>}
        {discussion.status === 'adopted' && <span className="dc-badge-adopted">已采纳</span>}
        </div>
        <span className="dc-floor">#{index + 1}</span>
      </header>

      {/* 内容区: 编辑中 → 内联表单;正常 → 标题 + 内容 */}
      {editing ? (
        <InlineEditForm
          initialTitle={discussion.title || ''}
          initialContent={discussion.contentMarkdown}
          onCancel={() => setEditing(false)}
          onSave={saveEdit}
          toast={toast}
        />
      ) : (
        <>
          {discussion.title && <h3 className="discussion-title">{discussion.title}</h3>}
          <div className="discussion-content"><RichText text={discussion.contentMarkdown} compact /></div>
        </>
      )}

      {/* 操作底栏:编辑中隐藏,由 InlineEditForm 自带取消/保存 */}
      {!editing && <footer className="lc-actions discussion-actions">
        <button className={`action-btn vote-btn ${discussion.myUpvoted ? 'voted' : ''}`} disabled={voting} onClick={handleVote}>
          <Heart width={15} height={15} fill={discussion.myUpvoted ? 'currentColor' : 'none'} className={justVoted ? 'pop' : ''} />
          <span>{discussion.upvoteCount}</span>
        </button>
        <button className="action-btn" onClick={() => {
          if (showComments && replyingTo === 'discussion') {
            setShowComments(false); setReplyingTo(null);
          } else {
            setShowComments(true); setReplyingTo('discussion');
          }
        }}>
          <MessageSquare width={15} height={15} /><span>{replyCount > 0 ? String(replyCount) : '回复'}</span>
        </button>
        {isAdmin && (
          discussion.status === 'adopted'
            ? <button className="action-btn promote disabled" disabled><Star width={15} height={15} /><span>已采纳</span></button>
            : <button className="action-btn promote" disabled={promoting} onClick={() => onPromote(discussion)}><Star width={15} height={15} /><span>采纳为题解</span></button>
        )}
        <div className="sp" />
        <button className="action-btn mute" onClick={() => { navigator.clipboard?.writeText(buildShareUrl(discussion.id)); toast('success', '链接已复制'); }}><Share2 width={14} height={14} /></button>

        {/* 菜单 (本人/管理员) */}
        {(canEdit || canDelete) && (
          <div className={`dc-menu-wrap ${menuOpen ? 'active' : ''}`} ref={menuRef}>
            <button className="action-btn mute" onClick={() => setMenuOpen((v) => !v)} aria-label="更多操作"><MoreHorizontal width={14} height={14} /></button>
            {menuOpen && (
              <div className="dc-menu">
                {canEdit && (
                  <button className="dc-menu-item" onClick={() => { setMenuOpen(false); setEditing(true); }}>
                    <Pencil width={14} height={14} /><span>编辑</span>
                  </button>
                )}
                {canDelete && (
                  <button className="dc-menu-item danger" onClick={() => { setMenuOpen(false); setConfirmDelete(true); }}>
                    <Trash2 width={14} height={14} /><span>删除</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </footer>}

      {/* 回复区 */}
      {(showComments || replyingTo != null) && (
        <div className="discussion-comments">
          <div className="comments-label">全部评论 {replyCount > 0 && <span className="count">{replyCount}</span>}</div>
          {showComments && (
            <div className="comment-list">
              {loadingComments && <Skeleton layout="text" />}
              {commentsError && <RequestFailure resource="评论" error={commentsError} retry={loadComments} />}
              {comments.length === 0 && !loadingComments && !commentsError && <p className="muted t-sm comment-empty">暂无评论,来抢沙发!</p>}
              {[...comments].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()).map((c) => (
                <FlatCommentItem
                  key={c.id}
                  comment={c}
                  parentAuthor={findParentAuthor(c, comments)}
                  isReplying={replyingTo === c.id}
                  currentUser={currentUser}
                  isAdmin={isAdmin}
                  onSetReplyingTo={setReplyingTo}
                  onSubmit={submitReply}
                  onDeleted={(id) => { setComments((prev) => prev.filter((x) => x.id !== id)); }}
                  toast={toast}
                />
              ))}
            </div>
          )}
          {replyingTo === 'discussion' && !loadingComments && !commentsError && (
            <ReplyComposer
              replyToName={null}
              onCancel={() => { setReplyingTo(null); setShowComments(false); }}
              onSubmit={submitReply}
              placeholder="发表你的评论,支持 Markdown + KaTeX"
              toast={toast}
            />
          )}
        </div>
      )}

    </article>
    {/* 弹窗放在卡片外(fixed定位不受卡片transform影响) */}
    <ConfirmDialog
      open={confirmDelete}
      title="删除讨论"
      detail="确认删除这条讨论？删除后将同时移除所有评论和点赞。"
      confirmText="确认删除"
      danger
      onCancel={() => setConfirmDelete(false)}
      onConfirm={doDeleteDiscussion}
    />
    </>
  );
}

/* ══ 内联编辑讨论:和 composer 同一层级,非弹窗 ══ */
function InlineEditForm({
  initialTitle,
  initialContent,
  onCancel,
  onSave,
  toast,
}: {
  initialTitle: string;
  initialContent: string;
  onCancel: () => void;
  onSave: (title: string, content: string) => Promise<void> | void;
  toast?: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [content, setContent] = useState(initialContent);
  const [posting, setPosting] = useState(false);
  const canSave = content.trim().length > 0;
  const submit = async () => {
    if (!canSave || posting) return;
    setPosting(true);
    try { await onSave(title.trim(), content); } finally { setPosting(false); }
  };
  return (
    <div className="inline-edit-form">
      <input className="input" placeholder="一句话总结你的想法(可选)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <div style={{ height: 10 }} />
      <MarkdownToolbarEditor value={content} onChange={setContent} height={200} minHeight={150} maxHeight={480} toast={toast} />
      <div className="composer-footer">
        <span className="composer-hint">支持 Markdown + KaTeX 公式</span>
        <div className="flex gap-6">
          <button className="btn btn-sm btn-ghost" onClick={onCancel}>取消</button>
          <button className="btn btn-sm btn-primary" disabled={!canSave || posting} onClick={submit}>{posting ? '保存中' : '保存'}</button>
        </div>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════
 * 扁平评论项:单层显示,头部显示"→ @被回复者",支持权限删除
 * ══════════════════════════════════════════════════════════════ */
function FlatCommentItem({
  comment,
  parentAuthor,
  isReplying,
  currentUser,
  isAdmin,
  onSetReplyingTo,
  onSubmit,
  onDeleted,
  toast,
}: {
  comment: Comment;
  parentAuthor: string | null;
  isReplying: boolean;
  currentUser: User | null;
  isAdmin: boolean;
  onSetReplyingTo: (id: string | null) => void;
  onSubmit: (content: string) => Promise<void>;
  onDeleted: (id: string) => void;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isAuthor = currentUser != null && String(currentUser.id) === String(comment.authorId);
  const canDel = isAuthor || isAdmin;

  const doDelete = async () => {
    try {
      await api.deleteComment(comment.id);
      onDeleted(comment.id);
      toast('success', '评论已删除');
    } catch (error) { toast('error', actionError(error, '删除评论失败，请重试')); }
  };

  return (
    <div className="comment-item">
      <Avatar name={comment.authorName} avatarText={comment.authorAvatarText} avatarUrl={comment.authorAvatarUrl} size="sm" />

      <div className="comment-main">
        <div className="comment-head">
          {profileHref(comment.authorId) ? (
            <AppLink className="comment-author" href={profileHref(comment.authorId)!}>{comment.authorName}</AppLink>
          ) : <b>{comment.authorName}</b>}
          {parentAuthor && <span className="reply-ref">→ @{parentAuthor}</span>}
          <span className="comment-head-spacer" />
          <time>{timeAgo(comment.createdAt)}</time>
          <span className="reply-icon-btn" onClick={() => onSetReplyingTo(isReplying ? null : comment.id)} title={`回复 @${comment.authorName}`}>
            <Reply width={13} height={13} />
          </span>
          {canDel && (
            <span className="reply-icon-btn danger" onClick={doDelete} title="删除">
              <Trash2 width={13} height={13} />
            </span>
          )}
        </div>
        <div className="comment-text"><RichText text={comment.contentMarkdown} compact /></div>

        {isReplying && (
          <ReplyComposer
            replyToName={comment.authorName}
            onCancel={() => onSetReplyingTo(null)}
            onSubmit={onSubmit}
            placeholder={`回复 @${comment.authorName},支持 Markdown`}
            toast={toast}
          />
        )}
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════
 * 回复 composer
 * ══════════════════════════════════════════════════════════════ */
function ReplyComposer({
  replyToName,
  onCancel,
  onSubmit,
  placeholder,
  toast,
}: {
  replyToName: string | null;
  onCancel: () => void;
  onSubmit: (content: string) => Promise<void>;
  placeholder: string;
  toast?: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [text, setText] = useState('');
  const [posting, setPosting] = useState(false);
  const submit = async () => {
    if (!text.trim() || posting) return;
    setPosting(true);
    try { await onSubmit(text); setText(''); }
    catch (error) { toast?.('error', actionError(error, '回复失败，请重试')); }
    finally { setPosting(false); }
  };
  return (
    <div className="reply-composer" inert={posting}>
      {replyToName && (
        <div className="reply-to">
          回复 <b>@{replyToName}</b>
          <button onClick={onCancel} className="t-xs" aria-label="取消回复">×</button>
        </div>
      )}
      <MarkdownToolbarEditor value={text} onChange={setText} height={120} minHeight={100} maxHeight={360} toast={toast} />
      <div className="composer-footer">
        <span className="composer-hint">支持 Markdown + KaTeX 公式</span>
        <div className="flex gap-6">
          <button className="btn btn-sm btn-ghost" onClick={onCancel}>取消</button>
          <button className="btn btn-sm btn-primary" disabled={!text.trim() || posting} onClick={submit}>{posting ? '发布中' : '回复'}</button>
        </div>
      </div>
    </div>
  );
}
