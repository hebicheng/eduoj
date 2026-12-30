import { Skeleton } from '../../shared/ui/Skeleton';
import { useListRequest } from '../../shared/hooks/useListRequest';
import { ListPlaceholder } from '../../shared/components/ListPlaceholder';
import { AppLink } from '../../shared/ui/AppLink';
import { Archive, BarChart3, Calendar, Copy, Download, Eye, FileText, Flag, History, MoreHorizontal, Pin, Plus, SearchX, Timer, Trash2, Trophy, UserRound, Users } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../shared/api';
import { getToken } from '../../shared/auth/token';
import { navigate } from '../../shared/lib/router';
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, Modal, Pagination, SearchBox, useSearchKeywordState } from '../../shared/ui';
import type { ContestAuditLog, ContestListItem, User } from '../../shared/types';
import {
  contestFormatMeta,
  contestIsFrozen,
  contestStatusMeta,
  contestVisibilityMeta,
} from './components/contestManageCells';
import { contestDuration, formatContestPeriod } from './utils/contest';
import type { ContestManageConfig } from './manageContestsConfig';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;
type ContestTab = 'all' | 'running' | 'waiting' | 'ended' | 'archived';

export function ManageContests({ config, user, toast }: { config: ContestManageConfig; user: User; toast: ToastFn }) {
  // 服务端分页 + 状态 tab + 搜索（docs/19）
  const [contests, setContests] = useState<ContestListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [counts, setCounts] = useState<Record<string, number>>({ all: 0, running: 0, waiting: 0, ended: 0, archived: 0 });
  const [tab, setTab] = useState<ContestTab>('all');
  const { inputValue: keywordInput, keyword, setInputValue: setKeywordInput, commitKeyword } = useSearchKeywordState();
  const request = useListRequest();
  const refresh = () => {
    // 「我的比赛」（routeOwner=mine）只查自己创建的（creatorId==userId），超管同样受限；
    // 「全站比赛」（super 入口）用 scope=manage，超管可治理全站。
    const ownerParam = config.routeOwner === 'mine'
      ? ({ owner: 'mine' } as const)
      : ({ scope: 'manage' } as const);
    request.run(() => api.listContests({ ...ownerParam, status: tab === 'all' ? 'all' : tab, keyword: keyword || undefined, pageNo: page, pageSize }), (result) => {
        setContests(result.items);
        setTotal(result.total);
        const c = result.counts ?? {};
        setCounts({ all: c.all ?? result.total, running: c.running ?? 0, waiting: c.waiting ?? 0, ended: c.ended ?? 0, archived: c.archived ?? 0 });
      });
  };
  useEffect(() => { refresh(); }, [user.id, config.routeOwner, tab, keyword, page]);

  const filtered = contests;

  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <h2>{config.title}</h2>
          <p>{config.subtitle}</p>
        </div>
        <Button className="btn-ghost btn-sm contest-export-btn" icon={<Download />} onClick={() => toast('info', '请在具体比赛的“更多操作”中导出成绩 CSV')}>
          导出数据
        </Button>
        {config.canCreate ? (
          <Button className="btn-primary btn-sm" icon={<Plus />} onClick={() => navigate('/admin/contests/new')}>新建比赛</Button>
        ) : null}
      </div>

      <div className="metric-grid">
        {config.metrics(counts).map((metric) => (
          <div key={metric.label} className="metric">
            <div className="label">{metric.icon}{metric.label}</div>
            <div className="value">{metric.value}</div>
          </div>
        ))}
      </div>

      <div className="toolbar contest-manage-toolbar">
        <div className="tabs contest-manage-tabs">
          <button className={tab === 'all' ? 'active' : ''} onClick={() => { setTab('all'); setPage(1); }}>All<span className="cnt">{counts.all}</span></button>
          <button className={tab === 'running' ? 'active' : ''} onClick={() => { setTab('running'); setPage(1); }}>进行中<span className="cnt">{counts.running}</span></button>
          <button className={tab === 'waiting' ? 'active' : ''} onClick={() => { setTab('waiting'); setPage(1); }}>未开始<span className="cnt">{counts.waiting}</span></button>
          <button className={tab === 'ended' ? 'active' : ''} onClick={() => { setTab('ended'); setPage(1); }}>已结束<span className="cnt">{counts.ended}</span></button>
          <button className={tab === 'archived' ? 'active' : ''} onClick={() => { setTab('archived'); setPage(1); }}>已归档<span className="cnt">{counts.archived}</span></button>
        </div>
        <div className="toolbar-right">
          <SearchBox
            value={keywordInput}
            onChange={setKeywordInput}
            onSearch={(kw) => { commitKeyword(kw); setPage(1); }}
            live
            placeholder="搜索比赛…"
          />
        </div>
      </div>

      <Card className="card-list-card">
        <CardHeader title="比赛列表" icon={<Trophy style={{ color: 'var(--brand)' }} />} />
        {request.failed || (request.loading && !filtered.length) ? (
          <ListPlaceholder request={request} layout="list" />
        ) : filtered.length > 0 ? (
          <div className="card-row-list">
            {filtered.map((contest) => (
              <ContestCard key={contest.id} contest={contest} config={config} toast={toast} refresh={refresh} />
            ))}
          </div>
        ) : (
          <EmptyState
            title={keyword ? '没有符合条件的比赛' : emptyTitle(tab)}
            detail={keyword ? '调整筛选条件或清空搜索。' : emptyDetail(tab, config.scope)}
            icon={keyword ? <SearchX /> : <Trophy />}
          />
        )}
      </Card>
      <Pagination page={page} totalPages={Math.max(1, Math.ceil(total / pageSize))} total={total} pageSize={pageSize} onChange={setPage} />
    </div>
  );
}

