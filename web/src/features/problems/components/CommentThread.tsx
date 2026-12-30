import { AppLink } from '../../../shared/ui/AppLink';
import { Send } from 'lucide-react';
import { formatDistanceStrict } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { useState } from 'react';
import type { Comment } from '../../../shared/types';
import { profileHref } from '../../../shared/lib/router';
import { Button, Avatar, MarkdownToolbarEditor, RichText } from '../../../shared/ui';

/** 精致评论串(题解/讨论共用):头像 + 内容 + composer */
export function CommentThread({ comments, onPost, disabled }: {
  comments: Comment[];
  onPost: (contentMarkdown: string) => Promise<void> | void;
  disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const [posting, setPosting] = useState(false);
  const handlePost = async () => {
    if (!text.trim() || posting) return;
    setPosting(true);
    try { await onPost(text); setText(''); } finally { setPosting(false); }
  };
  return (
    <div className="comment-thread">
      {comments.length > 0 && (
        <div className="comment-list">
          {comments.map((c) => (
            <div className="comment-item" key={c.id}>
              <div className="comment-avatar"><Avatar name={c.authorName} avatarText={c.authorAvatarText} avatarUrl={c.authorAvatarUrl} size="xs" /></div>
              <div className="comment-main">
                <div className="comment-head">
                  {profileHref(c.authorId) ? (
                    <AppLink className="comment-author" href={profileHref(c.authorId)!}>{c.authorName}</AppLink>
                  ) : <b>{c.authorName}</b>}
                  <time className="t-xs">{formatDistanceStrict(new Date(c.createdAt), new Date(), { addSuffix: true, locale: zhCN })}</time>
                </div>
                <div className="comment-text"><RichText text={c.contentMarkdown} compact /></div>
              </div>
            </div>
          ))}
        </div>
      )}
      {!disabled && (
        <div className="comment-composer">
          <div className="composer-avatar"><span className="avatar xs">我</span></div>
          <div className="composer-expand">
            <MarkdownToolbarEditor value={text} onChange={setText} height={96} minHeight={72} maxHeight={260} />
            <div className="composer-footer">
              <span className="composer-hint">支持 Markdown + KaTeX</span>
              <Button className="btn-primary btn-sm" icon={<Send />} disabled={posting || !text.trim()} onClick={handlePost}>{posting ? '发布中' : '回复'}</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
