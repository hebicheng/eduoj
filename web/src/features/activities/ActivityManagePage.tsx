import { appHref } from '../../shared/lib/basePath';
import { AppLink } from '../../shared/ui/AppLink';
import { CalendarCheck, Globe, Lock, Plus, SearchX, Users, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, api } from '../../shared/api';
import { Button, Card, ConfirmDialog, EmptyState, Pagination, SearchBox, useSearchKeywordState } from '../../shared/ui';
import type { ActivityListItem, ActivityStatus, User } from '../../shared/types';
import { activityModeMeta, activityStatusMeta, activityVisibilityMeta, formatActivityPeriod } from './activityCells';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const TABS: Array<{ key: string; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'draft', label: '草稿' },
  { key: 'published', label: '已发布' },
  { key: 'closed', label: '已关闭' },
];

export function ActivityManagePage({ user, toast }: { user: User | null; toast: ToastFn }) {
  const [items, setItems] = useState<ActivityListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize] = useState(10);
  const { inputValue: keywordInput, commitKeyword, setInputValue: setKeywordInput } = useSearchKeywordState();
  const [keyword, setKeyword] = useState('');
  const [loading, setLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ActivityListItem | null>(null);

  useEffect(() => {
    setLoading(true);
    api.listActivityAdmin({ status, keyword: keyword || undefined, pageNo: page, pageSize })
      .then((res) => {
        setItems(res.items ?? []);
        setTotal(res.total ?? 0);
        setCounts(res.counts ?? {});
      })
      .catch((e) => toast('error', e instanceof ApiError ? e.message : '加载失败'))
      .finally(() => setLoading(false));
  }, [status, keyword, page]);

  useEffect(() => { setPage(1); }, [status, keyword]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  async function publish(id: string) {
    try {
      await api.publishActivity(id);
      toast('success', '已发布');
      reload();
    } catch (e) { toast('error', e instanceof ApiError ? e.message : '操作失败'); }
  }
  async function close(id: string) {
    try {
      await api.closeActivity(id);
      toast('success', '已关闭');
      reload();
    } catch (e) { toast('error', e instanceof ApiError ? e.message : '操作失败'); }
  }
  async function doDelete() {
    if (!deleteTarget) return;
    try {
      await api.deleteActivity(deleteTarget.id);
      toast('success', '已删除');
      setDeleteTarget(null);
      reload();
    } catch (e) { toast('error', e instanceof ApiError ? e.message : '删除失败'); }
  }
  function reload() {
    setLoading(true);
    api.listActivityAdmin({ status, keyword: keyword || undefined, pageNo: page, pageSize })
      .then((res) => { setItems(res.items ?? []); setTotal(res.total ?? 0); setCounts(res.counts ?? {}); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>活动管理</h2>
          <p>共 {total} 个活动 · 草稿 {counts.draft ?? 0} · 已发布 {counts.published ?? 0} · 已关闭 {counts.closed ?? 0}</p>
        </div>
        <div className="sp" />
        <AppLink className="btn btn-primary" href="/super/activities/new"><Plus />新建活动</AppLink>
      </div>

      <div className="sec-h mb-16">
        <div className="segmented tab-hscroll">
          {TABS.map((t) => (
            <button key={t.key} className={status === t.key ? 'active' : ''} onClick={() => setStatus(t.key)}>
              {t.label}{counts[t.key] != null ? ` ${counts[t.key]}` : ''}
            </button>
          ))}
        </div>
        <div className="sp" />
        <SearchBox value={keywordInput} onChange={setKeywordInput} onSearch={(kw) => { commitKeyword(kw); setKeyword(kw); setPage(1); }} live placeholder="搜索活动…" />
      </div>

      <Card className="list-card">
        <div className="table-scroll-x">
          <table className="table">
          <thead>
            <tr>
              <th>活动</th>
              <th className="col-center">状态</th>
              <th>报名窗</th>
              <th>报名 / 名额</th>
              <th className="col-center">可见性</th>
              <th>创建者</th>
              <th className="row-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7}><div className="py-24 center muted t-sm">加载中…</div></td></tr>
            ) : items.length === 0 ? (
              <tr><td colSpan={7}><div className="py-24"><EmptyNoActivity onNew={() => { location.href = appHref('/super/activities/new'); }} querying={!!keyword} /></div></td></tr>
            ) : items.map((a) => (
              <ActivityRow
                key={a.id}
                activity={a}
                onPublish={() => publish(a.id)}
                onClose={() => close(a.id)}
                onDelete={() => setDeleteTarget(a)}
              />
            ))}
          </tbody>
          </table>
        </div>
      </Card>

      <Pagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onChange={setPage} className="mt-24" />

      <ConfirmDialog
        open={!!deleteTarget}
        title="删除活动"
        detail={`确定删除活动「${deleteTarget?.title ?? ''}」？该操作会一并删除其全部报名记录，且不可恢复。`}
        confirmText="删除"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={doDelete}
      />
    </div>
  );
}

function ActivityRow({ activity, onPublish, onClose, onDelete }: {
  activity: ActivityListItem;
  onPublish: () => void;
  onClose: () => void;
  onDelete: () => void;
}) {
  const statusMeta = activityStatusMeta(activity.status as ActivityStatus);
  const visMeta = activityVisibilityMeta(activity.visibility ?? '');
  return (
    <tr>
      <td>
        <div className="flex items-center gap-10">
          {activity.coverKey ? (
            <img src={activity.coverKey} alt="" className="act-row-cover" />
          ) : (
            <span className="act-row-cover placeholder"><ActivityLetter title={activity.title} /></span>
          )}
          <div className="min-w-0">
            <AppLink className="title" href={`/super/activities/${activity.id}/edit`}>{activity.title}</AppLink>
            <div className="muted t-xs">{activity.category || '未分类'}{activity.registrationMode ? ` · ${activityModeMeta(activity.registrationMode).label}` : ''}</div>
          </div>
        </div>
      </td>
      <td className="col-center"><span className={`badge ${statusMeta.tone}`}>{statusMeta.label}</span></td>
      <td className="mono t-sm">{formatActivityPeriod(activity.startAt, activity.endAt)}</td>
      <td className="mono t-sm">{activity.registrationCount ?? 0}{activity.capacity != null ? ` / ${activity.capacity}` : ' / ∞'}</td>
      <td className="col-center"><span className={`badge ${visMeta.tone}`}>{activity.visibility === 'public' ? <Globe /> : <Lock />}{visMeta.label || activity.visibility || '—'}</span></td>
      <td className="t-sm">{activity.createdByName || (activity.createdBy ? `用户${activity.createdBy}` : '—')}</td>
      <td className="row-actions">
        <AppLink className="btn btn-sm btn-ghost" href={`/super/activities/${activity.id}/edit`}>编辑</AppLink>
        <AppLink className="btn btn-sm btn-ghost" href={`/super/activities/${activity.id}/registrations`}><Users />报名</AppLink>
        {activity.status !== 'published' ? (
          <Button className="btn-sm btn-soft" icon={<CalendarCheck size={13} />} onClick={onPublish}>发布</Button>
        ) : (
          <Button className="btn-sm btn-ghost" onClick={onClose}>关闭</Button>
        )}
        <Button className="btn-sm btn-ghost danger" icon={<Trash2 size={13} />} onClick={onDelete}>删除</Button>
      </td>
    </tr>
  );
}

function ActivityLetter({ title }: { title: string }) {
  return <span>{title.trim().charAt(0) || '活'}</span>;
}

function EmptyNoActivity({ onNew, querying }: { onNew: () => void; querying: boolean }) {
  return (
    <EmptyState
      title={querying ? '没有符合条件的活动' : '暂无活动'}
      detail={querying ? '调整筛选条件或清空搜索。' : '新建一个活动，配置报名信息与表单，发布后学生即可报名。'}
      icon={querying ? <SearchX /> : <CalendarCheck />}
      action={<Button className="btn-primary btn-sm" icon={<Plus size={13} />} onClick={onNew}>新建活动</Button>}
    />
  );
}