/** 比赛条目行（Linear 风格单列列表）：标题+徽章+meta+描述（左），状态+操作（右），整行 hover 高亮 */
function ContestCard({ contest, config, toast, refresh }: {
  contest: ContestListItem;
  config: ContestManageConfig;
  toast: ToastFn;
  refresh: () => void;
}) {
  const status = contestStatusMeta(contest.status);
  const format = contestFormatMeta(contest.format);
  const visibility = contestVisibilityMeta(contest.visibility);
  return (
    <div className="card-row">
      <div className="card-row-main">
        <div className="card-row-title">
          <AppLink className="title" href={`/contests/${contest.id}`}>{contest.title}</AppLink>
          {contest.examMode ? <Badge tone="exam">考试</Badge> : null}
          {contest.pinned ? <Badge tone="tle">置顶</Badge> : null}
        </div>
        <div className="card-row-meta">
          <Badge tone={format.tone}>{format.label}</Badge>
          <Badge tone={visibility.tone}>{visibility.label}</Badge>
          <span className="card-meta-item"><FileText size={13} />{contest.problemCount ?? 0} 题</span>
          <span className="card-meta-item"><Users size={13} />{contest.participants} 人</span>
          <span className="card-meta-item"><Calendar size={13} />{formatContestPeriod(contest.startAt, contest.endAt)}</span>
          <span className="card-meta-item"><Timer size={13} />{contestDuration(contest.startAt, contest.endAt)}</span>
          {contest.creatorName ? <span className="card-meta-item"><UserRound size={13} />{contest.creatorName}</span> : null}
        </div>
      </div>
      <div className="card-row-side">
        {contestIsFrozen(contest) ? <Badge tone="tle">封榜</Badge> : null}
        <Badge tone={status.tone}>{status.label}</Badge>
        <ContestActions contest={contest} toast={toast} refresh={refresh} superMode={config.scope === 'super'} />
      </div>
    </div>
  );
}

