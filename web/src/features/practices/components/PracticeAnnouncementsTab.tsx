import { Eye, EyeOff, Megaphone, Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../../../shared/api';
import { AnnouncementDetailModal, AnnouncementList, type AnnouncementListItem } from '../../../shared/components/AnnouncementList';
import { Button, Card, CardHeader, ConfirmDialog, EmptyState, MarkdownToolbarEditor, Modal, Switch } from '../../../shared/ui';
import type { ContestAnnouncement, Practice, User } from '../../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

function toListItem(item: ContestAnnouncement): AnnouncementListItem {
  const time = item.createdAt ? new Date(item.createdAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  const preview = (item.contentMd || '').replace(/[#>*_`\n]/g, ' ').trim().slice(0, 80) || '点击查看公告详情';
  return {
    id: item.id,
    avatar: item.authorAvatar || (item.authorName || '公').slice(0, 1),
    tone: item.pinned ? 'g5' : 'g4',
    name: item.authorName || '管理员',
    group: item.hidden ? '已隐藏' : item.pinned ? '置顶公告' : '练习公告',
    time,
    title: item.title,
    preview,
    body: item.contentMd,
  };
}

/** 练习公告（docs/23 §6.3）：与比赛公告行为一致，走 /api/practices/{id}/announcements。 */
export function PracticeAnnouncementsTab({
  practice, announcements, user, toast, onChange,
}: {
  practice: Practice;
  announcements: ContestAnnouncement[];
  user: User;
  toast: ToastFn;
  onChange?: (items: ContestAnnouncement[]) => void;
}) {
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<AnnouncementListItem | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<ContestAnnouncement | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ContestAnnouncement | null>(null);
  const [title, setTitle] = useState('');
  const [contentMd, setContentMd] = useState('');
  const [pinned, setPinned] = useState(false);
  const [busy, setBusy] = useState(false);

  const canManage = Boolean(practice.access?.canManage) || user.id === practice.creatorId || user.role === 'admin' || user.role === 'super' || (user.roles || []).some((role) => role === 'admin' || role === 'super');
  const listItems = useMemo(() => announcements.map(toListItem), [announcements]);

  const startEdit = (item: ContestAnnouncement) => {
    setSelectedAnnouncement(null);
    setEditing(item);
    setTitle(item.title);
    setContentMd(item.contentMd);
    setPinned(Boolean(item.pinned));
    setCreateOpen(true);
  };

  const save = async () => {
    if (!title.trim()) {
      toast('error', '请填写公告标题');
      return;
    }
    setBusy(true);
    try {
      const saved = editing
        ? await api.updatePracticeAnnouncement(practice.id, editing.id, { title: title.trim(), contentMd, pinned })
        : await api.createPracticeAnnouncement(practice.id, { title: title.trim(), contentMd, pinned });
      onChange?.(editing ? announcements.map((item) => item.id === saved.id ? saved : item) : [saved, ...announcements]);
      toast('success', editing ? '公告已更新' : '公告已发布');
      setCreateOpen(false);
      setEditing(null);
      setTitle('');
      setContentMd('');
      setPinned(false);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const updateVisibility = async (item: ContestAnnouncement) => {
    setBusy(true);
    try {
      const saved = await api.updatePracticeAnnouncement(practice.id, item.id, { hidden: !item.hidden });
      onChange?.(announcements.map((current) => current.id === saved.id ? saved : current));
      toast('success', saved.hidden ? '公告已隐藏' : '公告已恢复显示');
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
      await api.deletePracticeAnnouncement(practice.id, deleteTarget.id);
      onChange?.(announcements.filter((item) => item.id !== deleteTarget.id));
      setSelectedAnnouncement(null);
      setDeleteTarget(null);
      toast('success', '公告已删除');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const actionButtons = (id: string) => {
    const item = announcements.find((current) => current.id === id);
    if (!canManage || !item) return null;
    return <>
      <Button className="btn-icon btn-sm btn-ghost" icon={<Pencil />} title="编辑公告" disabled={busy} onClick={() => startEdit(item)} />
      <Button className="btn-icon btn-sm btn-ghost" icon={item.hidden ? <Eye /> : <EyeOff />} title={item.hidden ? '恢复显示' : '隐藏公告'} disabled={busy} onClick={() => void updateVisibility(item)} />
      <Button className="btn-icon btn-sm btn-ghost" icon={<Trash2 />} title="删除公告" disabled={busy} onClick={() => setDeleteTarget(item)} />
    </>;
  };

  return (
    <>
      <div className="mt-16">
        <Card>
          <CardHeader
            title="练习公告"
            icon={<Megaphone style={{ color: 'var(--brand)' }} />}
            action={canManage ? (
              <Button className="btn-primary btn-sm" icon={<Plus />} onClick={() => { setEditing(null); setTitle(''); setContentMd(''); setPinned(false); setCreateOpen(true); }}>发布公告</Button>
            ) : null}
          />
          <div className="card-bd">
            {listItems.length ? (
              <AnnouncementList announcements={listItems} onOpen={setSelectedAnnouncement} showTitle actions={(item) => actionButtons(item.id)} />
            ) : (
              <EmptyState title="暂无公告" detail="管理员发布的练习通知会显示在这里。" icon={<Megaphone />} />
            )}
          </div>
        </Card>
      </div>

      <AnnouncementDetailModal announcement={selectedAnnouncement} onClose={() => setSelectedAnnouncement(null)} actions={(item) => actionButtons(item.id)} />

      <Modal
        title={editing ? '编辑练习公告' : '发布练习公告'}
        open={createOpen}
        onClose={() => { if (!busy) setCreateOpen(false); }}
        footer={(
          <>
            <Button className="btn-ghost btn-sm" disabled={busy} onClick={() => { setCreateOpen(false); setEditing(null); }}>取消</Button>
            <Button className="btn-primary btn-sm" disabled={busy} onClick={() => void save()}>{busy ? '保存中' : editing ? '保存修改' : '发布'}</Button>
          </>
        )}
      >
        <div className="flex col gap-12">
          <label className="form-field"><span>标题</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：D 题数据修正说明" /></label>
          <label className="form-field">
            <span>内容</span>
            <MarkdownToolbarEditor
              value={contentMd}
              onChange={setContentMd}
              height={240}
              minHeight={160}
              maxHeight={520}
              placeholder="支持 Markdown、代码块和 KaTeX 公式"
              toast={toast}
            />
          </label>
          <div className="work-item">
            <div>
              <b>置顶公告</b>
              <p className="muted">置顶公告始终排在公告列表最前。</p>
            </div>
            <div className="sp" />
            <Switch checked={pinned} onChange={setPinned} label={pinned ? '已置顶' : '置顶'} />
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除公告"
        detail="删除后无法恢复，已发布的通知将不再对练习者显示。"
        confirmText="确认删除"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void remove()}
      />
    </>
  );
}
