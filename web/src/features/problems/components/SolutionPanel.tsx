import { actionError } from '../../../shared/api/http';
import { RequestFailure } from '../../../shared/components/RequestFailure';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { AppLink } from '../../../shared/ui/AppLink';
import { Award, MessageSquare, Pencil, Share2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Solution, User } from '../../../shared/types';
import { Avatar, Badge, Button, ConfirmDialog, MarkdownToolbarEditor, RichText } from '../../../shared/ui';
import { profileHref } from '../../../shared/lib/router';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 题解 tab(唯一官方题解, 每题 1 条),FR-P0221 */
export function SolutionPanel(props: {
  problemHref: string;
  problemNo: string;
  user: User;
  isAdmin: boolean;
  isCreator: boolean;
  solution: Solution | null;
  loading: boolean;
  failed: boolean;
  error: unknown;
  onRetry: () => void;
  onSaveSolution: (contentMarkdown: string, language?: string) => Promise<void>;
  onDeleteSolution: () => Promise<void>;
  onInsertTemplate: () => void;
  onGoDiscussion: () => void;
  toast: ToastFn;
}) {
  const { problemHref, problemNo, user, isAdmin, isCreator, solution, loading, failed, error, onRetry, onSaveSolution, onDeleteSolution, onInsertTemplate, onGoDiscussion, toast } = props;
  const canEdit = isAdmin || isCreator;

  const [editing, setEditing] = useState(false);
  const [editContent, setEditContent] = useState('');
  const [editLang, setEditLang] = useState<string | undefined>(undefined);
  const [posting, setPosting] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const startEdit = () => {
    setEditContent(solution?.contentMarkdown ?? '');
    setEditLang(solution?.language);
    setEditing(true);
  };

  const cancelEdit = () => {
    if (editContent.trim() !== (solution?.contentMarkdown ?? '')) {
      setConfirmDiscard(true);
    } else {
      setEditing(false);
    }
  };

  const save = async () => {
    if (!editContent.trim()) return toast('error', '请输入题解内容');
    setPosting(true);
    try {
      await onSaveSolution(editContent, editLang);
      setEditing(false);
      toast('success', '题解已保存');
    } catch (error) {
      toast('error', actionError(error, '保存失败,请稍后重试'));
    } finally {
      setPosting(false);
    }
  };

  const doDelete = async () => {
    try {
      await onDeleteSolution();
      setConfirmDelete(false);
      toast('success', '题解已删除');
    } catch (error) {
      toast('error', actionError(error, '删除失败'));
    }
  };

  const shareUrl = `${window.location.origin}${window.location.pathname}${problemHref}?tab=solution`;

  return (
    <div className="prob-section lc-section">
      <div className="lc-titlebar">
        <div>
          <h1><span className="pid">{problemNo ? `${problemNo}.` : ''}</span>题解</h1>
          <p className="muted">官方精选题解,支持 Markdown + KaTeX。</p>
        </div>
        <span className="official-chip"><Award width={12} height={12} />官方精选</span>
      </div>

      {failed ? (
        <RequestFailure resource="题解" error={error} retry={onRetry} />
      ) : loading ? (
        <div className="lc-card solution-card"><Skeleton layout="text" /></div>
      ) : solution && !editing ? (
        <article id={`solution-${solution.id}`} className="lc-card solution-card">
          <div className="lc-card-hd">
            <Avatar name={solution.authorName} avatarText={solution.authorAvatarText} avatarUrl={solution.authorAvatarUrl} size="sm" />
            <div>
              {profileHref(solution.authorId) ? (
                <AppLink className="lc-author-name" href={profileHref(solution.authorId)!}>{solution.authorName}</AppLink>
              ) : <b>{solution.authorName}</b>}
              <small>{solution.language ? `参考语言: ${solution.language}` : '官方题解 · 复杂度分析'}</small>
            </div>
            <div className="sp" />
            {solution.language && <Badge tone="info">{solution.language}</Badge>}
          </div>
          <RichText text={solution.contentMarkdown} />
          <div className="lc-actions solution-actions">
            <Button className="btn-sm btn-ghost" icon={<Share2 width={15} height={15} />} onClick={() => { navigator.clipboard?.writeText(shareUrl); toast('success', '链接已复制'); }}>分享</Button>
            <Button className="btn-ghost btn-sm" icon={<MessageSquare />} onClick={onGoDiscussion}>去讨论</Button>
            {canEdit && <Button className="btn-ghost btn-sm" icon={<Pencil />} onClick={startEdit}>编辑</Button>}
            {canEdit && <Button className="btn-ghost btn-sm danger" icon={<Trash2 />} onClick={() => setConfirmDelete(true)}>删除</Button>}
          </div>
        </article>
      ) : editing ? (
        <div className="lc-card solution-card">
          <div className="lc-card-hd">
            <Avatar size="sm" name={user.realName || user.username} avatarText={user.avatarText || (user.realName || user.username).slice(0, 1)} avatarUrl={user.avatarUrl} />
            <div>
              <b>{user.realName || user.username}</b>
              <small>正在编辑题解</small>
            </div>
          </div>
          <MarkdownToolbarEditor value={editContent} onChange={setEditContent} height={240} minHeight={180} maxHeight={520} toast={toast} />
          <div className="composer-footer">
            <span className="composer-hint">支持 Markdown + KaTeX 公式</span>
            <div className="flex gap-6">
              <button className="btn btn-sm btn-ghost" onClick={cancelEdit}>取消</button>
              <button className="btn btn-sm btn-primary" disabled={!editContent.trim() || posting} onClick={save}>{posting ? '保存中' : '保存'}</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="lc-card solution-card solution-empty">
          <div className="empty-icon"><Award /></div>
          <h3>暂无题解</h3>
          <p>这道题还没有官方题解,管理员可撰写发布。</p>
          {canEdit && <Button className="btn-primary btn-sm" icon={<Pencil />} onClick={startEdit}>撰写题解</Button>}
        </div>
      )}

      <ConfirmDialog
        open={confirmDiscard}
        title="放弃修改?"
        detail="你已修改内容,确定要放弃吗?"
        confirmText="放弃"
        danger
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => { setConfirmDiscard(false); setEditing(false); }}
      />
      <ConfirmDialog
        open={confirmDelete}
        title="删除题解?"
        detail="确认删除这条题解?此操作不可恢复。"
        confirmText="确认删除"
        danger
        onCancel={() => setConfirmDelete(false)}
        onConfirm={doDelete}
      />
    </div>
  );
}
