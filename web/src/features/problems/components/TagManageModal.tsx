import { useListRequest } from '../../../shared/hooks/useListRequest';
import { ListPlaceholder } from '../../../shared/components/ListPlaceholder';
import { Pencil, Plus, Tags, Trash2, X, Save, CheckCircle2, XCircle, SearchX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, type TagItem } from '../../../shared/api';
import { Badge, Button, ConfirmDialog, EmptyState, Modal, Pagination, SearchBox, useSearchKeywordState } from '../../../shared/ui';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const TABS = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待审核' },
  { key: 'approved', label: '已通过' },
  { key: 'rejected', label: '已驳回' },
] as const;

const STATUS_META: Record<string, { label: string; tone: string }> = {
  pending: { label: '待审核', tone: 'info' },
  approved: { label: '已通过', tone: 'ac' },
  rejected: { label: '已驳回', tone: 'wa' },
};

/**
 * 超管标签管理弹框（与全站题目管理同款 tabs 布局）：
 * 状态 tab（含计数）+ 新建标签 + 表格；行操作：编辑（改名）/ 通过 / 驳回 / 删除。
 */
export function TagManageModal({ open, onClose, toast }: {
  open: boolean;
  onClose: () => void;
  toast: ToastFn;
}) {
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize] = useState(15);
  const [items, setItems] = useState<TagItem[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const request = useListRequest();
  const [busyId, setBusyId] = useState<number | null>(null);
  const [removeTarget, setRemoveTarget] = useState<TagItem | null>(null);
  // 搜索
  const { inputValue: searchInput, keyword, setInputValue: setSearchInput, commitKeyword } = useSearchKeywordState();
  // 新建
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  // 行内编辑
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');

  const load = () => {
    request.run(() => api.manageTags({ status, keyword: keyword || undefined, pageNo: page, pageSize }), res => {
      setItems(res.items);
      setTotal(res.total);
      setCounts(res.counts ?? {});
    });
  };

  useEffect(() => {
    if (!open) return;
    setPage(1);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, status, keyword]);

  useEffect(() => {
    if (open && page > 1) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  const create = async () => {
    const name = newName.trim();
    if (!name) return;
    if (creating) return;
    setCreating(true);
    try {
      await api.createTag(name);
      toast('success', `标签「${name}」已创建`);
      setNewName('');
      load();
    } catch (e) {
      toast('error', e instanceof Error && e.message ? e.message : '创建失败');
    } finally {
      setCreating(false);
    }
  };

  const startEdit = (tag: TagItem) => {
    setEditingId(tag.id);
    setEditName(tag.name);
  };

  const saveEdit = async () => {
    const name = editName.trim();
    if (!name || editingId == null) { setEditingId(null); return; }
    try {
      await api.updateTag(editingId, name);
      toast('success', '标签已更新');
      setEditingId(null);
      load();
    } catch (e) {
      toast('error', e instanceof Error && e.message ? e.message : '更新失败');
    }
  };

  const review = async (tag: TagItem, approved: boolean) => {
    if (busyId != null) return;
    setBusyId(tag.id);
    try {
      await api.reviewTag(tag.id, approved);
      toast('success', approved ? `「${tag.name}」已通过审核` : `「${tag.name}」已驳回`);
      load();
    } catch (e) {
      toast('error', e instanceof Error && e.message ? e.message : '操作失败');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async () => {
    if (!removeTarget) return;
    try {
      await api.deleteTag(removeTarget.id);
      toast('success', `标签「${removeTarget.name}」已删除`);
      setRemoveTarget(null);
      load();
    } catch (e) {
      toast('error', e instanceof Error && e.message ? e.message : '删除失败');
    }
  };

  return (
    <Modal title="标签管理" open={open} onClose={onClose} wide
      footer={(
        <div className="tag-manage-footer">
          <div className="create-row">
            <input
              className="input"
              style={{ maxWidth: 240 }}
              value={newName}
              placeholder="输入新标签名，回车添加"
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) create(); }}
            />
            <Button className="btn-primary btn-sm" icon={<Plus size={13} />} disabled={creating || !newName.trim()} onClick={create}>
              {creating ? '创建中…' : '新建标签'}
            </Button>
          </div>
          <span className="muted t-sm">新建即通过审核，立即生效</span>
          <div className="close-row">
            <Button className="btn-ghost" onClick={onClose}>关闭</Button>
          </div>
        </div>
      )}>
      {/* 状态 tabs（与全站题目管理一致）+ 搜索（手机端各一行） */}
      <div className="tag-manage-controls">
        <div className="tabs problem-manage-tabs tab-wrap" style={{ marginBottom: 0 }}>
          {TABS.map((t) => (
            <button key={t.key} className={status === t.key ? 'active' : ''} onClick={() => setStatus(t.key)}>
              {t.label}
              <span className={`cnt ${t.key === 'pending' && (counts.pending ?? 0) > 0 ? 'cnt-danger' : ''}`}>{counts[t.key] ?? 0}</span>
            </button>
          ))}
        </div>
        <SearchBox
          value={searchInput}
          onChange={setSearchInput}
          onSearch={(kw) => { commitKeyword(kw); setPage(1); }}
          live
          placeholder="搜索标签…"
        />
      </div>

      {request.failed || (request.loading && !items.length) ? (
        <ListPlaceholder request={request} layout="table" />
      ) : items.length ? (
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>标签</th>
                <th style={{ width: 100 }}>状态</th>
                <th style={{ width: 140 }}>创建人</th>
                <th style={{ width: 160 }}>创建时间</th>
                <th style={{ width: 230 }} />
              </tr>
            </thead>
            <tbody>
              {items.map((tag) => {
                const meta = STATUS_META[tag.status] ?? STATUS_META.pending;
                const editing = editingId === tag.id;
                return (
                  <tr key={tag.id}>
                    <td>
                      {editing ? (
                        <input className="input" style={{ maxWidth: 180 }} value={editName}
                          autoFocus onChange={(e) => setEditName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.nativeEvent.isComposing) return;
                            if (e.key === 'Enter') saveEdit();
                            if (e.key === 'Escape') setEditingId(null);
                          }} />
                      ) : (
                        <span className={`tag muted${tag.status === 'approved' ? ' brand' : ''}${tag.status === 'pending' ? ' pending' : ''}${tag.status === 'rejected' ? ' rejected' : ''}`}>{tag.name}</span>
                      )}
                    </td>
                    <td><Badge tone={meta.tone}>{meta.label}</Badge></td>
                    <td className="muted t-sm">{tag.createdByName || `#${tag.createdBy}`}</td>
                    <td className="muted t-sm">{tag.createdAt ? new Date(tag.createdAt).toLocaleString() : '-'}</td>
                    <td>
                      <div className="row-actions">
                        {editing ? (
                          <>
                            <Button className="btn-sm btn-primary" icon={<Save size={13} />} onClick={saveEdit}>保存</Button>
                            <Button className="btn-sm btn-ghost" icon={<X size={13} />} onClick={() => setEditingId(null)}>取消</Button>
                          </>
                        ) : (
                          <>
                            <Button className="btn-sm btn-ghost" icon={<Pencil size={13} />} disabled={busyId != null}
                              onClick={() => startEdit(tag)}>编辑</Button>
                            {tag.status === 'pending' || tag.status === 'rejected' ? (
                              <Button className="btn-sm btn-ghost" icon={<CheckCircle2 size={13} />} disabled={busyId != null}
                                onClick={() => review(tag, true)}>通过</Button>
                            ) : null}
                            {tag.status === 'pending' || tag.status === 'approved' ? (
                              <Button className="btn-sm btn-ghost" icon={<XCircle size={13} />} disabled={busyId != null}
                                onClick={() => review(tag, false)}>驳回</Button>
                            ) : null}
                            <Button className="btn-sm btn-ghost" icon={<Trash2 size={13} />} disabled={busyId != null}
                              onClick={() => setRemoveTarget(tag)}>删除</Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          title={keyword ? '没有符合条件的标签' : '暂无标签'}
          detail={keyword ? '请调整筛选条件或清空搜索。' : '在上方新建标签分类。'}
          icon={keyword ? <SearchX /> : <Tags />}
        />
      )}

      {/* 底部：分页 */}
      <div className="flex items-center justify-end mt-16">
        {total > pageSize ? (
          <Pagination page={page} totalPages={Math.max(1, Math.ceil(total / pageSize))} total={total} pageSize={pageSize} onChange={setPage} />
        ) : (
          <span className="muted t-sm">共 {total} 个标签</span>
        )}
      </div>

      <ConfirmDialog
        open={removeTarget != null}
        title="删除标签"
        detail={`确定删除标签「${removeTarget?.name ?? ''}」？已使用该标签的题目不受影响（仅标签库移除）。`}
        danger
        confirmText="删除"
        onCancel={() => setRemoveTarget(null)}
        onConfirm={remove}
      />
    </Modal>
  );
}
