import { useListRequest } from '../hooks/useListRequest';
import { ListPlaceholder } from './ListPlaceholder';
import { Eye, EyeOff, Info, Megaphone, Pencil, Pin, PinOff, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, ConfirmDialog, EmptyState, MarkdownToolbarEditor, Modal, Pagination, Switch } from '../ui';
import { AnnouncementDetailModal, type AnnouncementListItem } from './AnnouncementList';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 公告管理面板通用行（课程/比赛/系统公告的公共字段子集） */
export interface AnnouncementRow {
  id: string;
  title: string;
  contentMd?: string | null;
  pinned?: boolean;
  hidden?: boolean;
  authorName?: string | null;
  createdAt?: string | null;
}

/** 公告 CRUD 适配器：由调用方按 scope 接入各自 API（课程/比赛/系统） */
export interface AnnouncementManageAdapter {
  list: () => Promise<AnnouncementRow[]>;
  create: (payload: { title: string; contentMd: string; pinned: boolean; hidden: boolean }) => Promise<AnnouncementRow>;
  update: (id: string, patch: { title?: string; contentMd?: string; pinned?: boolean; hidden?: boolean }) => Promise<AnnouncementRow>;
  remove: (id: string) => Promise<boolean | void>;
}

interface AnnDraft {
  title: string;
  contentMd: string;
  pinned: boolean;
  hidden: boolean;
}

const EMPTY_DRAFT: AnnDraft = { title: '', contentMd: '', pinned: false, hidden: false };

function toDetailItem(a: AnnouncementRow): AnnouncementListItem {
  return {
    id: a.id,
    avatar: a.authorName ? a.authorName.charAt(0) : '官',
    tone: 'g3',
    name: a.authorName || '管理员',
    group: '公告',
    time: a.createdAt ? new Date(a.createdAt).toLocaleString('zh-CN', { hour12: false }) : '',
    title: a.title,
    preview: a.title,
    body: a.contentMd || a.title,
  };
}

function fmtTime(iso?: string | null) {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('zh-CN', { hour12: false });
}

/**
 * 通用公告管理面板（docs/20）：系统/课程/比赛三端统一 UI（表格列表式）。
 * 列表 + 发布/编辑（标题/Markdown/置顶/隐藏）+ 行操作（置顶/隐藏/编辑/删除）+ 详情查看。
 * 管理端可见隐藏公告（普通用户端由各自列表接口自动过滤）。
 */