function ContestActions({ contest, toast, refresh, superMode }: { contest: ContestListItem; toast: ToastFn; refresh: () => void; superMode: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false);
  // position:fixed —— 脱离表格 stacking context 与 overflow 裁剪，避免被其他条目遮挡
  const [menuStyle, setMenuStyle] = useState<{ top: number; right: number } | null>(null);
  // v2: 无 publish
  const [confirmAction, setConfirmAction] = useState<'archive' | 'delete' | 'finalize' | null>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditRows, setAuditRows] = useState<ContestAuditLog[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const managePath = `${superMode ? '/super' : '/admin'}/contests/${contest.id}/edit`;

  const syncMenuPosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    setMenuStyle({
      top: rect.bottom + 6,
      // 右对齐按钮，避免菜单向右溢出视口
      right: window.innerWidth - rect.right,
    });
  };

  useEffect(() => {
    if (!menuOpen) return;
    syncMenuPosition();
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !triggerRef.current?.contains(target)) {
        setMenuOpen(false);
      }
    };
    const onWindowChange = () => syncMenuPosition();
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('resize', onWindowChange);
    window.addEventListener('scroll', onWindowChange, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('resize', onWindowChange);
      window.removeEventListener('scroll', onWindowChange, true);
    };
  }, [menuOpen]);

  // v2: 无 publish,创建即 waiting
  const runAction = async (action: 'archive' | 'delete' | 'finalize') => {
    try {
      if (action === 'archive') {
        await api.archiveContest(contest.id);
        toast('success', '比赛已归档');
      } else if (action === 'finalize') {
        const saved = await api.finalizeContest(contest.id);
        if (saved.competitive?.ratingSkipped) {
          toast('info', `已终榜确认，但 Rating 未结算：${saved.competitive.ratingSkippedReason ?? '参赛人数不足'}`);
        } else {
          toast('success', '已终榜确认，Rating 结算完成');
        }
      } else {
        await api.deleteContest(contest.id);
        toast('success', '比赛已删除');
      }
      refresh();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setConfirmAction(null);
    }
  };

  return (
    <>
      <div className="row-actions contest-actions-compact">
        {/* v2: 无 draft/publish,所有状态均显示管理 */}
        <Button className="btn-sm btn-ghost" icon={<BarChart3 />} onClick={() => navigate(managePath)}>管理</Button>
        <div className={`dc-menu-wrap ${menuOpen ? 'active' : ''}`}>
          <div ref={triggerRef}>
            <Button
              className="btn-icon btn-sm btn-ghost"
              title="更多操作"
              icon={<MoreHorizontal />}
              onClick={() => setMenuOpen((value) => !value)}
            />
          </div>
          {menuOpen && menuStyle ? createPortal(
            <div className="dc-menu contest-action-menu" ref={menuRef} style={{ position: 'fixed', top: menuStyle.top, right: menuStyle.right }}>
              <button className="dc-menu-item" onClick={() => { setMenuOpen(false); navigate(`/contests/${contest.id}`); }}>
                <Eye width={14} height={14} /><span>查看比赛</span>
              </button>
              {!superMode ? (
                <button className="dc-menu-item" onClick={async () => {
                  setMenuOpen(false);
                  try {
                    const copied = await api.copyContest(contest.id);
                    toast('success', `已复制为新比赛：${copied.title || contest.title}`);
                    refresh();
                  } catch (e) {
                    toast('error', e instanceof Error ? e.message : String(e));
                  }
                }}>
                  <Copy width={14} height={14} /><span>复制比赛</span>
                </button>
              ) : null}
              <button className="dc-menu-item" onClick={async () => {
                setMenuOpen(false);
                try {
                  await api.pinContest(contest.id, !contest.pinned);
                  toast('success', contest.pinned ? '已取消置顶' : '已置顶到列表 Hero');
                  refresh();
                } catch (e) {
                  toast('error', e instanceof Error ? e.message : String(e));
                }
              }}>
                <Pin width={14} height={14} /><span>{contest.pinned ? '取消置顶' : '置顶到列表'}</span>
              </button>
              <button className="dc-menu-item" onClick={async () => {
                setMenuOpen(false);
                setAuditOpen(true);
                setAuditLoading(true);
                try {
                  const rows = await api.listContestAudits(contest.id, { limit: 30 });
                  setAuditRows(rows || []);
                  if (!rows?.length) toast('info', '暂无运维审计记录');
                } catch (e) {
                  setAuditRows([]);
                  toast('error', e instanceof Error ? e.message : String(e));
                } finally {
                  setAuditLoading(false);
                }
              }}>
                <History width={14} height={14} /><span>运维审计</span>
              </button>
              {contest.status === 'running' || contest.status === 'ended' ? (
                <button className="dc-menu-item" onClick={async () => {
                  setMenuOpen(false);
                  try {
                    await api.recomputeContestStandings(contest.id);
                    toast('success', '榜单已重算');
                  } catch (e) {
                    toast('error', e instanceof Error ? e.message : String(e));
                  }
                }}>
                  <BarChart3 width={14} height={14} /><span>重算榜单</span>
                </button>
              ) : null}
              {contest.status === 'running' || contest.status === 'ended' || contest.status === 'archived' ? (
                <button className="dc-menu-item" onClick={() => {
                  setMenuOpen(false);
                  const token = getToken() || '';
                  const url = api.exportContestStandingsUrl(contest.id);
                  // 使用隐藏 a + fetch blob 以带 Authorization
                  void (async () => {
                    try {
                      const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
                      if (!res.ok) throw new Error(await res.text() || `导出失败 (${res.status})`);
                      const blob = await res.blob();
                      const objectUrl = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = objectUrl;
                      a.download = `contest-${contest.id}-standings.csv`;
                      document.body.appendChild(a);
                      a.click();
                      a.remove();
                      URL.revokeObjectURL(objectUrl);
                      toast('success', '成绩已导出');
                    } catch (e) {
                      toast('error', e instanceof Error ? e.message : String(e));
                    }
                  })();
                }}>
                  <Download width={14} height={14} /><span>导出成绩 CSV</span>
                </button>
              ) : null}
              {/* 终榜确认：仅已结束且计入 Rating 的比赛；解封并触发 Rating 结算，不可逆 */}
              {contest.status === 'ended' && contest.rated && !contest.ratingSettled ? (
                <button className="dc-menu-item" onClick={() => { setMenuOpen(false); setConfirmAction('finalize'); }}>
                  <Flag width={14} height={14} /><span>终榜确认</span>
                </button>
              ) : null}
              {/* v2: 仅 waiting(未开始)和 ended 可删除 */}
              {contest.status === 'waiting' || contest.status === 'ended' ? (
                <button className="dc-menu-item danger" onClick={() => { setMenuOpen(false); setConfirmAction('delete'); }}>
                  <Trash2 width={14} height={14} /><span>删除比赛</span>
                </button>
              ) : null}
              {contest.status !== 'archived' ? (
                <button className="dc-menu-item danger" onClick={() => { setMenuOpen(false); setConfirmAction('archive'); }}>
                  <Archive width={14} height={14} /><span>归档比赛</span>
                </button>
              ) : null}
            </div>,
            document.body,
          ) : null}
        </div>
      </div>

      {/* v2: 移除发布确认框 */}
      <ConfirmDialog
        open={confirmAction === 'archive'}
        title="归档比赛"
        detail="归档后比赛会从主工作列表移入历史区。当前版本后端尚未提供恢复接口，请确认这是最终操作。"
        confirmText="确认归档"
        danger
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => { void runAction('archive'); }}
      />
      <ConfirmDialog
        open={confirmAction === 'delete'}
        title="删除比赛"
        detail="删除后不可恢复，将同时清理赛题关联、报名记录、Rating 结算记录与比赛公告。仅未开始/已结束可删除。"
        confirmText="确认删除"
        danger
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => { void runAction('delete'); }}
      />
      <ConfirmDialog
        open={confirmAction === 'finalize'}
        title="终榜确认"
        detail={'将解封榜单并触发 Rating 结算，该操作不可逆。\n结算后个人 Rating 与排行榜将写入结果，请确认榜单无误。'}
        confirmText="确认终榜"
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => { void runAction('finalize'); }}
      />
      <Modal
        title={`运维审计 · ${contest.title}`}
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
        wide
        footer={<Button className="btn-ghost btn-sm" onClick={() => setAuditOpen(false)}>关闭</Button>}
      >
        {auditLoading ? (
          <Skeleton layout="table" rows={4} />
        ) : !auditRows.length ? (
          <EmptyState title="暂无运维审计记录" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 170 }}>时间</th>
                  <th style={{ width: 140 }}>操作人</th>
                  <th style={{ width: 120 }}>动作</th>
                  <th>详情</th>
                </tr>
              </thead>
              <tbody>
                {auditRows.map((row) => (
                  <tr key={row.id}>
                    <td className="mono t-xs">{row.createdAt ? new Date(row.createdAt).toLocaleString('zh-CN') : '—'}</td>
                    <td>{row.actorRealName || row.actorUsername || row.actorId || 'system'}</td>
                    <td><span className="badge ghost">{row.action}</span></td>
                    <td className="muted t-xs mono">{row.detail ? JSON.stringify(row.detail) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </>
  );
}

function emptyTitle(tab: ContestTab) {
  return ({
    running: '当前没有进行中的比赛',
    waiting: '当前没有未开始的比赛',
    ended: '当前没有已结束的比赛',
    archived: '当前没有已归档的比赛',
    all: '当前还没有比赛',
  } as const)[tab];
}

function emptyDetail(tab: ContestTab, scope: 'admin' | 'super') {
  if (scope === 'super') {
    return ({
      running: '开赛后的全站比赛会出现在这里，便于赛中统一治理。',
      waiting: '已创建但尚未开始的比赛会出现在这里。',
      ended: '结束但未归档的比赛会保留在这里。',
      archived: '归档后的历史比赛会汇总在这里。',
      all: '全站比赛列表会在这里展示。',
    } as const)[tab];
  }
  return ({
    running: '你已创建并正在进行的比赛会出现在这里。',
    waiting: '已创建但尚未开始的比赛会出现在这里。',
    ended: '结束后的比赛会保留在这里，便于复盘与复用。',
    archived: '归档后的历史比赛会汇总在这里。',
    all: '你创建和维护的全部比赛都会汇总在这里。',
  } as const)[tab];
}
