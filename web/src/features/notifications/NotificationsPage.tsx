import { Bell, CheckCheck, FileText, Megaphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, type AppNotification } from '../../shared/api';
import { AnnouncementDetailModal, type AnnouncementListItem } from '../../shared/components/AnnouncementList';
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
  const [items, setItems] = useState<AppNotification[]>([]);
  const [total, setTotal] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [annDetail, setAnnDetail] = useState<AnnouncementListItem | null>(null);

  const load = () => {
    setLoading(true);
    api.listNotifications({ filter, pageNo: page, pageSize })
      .then((res) => {
        setItems(res.items);
        setTotal(res.total);
        setUnreadCount(res.unreadCount);
      })
      .catch(() => toast('error', '通知加载失败'))
      .finally(() => setLoading(false));
  };
  useEffect(() => { if (user) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [user?.id, filter, page]);

  const markRead = (it: AppNotification) => {
    if (!it.readAt) {
      setUnreadCount((c) => Math.max(0, c - 1));
      setItems((list) => list.map((x) => (x.id === it.id ? { ...x, readAt: new Date().toISOString() } : x)));
      api.markNotificationRead(it.id).catch(() => {});
    }
    // 公告类通知：点击拉取公告详情（原标题/作者/来源名/全文），复用工作台公告详情弹窗
    if (it.type === 'announce') {
      const fallback: AnnouncementListItem = {
        id: String(it.id),
        avatar: <Megaphone size={16} style={{ color: 'var(--brand)' }} />,
        tone: 'g5',
        name: '公告',
        group: '公告',
        time: it.createdAt ? new Date(it.createdAt).toLocaleString('zh-CN', { hour12: false }) : '',
        title: it.title,
        preview: (it.content || '').replace(/[#>*_`\n]/g, ' ').trim().slice(0, 80) || it.title,
        body: it.content || it.title,
      };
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
        .catch(() => setAnnDetail(fallback));
      return;
    }
    if (it.link) navigate(it.link);
  };
  const markAllRead = () => {
    api.markAllNotificationsRead()
      .then(() => {
        setUnreadCount(0);
        setItems((list) => list.map((x) => ({ ...x, readAt: new Date().toISOString() })));
        toast('success', '已全部标记为已读');
      })
      .catch(() => toast('error', '操作失败'));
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
        <Button className="btn-soft btn-sm" icon={<CheckCheck />} disabled={unreadCount === 0} onClick={markAllRead}>全部已读</Button>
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
        {loading && !items.length ? (
          <div className="py-24 center muted t-sm">加载中…</div>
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
            <a className="btn btn-ghost btn-sm" href={`/course/${a.targetId}`} onClick={() => setAnnDetail(null)}>进入课程</a>
          ) : a.scope === 'contest' && a.targetId ? (
            <a className="btn btn-ghost btn-sm" href={`/contests/${a.targetId}`} onClick={() => setAnnDetail(null)}>进入比赛</a>
          ) : null
        )}
      />
    </div>
  );
}
