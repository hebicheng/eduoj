import { actionError } from '../../shared/api/http';
import { RequestFailure } from '../../shared/components/RequestFailure';
import { Skeleton } from '../../shared/ui/Skeleton';
import { AppLink } from '../../shared/ui/AppLink';
import { Bell, CheckCheck, FileText, Megaphone } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type AppNotification } from '../../shared/api';
import { AnnouncementDetailModal, type AnnouncementListItem } from '../../shared/components/AnnouncementList';
import { useRemoteData } from '../../shared/hooks/useRemoteData';
import { navigate } from '../../shared/lib/router';
import { Button, Card, EmptyState, Pagination, RichText } from '../../shared/ui';
import type { User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 通知时间：今天显示时分、昨天、N 天前、日期 */
function notifTime(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const day0 = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((day0(now) - day0(d)) / 86400000);
  if (diffDays <= 0) return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  if (diffDays === 1) return '昨天';
  if (diffDays < 7) return `${diffDays} 天前`;
  return d.toLocaleDateString('zh-CN');
}

/** 按天分组：今天 / 昨天 / 更早 */
function groupByDay(items: AppNotification[]) {
  const today: AppNotification[] = [];
  const yesterday: AppNotification[] = [];
  const earlier: AppNotification[] = [];
  for (const it of items) {
    if (!it.createdAt) { earlier.push(it); continue; }
    const d = new Date(it.createdAt);
    const now = new Date();
    const day0 = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day0(now) - day0(d)) / 86400000);
    if (diff <= 0) today.push(it);
    else if (diff === 1) yesterday.push(it);
    else earlier.push(it);
  }
  return { today, yesterday, earlier };
}