export function AnnouncementManagePanel({ adapter, canManage, toast, title = '公告', emptyDetail }: {
  adapter: AnnouncementManageAdapter;
  canManage: boolean;
  toast: ToastFn;
  title?: string;
  emptyDetail?: string;
}) {
  const [items, setItems] = useState<AnnouncementRow[]>([]);
  const [page, setPage] = useState(1);
  const request = useListRequest();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<AnnouncementRow | null>(null);
  const [draft, setDraft] = useState<AnnDraft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<AnnouncementRow | null>(null);
  const [viewing, setViewing] = useState<AnnouncementListItem | null>(null);
  // 编辑态 dirty：编辑已有公告时字段有变化才算有修改；新建态无 dirty（标题必填即可）
  const editingDirty = Boolean(editing && (
    draft.title !== editing.title
    || draft.contentMd !== (editing.contentMd ?? '')
    || draft.pinned !== Boolean(editing.pinned)
    || draft.hidden !== Boolean(editing.hidden)
  ));
  const [leaveOpen, setLeaveOpen] = useState(false);

  // 客户端分页（面板一次性拉全量，按页切片；系统/课程/比赛公告共用，统一复用公共 <Pagination>）
  const PAGE_SIZE = 10;
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = items.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const load = () => {
    request.run(() => adapter.list(), setItems);
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const openCreate = () => {
    setEditing(null);
    setDraft(EMPTY_DRAFT);
    setEditorOpen(true);
  };
  const openEdit = (a: AnnouncementRow) => {
    setEditing(a);
    setDraft({ title: a.title, contentMd: a.contentMd ?? '', pinned: Boolean(a.pinned), hidden: Boolean(a.hidden) });
    setEditorOpen(true);
  };

  const save = async () => {
    if (!draft.title.trim() || saving) return;
    setSaving(true);
    try {
      const payload = { title: draft.title.trim(), contentMd: draft.contentMd, pinned: draft.pinned, hidden: draft.hidden };
      if (editing) {
        await adapter.update(editing.id, payload);
        toast('success', '公告已更新');
      } else {
        await adapter.create(payload);
        toast('success', '公告已发布');
      }
      setEditorOpen(false);
      load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const patchAnnouncement = async (a: AnnouncementRow, patch: { title?: string; contentMd?: string; pinned?: boolean; hidden?: boolean }, successMsg: string) => {
    try {
      await adapter.update(a.id, patch);
      toast('success', successMsg);
      load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    try {
      await adapter.remove(confirmDelete.id);
      toast('success', '公告已删除');
      load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setConfirmDelete(null);
    }
  };

  return (
    <div className="flex col">
      <Card>
        <div className="card-hd">
          <Megaphone />
          <h3>{title}</h3>
          <div className="sp" />
          <span className="muted t-sm">{items.length} 条</span>
          {canManage ? (
            <Button className="btn-sm btn-primary" icon={<Plus />} onClick={openCreate}>发布公告</Button>
          ) : null}
        </div>
        {request.failed || (request.loading && !items.length) ? <ListPlaceholder request={request} layout="table" /> : items.length ? (
          <>
            <div className="edit-notes-bar"><Info /> 置顶、隐藏与删除即时生效。</div>
            <div className="scroll-x">
              <table className="table problem-table">
              <thead><tr><th>标题</th><th style={{ width: 110 }}>作者</th><th style={{ width: 160 }}>时间</th><th style={{ width: 70 }}>置顶</th><th style={{ width: 70 }}>状态</th><th style={{ width: 130 }} /></tr></thead>
            <tbody>
              {pageItems.map((a) => (
                <tr key={a.id}>
                  <td>
                    <button className="title link-btn" onClick={() => setViewing(toDetailItem(a))}>{a.title}</button>
                  </td>
                  <td className="muted">{a.authorName || '管理员'}</td>
                  <td className="muted t-sm">{fmtTime(a.createdAt)}</td>
                  <td>{a.pinned ? <Badge tone="brand">置顶</Badge> : <span className="muted t-sm">—</span>}</td>
                  <td>{a.hidden ? <Badge tone="gray">隐藏</Badge> : <Badge tone="ac">显示</Badge>}</td>
                  <td>
                    {canManage ? (
                      <div className="row-actions">
                        <Button className="btn-icon btn-sm btn-ghost" icon={a.pinned ? <PinOff /> : <Pin />} title={a.pinned ? '取消置顶' : '置顶'}
                          onClick={() => patchAnnouncement(a, { pinned: !a.pinned }, a.pinned ? '已取消置顶' : '已置顶')} />
                        <Button className="btn-icon btn-sm btn-ghost" icon={a.hidden ? <Eye /> : <EyeOff />} title={a.hidden ? '设为可见' : '隐藏（普通用户不可见）'}
                          onClick={() => patchAnnouncement(a, { hidden: !a.hidden }, a.hidden ? '公告已恢复可见' : '公告已隐藏')} />
                        <Button className="btn-icon btn-sm btn-ghost" icon={<Pencil />} title="编辑" onClick={() => openEdit(a)} />
                        <Button className="btn-icon btn-sm btn-ghost danger" icon={<Trash2 />} title="删除" onClick={() => setConfirmDelete(a)} />
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
              </table>
            </div>
          </>
        ) : (
          <EmptyState
            title="还没有公告"
            detail={emptyDetail ?? (canManage ? '发布公告后，订阅用户会自动收到站内通知。' : '等待管理员发布。')}
            icon={<Megaphone />}
          />
        )}
      </Card>

      {items.length > 0 ? (
        <Pagination page={safePage} totalPages={totalPages} total={total} pageSize={PAGE_SIZE} onChange={setPage} />
      ) : null}

      <Modal
        title={editing ? '编辑公告' : '发布公告'}
        open={editorOpen}
        onClose={() => {
          if (editingDirty) { setLeaveOpen(true); return; }
          setEditorOpen(false);
        }}
        wide
        footer={
          <div className="row-actions">
            <Button className="btn-ghost" onClick={() => {
              if (editingDirty) { setLeaveOpen(true); return; }
              setEditorOpen(false);
            }}>取消</Button>
            <Button className="btn-primary" disabled={!draft.title.trim() || (Boolean(editing) && !editingDirty) || saving} onClick={save}>
              {saving ? '保存中…' : editing ? '保存修改' : '发布'}
            </Button>
          </div>
        }
      >
        <div className="edit-form">
          <div className="form-field">
            <label>公告标题</label>
            <input className="input" value={draft.title} placeholder="例如：比赛时间调整说明" onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          </div>
          <div className="form-field">
            <label>公告内容（Markdown）</label>
            <MarkdownToolbarEditor value={draft.contentMd} onChange={(contentMd) => setDraft({ ...draft, contentMd })} height={200} minHeight={120} toast={toast} />
          </div>
          <div className="work-item">
            <div>
              <b>置顶公告</b>
              <p className="muted">置顶公告始终排在公告列表最前。</p>
            </div>
            <div className="sp" />
            <Switch checked={draft.pinned} onChange={(pinned) => setDraft({ ...draft, pinned })} label={draft.pinned ? '已置顶' : '置顶'} />
          </div>
          <div className="work-item">
            <div>
              <b>仅管理端可见</b>
              <p className="muted">开启后普通用户端不展示此公告，适合内部通知。</p>
            </div>
            <div className="sp" />
            <Switch checked={draft.hidden} onChange={(hidden) => setDraft({ ...draft, hidden })} label={draft.hidden ? '已隐藏' : '用户可见'} />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDelete != null}
        title="删除公告"
        detail={`删除「${confirmDelete?.title ?? ''}」后不可恢复，普通用户端将不再展示。`}
        danger
        confirmText="确认删除"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={remove}
      />

      <ConfirmDialog
        open={leaveOpen}
        title="有未保存的修改"
        detail="关闭后，本次编辑的公告修改将丢失。"
        confirmText="放弃修改并关闭"
        danger
        onCancel={() => setLeaveOpen(false)}
        onConfirm={() => { setLeaveOpen(false); setEditorOpen(false); }}
      />

      <AnnouncementDetailModal announcement={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}
