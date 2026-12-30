import { AppLink } from '../../../shared/ui/AppLink';
import { Eye, EyeOff, Lock, Megaphone, MessageSquareText, Reply, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../../shared/api';
import { profileHref } from '../../../shared/lib/router';
import { Badge, Button, Avatar, Card, CardHeader, ConfirmDialog, EmptyState, MarkdownToolbarEditor, Modal, RichText } from '../../../shared/ui';
import { SelectMenu } from '../../../shared/components/SelectMenu';
import type { ContestClarification, Practice, User } from '../../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 练习答疑/讨论（docs/23 §6.3）：与比赛行为一致，走 /api/practices/{id}/clarifications。 */
export function PracticeClarificationsTab({
  practice, problemLabels, items, user, toast, onChange, onPromoted,
}: {
  practice: Practice;
  problemLabels: string[];
  items: ContestClarification[];
  user: User;
  toast: ToastFn;
  onChange?: (items: ContestClarification[]) => void;
  onPromoted?: () => void;
}) {
  const [askOpen, setAskOpen] = useState(false);
  const [replyOpen, setReplyOpen] = useState<ContestClarification | null>(null);
  const [title, setTitle] = useState('');
  const [contentMd, setContentMd] = useState('');
  const [problemLabel, setProblemLabel] = useState('');
  const [replyMd, setReplyMd] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ContestClarification | null>(null);

  const competitive = practice.competitive as (typeof practice.competitive & { interaction?: { clarificationEnabled?: boolean; problemDiscussionEnabled?: boolean } }) | undefined;
  const clarificationEnabled = competitive?.interaction?.clarificationEnabled ?? true;
  const canManage = Boolean(practice.access?.canManage) || user.id === practice.creatorId || user.role === 'admin' || user.role === 'super' || (user.roles || []).some((role) => role === 'admin' || role === 'super');
  const canAsk = Boolean(practice.access?.canSubmit) || canManage;
  const labels = problemLabels;

  const ask = async () => {
    if (!title.trim()) {
      toast('error', '请填写提问标题');
      return;
    }
    setBusy(true);
    try {
      const created = await api.createPracticeClarification(practice.id, {
        title: title.trim(),
        contentMd,
        problemLabel: problemLabel || undefined,
      });
      onChange?.([created, ...items]);
      toast('success', '提问已提交');
      setAskOpen(false);
      setTitle('');
      setContentMd('');
      setProblemLabel('');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const reply = async () => {
    if (!replyOpen) return;
    if (!replyMd.trim()) {
      toast('error', '请填写回复内容');
      return;
    }
    setBusy(true);
    try {
      const updated = await api.replyPracticeClarification(practice.id, replyOpen.id, { replyMd });
      onChange?.(items.map((item) => (item.id === updated.id ? updated : item)));
      toast('success', '已回复');
      setReplyOpen(null);
      setReplyMd('');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const updateVisibility = async (item: ContestClarification) => {
    setBusy(true);
    try {
      const saved = await api.updatePracticeClarification(practice.id, item.id, { hidden: !item.hidden });
      onChange?.(items.map((current) => current.id === saved.id ? saved : current));
      toast('success', saved.hidden ? '答疑已隐藏' : '答疑已恢复显示');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api.deletePracticeClarification(practice.id, deleteTarget.id);
      onChange?.(items.filter((item) => item.id !== deleteTarget.id));
      setDeleteTarget(null);
      toast('success', '答疑已删除');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!clarificationEnabled) {
    return <EmptyState title="答疑未开启" detail="管理员关闭了本练习答疑区。" icon={<Lock />} />;
  }

  return (
    <>
      <Card>
        <CardHeader
          title="练习答疑"
          icon={<MessageSquareText style={{ color: 'var(--brand)' }} />}
          action={canAsk ? (
            <Button className="btn-primary btn-sm" icon={<Send />} onClick={() => setAskOpen(true)}>我要提问</Button>
          ) : (
            <span className="muted t-sm">登录后可提问</span>
          )}
        />
        <div className="card-bd flex col gap-12">
          {items.length === 0 ? (
            <EmptyState title="暂无答疑" detail="练习者提问后，管理员回复会对全场可见。" icon={<MessageSquareText />} />
          ) : items.map((item) => (
            <div key={item.id} className="card card-pad" style={{ background: 'var(--panel-2)' }}>
              <div className="flex items-center gap-8 wrap">
                <Avatar
                  name={item.authorName || '?'}
                  avatarText={item.authorAvatar}
                  avatarUrl={item.authorAvatarUrl}
                  size="sm"
                />
                {profileHref(item.authorId) ? (
                  <AppLink className="clar-author" href={profileHref(item.authorId)!}>{item.authorName || '练习者'}</AppLink>
                ) : <b>{item.authorName || '练习者'}</b>}
                {item.problemLabel ? <Badge tone="gray">题 {item.problemLabel}</Badge> : <Badge tone="gray">全局</Badge>}
                <Badge tone={item.status === 'answered' ? 'ac' : item.status === 'closed' ? 'gray' : 'tle'}>
                  {item.status === 'answered' ? '已回复' : item.status === 'closed' ? '已关闭' : '待回复'}
                </Badge>
                {canManage && item.hidden ? <Badge tone="gray">已隐藏</Badge> : null}
                <span className="sp" />
                <span className="muted t-xs">
                  {item.createdAt ? new Date(item.createdAt).toLocaleString('zh-CN') : ''}
                </span>
              </div>
              <div className="mt-8"><b>{item.title}</b></div>
              <div className="mt-6"><RichText text={item.contentMd} compact /></div>
              {item.replyMd ? (
                <div className="mt-12" style={{ borderLeft: '3px solid var(--brand)', paddingLeft: 12 }}>
                  <div className="muted t-xs mb-4">官方回复 · {profileHref(item.replyAuthorId) ? (
                    <AppLink className="clar-reply-author" href={profileHref(item.replyAuthorId)!}>{item.replyAuthorName || '管理员'}</AppLink>
                  ) : (item.replyAuthorName || '管理员')}</div>
                  <RichText text={item.replyMd} compact />
                </div>
              ) : null}
              {canManage ? (
                <div className="mt-12 flex gap-8 wrap">
                  {item.status !== 'closed' && !item.replyMd ? (
                    <Button className="btn-soft btn-sm" icon={<Reply />} onClick={() => { setReplyOpen(item); setReplyMd(''); }}>回复</Button>
                  ) : null}
                  {item.replyMd ? (
                    <Button
                      className="btn-soft btn-sm"
                      icon={<Megaphone />}
                      disabled={busy}
                      onClick={() => {
                        void (async () => {
                          setBusy(true);
                          try {
                            await api.promotePracticeClarification(practice.id, item.id);
                            onPromoted?.();
                            toast('success', '已升级为练习公告');
                          } catch (e) {
                            toast('error', e instanceof Error ? e.message : String(e));
                          } finally {
                            setBusy(false);
                          }
                        })();
                      }}
                    >升级为公告</Button>
                  ) : null}
                  <Button
                    className="btn-icon btn-sm btn-ghost"
                    icon={item.hidden ? <Eye /> : <EyeOff />}
                    title={item.hidden ? '恢复显示' : '隐藏答疑'}
                    disabled={busy}
                    onClick={() => void updateVisibility(item)}
                  />
                  <Button
                    className="btn-icon btn-sm btn-ghost"
                    icon={<Trash2 />}
                    title="删除答疑"
                    disabled={busy}
                    onClick={() => setDeleteTarget(item)}
                  />
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </Card>

      <Modal
        title="提交答疑"
        open={askOpen}
        onClose={() => { if (!busy) setAskOpen(false); }}
        footer={(
          <>
            <Button className="btn-ghost btn-sm" disabled={busy} onClick={() => setAskOpen(false)}>取消</Button>
            <Button className="btn-primary btn-sm" disabled={busy} onClick={() => void ask()}>{busy ? '提交中' : '提交'}</Button>
          </>
        )}
      >
        <div className="flex col gap-12">
          <label className="form-field">
            <span>关联题目（可选）</span>
            <SelectMenu
              value={problemLabel}
              onChange={setProblemLabel}
              options={[{ value: '', label: '全局问题' }, ...labels.map((label) => ({ value: label, label }))]}
              placeholder="全局问题"
            />
          </label>
          <label className="form-field"><span>标题</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="简要描述你的问题" /></label>
          <label className="form-field"><span>详情</span><MarkdownToolbarEditor value={contentMd} onChange={setContentMd} height={200} minHeight={150} maxHeight={480} placeholder="请勿泄露具体代码" toast={toast} /></label>
        </div>
      </Modal>

      <Modal
        title={replyOpen ? `回复：${replyOpen.title}` : '回复答疑'}
        open={Boolean(replyOpen)}
        onClose={() => { if (!busy) setReplyOpen(null); }}
        footer={(
          <>
            <Button className="btn-ghost btn-sm" disabled={busy} onClick={() => setReplyOpen(null)}>取消</Button>
            <Button className="btn-primary btn-sm" disabled={busy} onClick={() => void reply()}>{busy ? '提交中' : '发布回复'}</Button>
          </>
        )}
      >
        <MarkdownToolbarEditor value={replyMd} onChange={setReplyMd} height={200} minHeight={150} maxHeight={480} placeholder="官方回复内容" toast={toast} />
      </Modal>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除答疑"
        detail="删除后无法恢复，提问与官方回复都会一并移除。"
        confirmText="确认删除"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void remove()}
      />
    </>
  );
}