/** 通知中心独立页（/notifications）：全部/未读 tab + 时间分组 + 点击跳转 */
export function NotificationsPage({ user, toast }: { user: User; toast: ToastFn }) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [annDetail, setAnnDetail] = useState<AnnouncementListItem | null>(null);

  const pending = useRef(new Set<number>());
  const [markingAll, setMarkingAll] = useState(false);
  const fetchPage = useCallback(() => api.listNotifications({ filter, pageNo: page, pageSize }),
    [filter, page, pageSize, user.id]);
  const { data, loading, failed, error, refresh } = useRemoteData(fetchPage, null, Boolean(user));
  const { items = [], total = 0, unreadCount = 0 } = data ?? {};
  useEffect(() => {
    const reload = () => { void refresh(); };
    window.addEventListener('oj:notifications-read', reload);
    return () => window.removeEventListener('oj:notifications-read', reload);
  }, [refresh]);
  useEffect(() => {
    if (!loading && !failed && data && page > 1 && page > Math.ceil(total / pageSize)) {
      setPage(Math.max(1, Math.ceil(total / pageSize)));
    }
  }, [data, page, total, pageSize, loading, failed]);

  const markRead = (it: AppNotification) => {
    if (!it.readAt && !pending.current.has(it.id) && !markingAll) {
      pending.current.add(it.id);
      api.markNotificationRead(it.id)
        .then(() => window.dispatchEvent(new Event('oj:notifications-read')))
        .catch(error => toast('error', actionError(error, '标记已读失败，请重试')))
        .finally(() => pending.current.delete(it.id));
    }
    // 公告类通知：点击拉取公告详情（原标题/作者/来源名/全文），复用工作台公告详情弹窗
    if (it.type === 'announce') {
      const annId = it.bizId ?? String(it.id);
      api.getAnnouncement(annId)
        .then((d) => {
          const group = d.scope === 'system' ? '系统公告'
            : d.scope === 'course' ? `课程公告${d.targetName ? ` · ${d.targetName}` : ''}`
              : d.scope === 'contest' ? `比赛公告${d.targetName ? ` · ${d.targetName}` : ''}`
                : '公告';
          setAnnDetail({
            id: String(d.id),
            avatar: <Megaphone size={16} style={{ color: 'var(--brand)' }} />,
            tone: 'g5',
            name: d.authorName || '系统',
            group,
            time: d.createdAt ? new Date(d.createdAt).toLocaleString('zh-CN', { hour12: false }) : '',
            title: d.title,
            preview: (d.contentMd || '').replace(/[#>*_`\n]/g, ' ').trim().slice(0, 80) || d.title,
            body: d.contentMd || d.title,
            scope: d.scope,
            targetId: d.targetId != null ? String(d.targetId) : null,
          });
        })
        .catch(error => toast('error', actionError(error, '公告暂时无法打开，请检查课程或比赛状态后重试')));
      return;
    }
    if (it.link) navigate(it.link);
  };
  const markAllRead = () => {
    if (markingAll) return;
    setMarkingAll(true);
    api.markAllNotificationsRead()
      .then(() => {
        window.dispatchEvent(new Event('oj:notifications-read'));
        toast('success', '已全部标记为已读');
      })
      .catch(error => toast('error', actionError(error, '标记已读失败，请重试')))
      .finally(() => setMarkingAll(false));
  };
  const toggleExpand = (id: number) => setExpanded((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const { today, yesterday, earlier } = groupByDay(items);
  const sections: Array<[string, AppNotification[]]> = [
    ['今天', today],
    ['昨天', yesterday],
    ['更早', earlier],
  ];

  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <h2>通知中心</h2>
          <p>{unreadCount > 0 ? `${unreadCount} 条未读` : '全部已读'} · 共 {total} 条通知 · 已读通知保留 90 天，到期自动清理</p>
        </div>
        <div className="sp" />
        <Button className="btn-soft btn-sm" icon={<CheckCheck />} disabled={markingAll || loading || failed || unreadCount === 0} onClick={markAllRead}>全部已读</Button>
      </div>

      <div className="tabs problem-manage-tabs tab-hscroll" style={{ marginBottom: 12 }}>
        {(['all', 'unread'] as const).map((key) => (
          <button key={key} className={filter === key ? 'active' : ''} onClick={() => { setFilter(key); setPage(1); }}>
            {key === 'all' ? '全部' : '未读'}
            <span className={`cnt ${key === 'unread' && unreadCount > 0 ? 'cnt-danger' : ''}`}>{key === 'all' ? total : unreadCount}</span>
          </button>
        ))}
      </div>

      <Card className="card-pad">
        {failed ? (
          <RequestFailure resource="通知" error={error} retry={refresh} />
        ) : loading && !items.length ? (
          <Skeleton layout="list" />
        ) : !items.length ? (
          <EmptyState title="暂无通知" detail={filter === 'unread' ? '没有未读通知。' : '通知会显示在这里：审核结果、作业考试发布、成绩发布、互动消息等。'} icon={<Bell />} />
        ) : (
          <div className="notif-page">
            {sections.map(([label, list]) => list.length ? (
            <div key={label}>
              <div className="sec-h">{label}</div>
              {list.map((it) => {
                const isAnnounce = it.type === 'announce';
                const isLong = (it.content?.length ?? 0) > 120 || it.content?.includes('\n');
                const open = expanded.has(it.id);
                return (
                  <div
                    key={it.id}
                    className={`notif-item ${it.readAt ? '' : 'unread'}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => markRead(it)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); markRead(it); } }}
                  >
                    <div className="c">
                      <div className="head">
                        <b>{it.title}</b>
                        <div className="sp" />
                        {!it.readAt ? <span className="unread-dot" /> : null}
                        <small className="muted t-xs">{notifTime(it.createdAt)}</small>
                      </div>
                      {!isAnnounce && it.content ? <RichText text={it.content} compact collapsed={isLong && !open} /> : null}
                      {!isAnnounce && isLong ? (
                        <span className="expand-btn" role="button" tabIndex={0}
                          onClick={(e) => { e.stopPropagation(); toggleExpand(it.id); }}>
                          {open ? '收起' : '展开全文'}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null)}
          </div>
        )}
      </Card>

      {total > 0 ? (
        <div className="mt-16">
          <Pagination page={page} totalPages={Math.max(1, Math.ceil(total / pageSize))} total={total} pageSize={pageSize} onChange={setPage} />
        </div>
      ) : null}
      <AnnouncementDetailModal
        announcement={annDetail}
        onClose={() => setAnnDetail(null)}
        headerAction={(a) => (
          a.scope === 'course' && a.targetId ? (
            <AppLink className="btn btn-ghost btn-sm" href={`/courses/${a.targetId}`} onClick={() => setAnnDetail(null)}>进入课程</AppLink>
          ) : a.scope === 'contest' && a.targetId ? (
            <AppLink className="btn btn-ghost btn-sm" href={`/contests/${a.targetId}`} onClick={() => setAnnDetail(null)}>进入比赛</AppLink>
          ) : null
        )}
      />
    </div>
  );
}
