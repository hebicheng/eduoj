import { Lock, MessageSquare, Pencil, Send } from 'lucide-react';
import { useState } from 'react';
import type { Discussion, User } from '../../../shared/types';
import { Badge, Button, MarkdownToolbarEditor } from '../../../shared/ui';
import { navigate } from '../../../shared/lib/router';
import { DiscussionCard } from './DiscussionCard';

/** 讨论 tab(社区,FR-P0222)。lc-section 风格对齐其他 tab */
export function DiscussionPanel(props: {
  problemHref: string;
  problemNo: string;
  user: User;
  discussions: Discussion[];
  loading: boolean;
  isAdmin: boolean;
  onVote: (id: string) => void;
  onPromote: (d: Discussion) => void;
  onPost: (title: string, content: string) => void;
  onComment: (discussionId: string, content: string) => void;
  onDeleteDiscussion: (discussionId: string) => void;
  onUpdateDiscussion: (d: Discussion) => void;
  onAdopted: (discussionId: string) => void;
  toast: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const { problemHref, problemNo, user, discussions, isAdmin, onVote, onPromote, onPost, onComment, onDeleteDiscussion, onUpdateDiscussion, onAdopted, toast } = props;

  // 采纳讨论为题解:调后端 + 标记本地状态
  const handlePromote = async (d: Discussion) => {
    if (d.status === 'adopted') return;
    await onPromote(d);
    onAdopted(d.id);
  };

  // 分享深链:定位到本题讨论 tab + 具体讨论锚点 (单 fragment, ? 参数放在 # 前面是位置标记,真正锚点用 #discussion-{id})
  const buildShareUrl = (discussionId: string) => {
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}${problemHref}?tab=discussion&_anchor=discussion-${discussionId}`;
  };
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [expandComposer, setExpandComposer] = useState(discussions.length === 0);

  const post = () => {
    const t = title.trim(); const body = text.trim();
    if (!body) return toast('error', '请输入讨论内容');
    onPost(t || '讨论', body);
    setTitle(''); setText(''); setExpandComposer(false);
  };

  return (
    <div className="prob-section lc-section">
      {/* 头部:对齐 solution panel 的 lc-titlebar */}
      <div className="lc-titlebar">
        <div>
          <h1><span className="pid">{problemNo ? `${problemNo}.` : ''}</span>讨论</h1>
          <p className="muted">分享解题思路、边界条件或值得注意的错例,支持 Markdown + KaTeX。</p>
        </div>
        <span className="badge gray"><MessageSquare width={12} height={12} />{discussions.length}</span>
      </div>

      {/* Composer:游客不可评论（显示登录提示）；登录用户有讨论时折叠、无讨论直接显示 */}
      {user.id === '__guest__' ? (
        <div className="discussion-guest-tip">
          <Lock size={14} style={{ color: 'var(--ink-3)' }} />
          <span>登录后可参与讨论</span>
          <div className="sp" />
          <Button className="btn-primary btn-sm" onClick={() => navigate('/login', { replace: true })}>去登录</Button>
        </div>
      ) : expandComposer ? (
        <div className="discussion-composer">
          <div className="composer-avatar"><span className="avatar sm">{user.avatarText}</span></div>
          <div className="composer-body">
            <input className="input composer-title" placeholder="一句话总结你的想法(可选)" value={title} onChange={(e) => setTitle(e.target.value)} />
            <MarkdownToolbarEditor value={text} onChange={setText} height={180} minHeight={120} maxHeight={420} toast={toast} />
            <div className="composer-footer">
              <span className="composer-hint">支持 Markdown + KaTeX 公式</span>
              <div className="flex gap-6">
                <button className="btn btn-sm btn-ghost" onClick={() => discussions.length > 0 && setExpandComposer(false)}>取消</button>
                <Button className="btn-primary btn-sm" icon={<Send />} disabled={!text.trim()} onClick={post}>发布讨论</Button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <button className="composer-collapsed" onClick={() => setExpandComposer(true)}>
          <span className="avatar sm">{user.avatarText}</span>
          <span className="muted">发表评论…</span>
          <div className="sp" />
          <MessageSquare width={15} height={15} style={{ color: 'var(--ink-4)' }} />
        </button>
      )}

      {/* 讨论流 */}
      <div className="discussion-feed">
        {discussions.length === 0 && !expandComposer && (
          <div className="discussion-empty">
            <div className="empty-icon"><Pencil /></div>
            <h3>还没有讨论</h3>
            <p>分享你的解题思路、边界条件或值得注意的错例。</p>
          </div>
        )}
        {discussions.filter(Boolean).map((d, i) => (
          <DiscussionCard
            key={d.id}
            discussion={d}
            index={i}
            isAdmin={isAdmin}
            currentUser={user}
            onVote={onVote}
            onPromote={handlePromote}
            onComment={onComment}
            onDeleted={onDeleteDiscussion}
            onUpdated={onUpdateDiscussion}
            buildShareUrl={buildShareUrl}
            toast={toast}
          />
        ))}
      </div>
    </div>
  );
}
