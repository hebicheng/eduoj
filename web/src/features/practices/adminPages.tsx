import { ChevronLeft, ChevronRight, ExternalLink, FilePlus2, GripVertical, History, LibraryBig, ListChecks, ListPlus, Lock, Megaphone, Pencil, Plus, Save, SearchX, Settings, Target, Trash2, Trophy } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../shared/api';
import { forceNavigate, navigate } from '../../shared/lib/router';
import { useLeaveGuard } from '../../shared/hooks/useLeaveGuard';
import { AnnouncementManagePanel, type AnnouncementRow } from '../../shared/components/AnnouncementManagePanel';
import { Badge, Button, Card, CardHeader, ConfirmDialog, DateTimePicker, Drawer, EmptyState, MarkdownToolbarEditor, Modal, Pagination, SearchBox, Switch, useSearchKeywordState } from '../../shared/ui';
import { CreateFirstCard } from '../../shared/components/CreateFirstCard';
import { ModeTabs, type PracticeMode } from '../../shared/components/ModeTabs';
import { problemHref } from '../problems/utils/routing';
import { buildPracticeProblemCreatePath, buildPracticeProblemEditPath } from '../problems/editorRoutes';
import { nextProblemLabel } from '../contests/edit/utils/draft';
import type { ContestAuditLog, Practice, PracticeListItem, PracticeProblemItem, Problem, User } from '../../shared/types';
import { practiceStatusMeta } from './pages';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

// ── 练习管理列表（docs/23 §7）：全部 / 开放中 / 已关闭 ──

export function PracticeAdminPage({ user, toast, superMode = false }: { user: User; toast: ToastFn; superMode?: boolean }) {
  const [items, setItems] = useState<PracticeListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({ all: 0, open: 0, notopen: 0 });
  const [collectionTotal, setCollectionTotal] = useState<number | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [tab, setTab] = useState<'all' | 'open' | 'notopen'>('all');
  const { inputValue: keywordInput, keyword, setInputValue: setKeywordInput, commitKeyword } = useSearchKeywordState();
  const [deleteTarget, setDeleteTarget] = useState<PracticeListItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [auditTarget, setAuditTarget] = useState<PracticeListItem | null>(null);
  const [auditRows, setAuditRows] = useState<ContestAuditLog[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const refresh = () => {
    const ownerParam = superMode ? ({ scope: 'manage' } as const) : ({ owner: 'mine' } as const);
    api.listPractices({ ...ownerParam, status: tab === 'all' ? 'all' : tab, keyword: keyword || undefined, pageNo: page, pageSize })
      .then((result) => {
        setItems(result.items);
        setTotal(result.total);
        const c = result.counts ?? {};
        // 未开放口径 = 当前不在开放窗口内（后端 counts.ended = waiting∪ended）
        setCounts({ all: c.all ?? result.total, open: c.open ?? 0, notopen: c.ended ?? 0 });
      })
      .catch((e) => toast('error', `加载失败：${e instanceof Error ? e.message : String(e)}`));
  };
  useEffect(() => { refresh(); }, [user.id, superMode, tab, keyword, page]);

  // 合集 tab 计数（docs/24：轻量只取 total）
  useEffect(() => {
    const ownerParam = superMode ? ({ scope: 'manage' } as const) : ({ owner: 'mine' } as const);
    api.listPracticeCollections({ ...ownerParam, pageNo: 1, pageSize: 1 })
      .then((res) => setCollectionTotal(res.total))
      .catch(() => setCollectionTotal(undefined));
  }, [user.id, superMode]);

  const remove = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api.deletePractice(deleteTarget.id);
      toast('success', '练习已删除');
      setDeleteTarget(null);
      refresh();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <h2>{superMode ? '全站练习' : '练习管理'}</h2>
          <p>{superMode ? '从全站视角治理练习内容与开放状态。' : '创建与维护你自己的练习题单。'}</p>
        </div>
        {!superMode ? (
          <Button className="btn-primary btn-sm" icon={<Plus />} onClick={() => navigate('/admin/practices/new')}>新建练习</Button>
        ) : null}
      </div>

      <div className="mode-head">
        <ModeTabs
          mode="practices"
          practiceCount={counts.all}
          collectionCount={collectionTotal}
          onChange={(m: PracticeMode) => navigate(m === 'practices' ? `${superMode ? '/super' : '/admin'}/practices` : `${superMode ? '/super' : '/admin'}/collections`)}
        />
        <div className="sp" />
        <SearchBox value={keywordInput} onChange={setKeywordInput} onSearch={(kw) => { commitKeyword(kw); setPage(1); }} live placeholder="搜索练习…" />
        <div className="tabs contest-manage-tabs">
          <button className={tab === 'all' ? 'active' : ''} onClick={() => { setTab('all'); setPage(1); }}>全部<span className="cnt">{counts.all}</span></button>
          <button className={tab === 'open' ? 'active' : ''} onClick={() => { setTab('open'); setPage(1); }}>开放中<span className="cnt">{counts.open}</span></button>
          <button className={tab === 'notopen' ? 'active' : ''} onClick={() => { setTab('notopen'); setPage(1); }}>未开放<span className="cnt">{counts.notopen}</span></button>
        </div>
      </div>

      <Card className="card-list-card">
        <CardHeader title="练习列表" icon={<ListChecks style={{ color: 'var(--brand)' }} />} />
        <div className="practice-tbl">
          <table className="table">
            <thead>
              <tr>
                <th>名称</th>
                <th style={{ width: 90 }}>状态</th>
                <th style={{ width: 80 }}>题目</th>
                <th style={{ width: 80 }}>参与</th>
                <th style={{ width: 140 }}>创建时间</th>
                <th style={{ width: 120 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const meta = practiceStatusMeta(item.status);
                return (
                  <tr key={item.id}>
                    <td>
                      <a href={`${superMode ? '/super' : '/admin'}/practices/${item.id}/edit`} className="link-strong" style={{ cursor: 'pointer' }} onClick={(e) => { e.preventDefault(); navigate(`${superMode ? '/super' : '/admin'}/practices/${item.id}/edit`); }}>
                        {item.title}
                      </a>
                      {item.tagline ? <div className="muted t-xs">{item.tagline}</div> : null}
                    </td>
                    <td><Badge tone={meta.tone}>{meta.label}</Badge></td>
                    <td>{item.problemCount ?? 0}</td>
                    <td>{item.participants}</td>
                    <td className="t-xs muted">{item.createdAt ? new Date(item.createdAt).toLocaleString('zh-CN', { hour12: false }) : '—'}</td>
                    <td>
                      <div className="flex gap-8">
                        <Button className="btn-icon btn-sm btn-ghost" icon={<Pencil />} title="编辑" onClick={() => navigate(`${superMode ? '/super' : '/admin'}/practices/${item.id}/edit`)} />
                        <Button className="btn-icon btn-sm btn-ghost" icon={<History />} title="运维审计" onClick={() => {
                          setAuditTarget(item);
                          setAuditRows([]);
                          setAuditLoading(true);
                          api.listContestAudits(item.id, { limit: 30 })
                            .then((rows) => setAuditRows(rows || []))
                            .catch((e) => toast('error', e instanceof Error ? e.message : String(e)))
                            .finally(() => setAuditLoading(false));
                        }} />
                        <Button className="btn-icon btn-sm btn-ghost" icon={<Trash2 />} title="删除" onClick={() => setDeleteTarget(item)} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!items.length ? (
          <EmptyState
            title={keyword ? '没有符合条件的练习' : tab === 'all' ? '暂无练习' : tab === 'open' ? '暂无开放中的练习' : '暂无未开放的练习'}
            detail={keyword ? '调整筛选条件或清空搜索。' : superMode ? '全站练习列表会在这里展示。' : tab === 'all' ? '创建你的第一个练习吧。' : '切换其他筛选条件看看。'}
            icon={keyword ? <SearchX /> : <Target />}
          />
        ) : null}
      </Card>

      <Pagination page={page} totalPages={Math.max(1, Math.ceil(total / pageSize))} total={total} pageSize={pageSize} onChange={setPage} />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除练习"
        detail="删除后不可恢复，将同时清理题单、克隆题与提交关联。"
        confirmText="确认删除"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void remove()}
      />

      <Modal
        title={`运维审计 · ${auditTarget?.title ?? ''}`}
        open={Boolean(auditTarget)}
        onClose={() => setAuditTarget(null)}
        wide
        footer={<Button className="btn-ghost btn-sm" onClick={() => setAuditTarget(null)}>关闭</Button>}
      >
        {auditLoading ? (
          <div className="muted">正在加载审计记录…</div>
        ) : !auditRows.length ? (
          <div className="muted">暂无运维审计记录</div>
        ) : (
          <div className="practice-tbl">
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
    </div>
  );
}

// ── 练习新建/编辑（docs/23 §7）──

interface PracticeDraft {
  title: string;
  tagline: string;
  description: string;
  visibility: 'public' | 'password' | 'private';
  password: string;
  startAt: string;
  endAt: string;
  difficultyLevel: 1 | 2 | 3 | null;
  showLeaderboard: boolean;
  showSubmissions: boolean;
  interaction: { clarificationEnabled: boolean; problemDiscussionEnabled: boolean };
}

function defaultDraft(): PracticeDraft {
  return {
    title: '',
    tagline: '',
    description: '',
    visibility: 'public',
    password: '',
    startAt: '',
    endAt: '',
    difficultyLevel: null,
    // 新建练习规则配置默认全开（排行榜/提交记录/答疑/题解讨论）
    showLeaderboard: true,
    showSubmissions: true,
    interaction: { clarificationEnabled: true, problemDiscussionEnabled: true },
  };
}

function toDraft(practice: Practice): PracticeDraft {
  const competitive = practice.competitive as (typeof practice.competitive & { interaction?: { clarificationEnabled?: boolean; problemDiscussionEnabled?: boolean } }) | undefined;
  return {
    title: practice.title ?? '',
    tagline: practice.tagline ?? '',
    description: practice.description ?? '',
    visibility: practice.visibility,
    password: '',
    startAt: practice.startAt ?? '',
    endAt: practice.endAt ?? '',
    difficultyLevel: practice.difficultyHint?.level ?? null,
    showLeaderboard: Boolean(practice.showLeaderboard),
    showSubmissions: practice.showSubmissions ?? true,
    interaction: {
      clarificationEnabled: competitive?.interaction?.clarificationEnabled ?? true,
      problemDiscussionEnabled: competitive?.interaction?.problemDiscussionEnabled ?? false,
    },
  };
}

function toPayload(draft: PracticeDraft) {
  return {
    title: draft.title.trim(),
    tagline: draft.tagline.trim(),
    description: draft.description,
    visibility: draft.visibility,
    password: draft.visibility === 'password' ? draft.password : '',
    startAt: draft.startAt || null,
    endAt: draft.endAt || null,
    difficultyHint: draft.difficultyLevel ? { level: draft.difficultyLevel } : null,
    showLeaderboard: draft.showLeaderboard,
    showSubmissions: draft.showSubmissions,
    interaction: draft.interaction,
  };
}

function isDirty(draft: PracticeDraft, saved: PracticeDraft): boolean {
  return JSON.stringify(draft) !== JSON.stringify(saved);
}

type EditTab = 'basic' | 'rules' | 'problems' | 'announcements';

const editTabs: Array<{ key: EditTab; label: string; icon: React.ReactNode }> = [
  { key: 'basic', label: '基本信息', icon: <Trophy /> },
  { key: 'rules', label: '规则配置', icon: <Settings /> },
  { key: 'problems', label: '题目配置', icon: <ListPlus /> },
  { key: 'announcements', label: '公告', icon: <Megaphone /> },
];

export function PracticeEditPage({ practiceId, user, toast, superMode = false }: { practiceId: string; user: User; toast: ToastFn; superMode?: boolean }) {
  const isNew = practiceId === 'new';
  const routeTab = (new URLSearchParams(window.location.search).get('tab') as EditTab | null) ?? 'basic';
  const [practice, setPractice] = useState<Practice | null>(null);
  const [draft, setDraft] = useState<PracticeDraft>(defaultDraft());
  const [savedDraft, setSavedDraft] = useState<PracticeDraft | null>(null);
  const [tab, setTab] = useState<EditTab>(routeTab);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [announcementCount, setAnnouncementCount] = useState(0);
  const [deleteProblemTarget, setDeleteProblemTarget] = useState<PracticeProblemItem | null>(null);
  // 未保存修改时的离开确认目标路径（与比赛一致：浏览器关闭由 beforeunload 覆盖，站内 navigate 由 useLeaveGuard 拦截）
  const [leaveTarget, setLeaveTarget] = useState<string | null>(null);

  useEffect(() => {
    if (isNew) {
      setPractice(null);
      setDraft(defaultDraft());
      setSavedDraft(null);
      setLoading(false);
      setAnnouncementCount(0);
      return;
    }
    setLoading(true);
    api.getPractice(practiceId)
      .then((p) => {
        setPractice(p);
        const loaded = toDraft(p);
        setDraft(loaded);
        setSavedDraft(structuredClone(loaded));
        api.listPracticeAnnouncements(practiceId).then((list) => setAnnouncementCount(list.length)).catch(() => setAnnouncementCount(0));
      })
      .catch((e) => toast('error', `加载练习失败：${e instanceof Error ? e.message : String(e)}`))
      .finally(() => setLoading(false));
  }, [practiceId, isNew]);

  const dirty = Boolean(!isNew && draft && savedDraft && isDirty(draft, savedDraft));
  const canSave = Boolean(draft.title.trim()) && Boolean(draft.startAt) && Boolean(draft.endAt);
  useEffect(() => {
    if (isNew) return;
    const handler = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty, isNew]);
  // 全局离开守卫：覆盖站内 navigate（刷新/关闭由上面的 beforeunload 覆盖）
  useLeaveGuard(dirty);

  // 页面内返回：有未保存修改时先确认（题目/公告等即时操作已生效，不受影响）
  const handleLeave = (path: string) => {
    if (!isNew && dirty) {
      setLeaveTarget(path);
      return;
    }
    navigate(path);
  };

  const save = async () => {
    if (!draft.title.trim()) {
      toast('error', '请填写练习名称');
      return;
    }
    setSaving(true);
    try {
      const payload = toPayload(draft);
      const saved = isNew ? await api.createPractice(payload) : await api.updatePractice(practiceId, payload);
      setPractice(saved);
      const normalized = toDraft(saved);
      setDraft(normalized);
      setSavedDraft(structuredClone(normalized));
      if (isNew) {
        toast('success', '练习已创建，去配置题目吧');
        navigate(`/${superMode ? 'super' : 'admin'}/practices/${saved.id}/edit?tab=problems&fresh=1`, { replace: true });
      } else {
        toast('success', '练习配置已保存');
      }
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const refreshPractice = (next: Practice) => {
    setPractice(next);
    const normalized = toDraft(next);
    setDraft(normalized);
    setSavedDraft(structuredClone(normalized));
  };

  const announcementAdapter = useMemo(() => ({
    list: () => api.listPracticeAnnouncements(practiceId).then((rows) => rows.map((row): AnnouncementRow => ({
      id: row.id, title: row.title, contentMd: row.contentMd, pinned: Boolean(row.pinned), hidden: Boolean(row.hidden),
      authorName: row.authorName, createdAt: row.createdAt,
    }))),
    create: (payload: { title: string; contentMd: string; pinned: boolean; hidden: boolean }) =>
      api.createPracticeAnnouncement(practiceId, payload).then((row) => ({ id: row.id, title: row.title, contentMd: row.contentMd, pinned: Boolean(row.pinned), hidden: Boolean(row.hidden), authorName: row.authorName, createdAt: row.createdAt } as AnnouncementRow)),
    update: (id: string, patch: { title?: string; contentMd?: string; pinned?: boolean; hidden?: boolean }) =>
      api.updatePracticeAnnouncement(practiceId, id, patch).then((row) => ({ id: row.id, title: row.title, contentMd: row.contentMd, pinned: Boolean(row.pinned), hidden: Boolean(row.hidden), authorName: row.authorName, createdAt: row.createdAt } as AnnouncementRow)),
    remove: (id: string) => api.deletePracticeAnnouncement(practiceId, id),
  }), [practiceId]);

  if (loading) return <EmptyState title="正在加载" detail="正在读取练习信息。" tone="loading" />;

  const problems = practice?.problems ?? [];
  const adminPrefix = superMode ? '/super' : '/admin';

  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <h2>{isNew ? '新建练习' : practice?.title}</h2>
          <p>{isNew ? '创建无时间限制的刷题场地。' : '维护练习信息、规则、题目与公告。'}</p>
        </div>
        <Button className="btn-ghost btn-sm" onClick={() => handleLeave(`${adminPrefix}/practices`)}>返回列表</Button>
        <Button className="btn-primary btn-sm" icon={<Save />} disabled={!canSave || saving || (!isNew && !dirty)} onClick={() => void save()}>
          {saving ? (isNew ? '创建中' : '保存中') : isNew ? '创建' : dirty ? '保存修改' : '已保存'}
        </Button>
      </div>

      <div className="contest-edit-tabs tabs">
        {editTabs.map((item) => {
          // 新建态：基本信息尚未保存、没有 id，题单与公告锁定（与比赛一致，显示锁图标 + 点击进入引导）；
          // 编辑态加载中（practice 未就绪）：除基本信息外全部锁定。
          const locked = isNew
            ? (item.key === 'problems' || item.key === 'announcements')
            : (!practice && item.key !== 'basic');
          return (
            <button
              key={item.key}
              className={tab === item.key ? 'active' : ''}
              title={locked ? '创建练习后才能进入' : undefined}
              onClick={() => setTab(item.key)}
            >
              {item.icon}{item.label}
              {locked ? <Lock size={12} style={{ opacity: 0.6 }} /> : null}
              {item.key === 'problems' ? <span className="cnt">{problems.length}</span> : null}
              {item.key === 'announcements' && announcementCount > 0 ? <span className="cnt">{announcementCount}</span> : null}
            </button>
          );
        })}
      </div>

      {tab === 'basic' ? (
        <div className="flex col gap-16">
          <Card className="card-pad contest-edit-card">
            <h3>基本信息</h3>
            <div className="edit-form-grid mt-16">
              <label className="form-field"><span>练习名称</span>
                <input className="input" value={draft.title} placeholder="例如：递归与回溯刷题营" onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
              </label>
              <label className="form-field"><span>一句话简介</span>
                <input className="input" value={draft.tagline} placeholder="选填，展示在列表卡片上" onChange={(e) => setDraft({ ...draft, tagline: e.target.value })} />
              </label>
              <div className="form-field span-2">
                <span>难度</span>
                <div className="segmented">
                  <button type="button" className={draft.difficultyLevel === null ? 'active' : ''} onClick={() => setDraft({ ...draft, difficultyLevel: null })}>不限</button>
                  {([['easy', 1, '简单'], ['mid', 2, '中等'], ['hard', 3, '困难']] as Array<[string, 1 | 2 | 3, string]>).map(([key, level, label]) => (
                    <button key={key} type="button" className={draft.difficultyLevel === level ? 'active' : ''} onClick={() => setDraft({ ...draft, difficultyLevel: level })}>{label}</button>
                  ))}
                </div>
              </div>
              <div className={`form-field${draft.visibility === 'password' ? '' : ' span-2'}`}>
                <span>可见性</span>
                <div className="segmented">
                  {([['public', '公开'], ['password', '口令'], ['private', '私密']] as Array<['public' | 'password' | 'private', string]>).map(([key, label]) => (
                    <button key={key} type="button" className={draft.visibility === key ? 'active' : ''} onClick={() => setDraft({ ...draft, visibility: key })}>{label}</button>
                  ))}
                </div>
              </div>
              {draft.visibility === 'password' ? (
                <label className="form-field"><span>口令配置</span>
                  <input className="input" value={draft.password} placeholder="输入练习口令" onChange={(e) => setDraft({ ...draft, password: e.target.value })} />
                </label>
              ) : null}
              <label className="form-field"><span className="req">开放时间</span>
                <DateTimePicker value={draft.startAt} onChange={(iso) => setDraft({ ...draft, startAt: iso })} placeholder="请选择开放时间" />
              </label>
              <label className="form-field"><span className="req">关闭时间</span>
                <DateTimePicker value={draft.endAt} onChange={(iso) => setDraft({ ...draft, endAt: iso })} placeholder="请选择关闭时间" minDate={draft.startAt ? new Date(draft.startAt) : undefined} />
              </label>
              <div className="form-field span-2">
                <span>练习说明（Markdown）</span>
                <MarkdownToolbarEditor value={draft.description} onChange={(description) => setDraft({ ...draft, description })} height={200} minHeight={150} maxHeight={420} placeholder="补充刷题建议、题单说明等，支持 Markdown" toast={toast} />
              </div>
            </div>
            <p className="muted mt-12">{draft.visibility === 'public' ? '所有用户可见，可直接进入练习' : draft.visibility === 'password' ? '需要口令才能进入练习' : '仅创建者与管理员可见，不在公开列表展示'}</p>
          </Card>
        </div>
      ) : null}

      {tab === 'rules' ? (
        <div className="flex col gap-16">
          <Card className="card-pad contest-edit-card">
            <h3>展示与交互</h3>
            <div className="work-item mt-8">
              <div>
                <b>显示排行榜</b>
                <p className="muted">开启后用户端展示简单排行榜（排名/用户/已通过/每题格）。</p>
              </div>
              <div className="sp" />
              <Switch checked={draft.showLeaderboard} onChange={(v) => setDraft({ ...draft, showLeaderboard: v })} label={draft.showLeaderboard ? '已开启' : '已关闭'} />
            </div>
            <div className="work-item">
              <div>
                <b>开放提交记录</b>
                <p className="muted">开启后用户端展示本场提交记录。</p>
              </div>
              <div className="sp" />
              <Switch checked={draft.showSubmissions} onChange={(v) => setDraft({ ...draft, showSubmissions: v })} label={draft.showSubmissions ? '已开启' : '已关闭'} />
            </div>
            <div className="work-item">
              <div>
                <b>答疑区（讨论）</b>
                <p className="muted">详情页「讨论」tab；与比赛一致。</p>
              </div>
              <div className="sp" />
              <Switch checked={draft.interaction.clarificationEnabled} onChange={(v) => setDraft({ ...draft, interaction: { ...draft.interaction, clarificationEnabled: v } })} label={draft.interaction.clarificationEnabled ? '已开启' : '已关闭'} />
            </div>
            <div className="work-item">
              <div>
                <b>做题页题解与讨论</b>
                <p className="muted">做题页「题解和讨论」tab；与比赛一致。</p>
              </div>
              <div className="sp" />
              <Switch checked={draft.interaction.problemDiscussionEnabled} onChange={(v) => setDraft({ ...draft, interaction: { ...draft.interaction, problemDiscussionEnabled: v } })} label={draft.interaction.problemDiscussionEnabled ? '已开启' : '已关闭'} />
            </div>
          </Card>
        </div>
      ) : null}

      {tab === 'problems' ? (
        practice ? (
          <PracticeProblemsEditor
            practice={practice}
            superMode={superMode}
            toast={toast}
            onPracticeChange={refreshPractice}
            onDeleteTarget={setDeleteProblemTarget}
          />
        ) : (
          <CreateFirstCard
            title="先创建练习，再配置题单"
            detail="保存基础信息并生成正式练习后，才可导入题库题、新建题目和调整题号。"
            onGoBasic={() => setTab('basic')}
          />
        )
      ) : null}

      {tab === 'announcements' ? (
        isNew || !practice ? (
          <CreateFirstCard
            title="先创建练习，再发布公告"
            detail="新建练习还没有正式记录，保存基础信息后才可以发布公告。"
            onGoBasic={() => setTab('basic')}
          />
        ) : (
          <AnnouncementManagePanel
            adapter={announcementAdapter}
            canManage
            toast={toast}
            title="练习公告"
            emptyDetail="发布练习公告，练习者会在详情页「公告」tab 看到。"
          />
        )
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteProblemTarget)}
        title="移除题目"
        detail="从练习题单移除该题，用户将无法再进入做题。"
        confirmText="确认移除"
        danger
        onCancel={() => setDeleteProblemTarget(null)}
        onConfirm={() => {
          const target = deleteProblemTarget;
          if (!target) return;
          setDeleteProblemTarget(null);
          void api.removePracticeProblem(practiceId, target.problemId)
            .then(refreshPractice)
            .then(() => toast('success', '题目已移除'))
            .catch((e) => toast('error', e instanceof Error ? e.message : String(e)));
        }}
      />

      <ConfirmDialog
        open={Boolean(leaveTarget)}
        title="有未保存的修改"
        detail="离开后，基本信息与规则设置中尚未保存的修改将丢失；题目、公告等即时操作已经生效，不会回退。"
        confirmText="放弃修改并离开"
        danger
        onCancel={() => setLeaveTarget(null)}
        onConfirm={() => {
          const target = leaveTarget;
          setLeaveTarget(null);
          if (target) forceNavigate(target);
        }}
      />
    </div>
  );
}

// ── 题目配置（docs/23 §7）：从题库导入 / 验题 / 移除 ──
// 结构与交互对齐比赛 ContestProblemsEditor（表格 + 题库导入 Drawer + 新建），
// 但调用练习自有接口（contextType=practice，不串比赛上下文）；练习无赛制说明卡。

type LibraryTab = 'public' | 'private';
type LibraryPageState = Record<LibraryTab, number>;
type LibraryState = { loading: boolean; items: Problem[]; pageNo: number; pageSize: number; total: number };
const PAGE_SIZE = 8;

function emptyLibraryState(): LibraryState {
  return { loading: false, items: [], pageNo: 1, pageSize: PAGE_SIZE, total: 0 };
}

function problemStatusMeta(status: Problem['status']) {
  switch (status) {
    case 'published': return { label: '已发布', tone: 'ac' as const };
    case 'retired': return { label: '已下架', tone: 'gray' as const };
    case 'archived': return { label: '已归档', tone: 'gray' as const };
    default: return { label: '草稿', tone: 'gray' as const };
  }
}

function PracticeProblemsEditor({
  practice, superMode, toast, onPracticeChange, onDeleteTarget,
}: {
  practice: Practice | null;
  superMode: boolean;
  toast: ToastFn;
  onPracticeChange: (practice: Practice) => void;
  onDeleteTarget: (target: PracticeProblemItem | null) => void;
}) {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('public');
  const [libraryPages, setLibraryPages] = useState<LibraryPageState>({ public: 1, private: 1 });
  const [libraryState, setLibraryState] = useState<Record<LibraryTab, LibraryState>>({ public: emptyLibraryState(), private: emptyLibraryState() });
  const [workingProblemId, setWorkingProblemId] = useState<string | null>(null);
  const contestScope = superMode ? 'super' : 'admin';
  const currentLibrary = libraryState[libraryTab];

  useEffect(() => {
    if (!libraryOpen || !practice) return;
    const pageNo = libraryPages[libraryTab];
    setLibraryState((current) => ({ ...current, [libraryTab]: { ...current[libraryTab], loading: true } }));
    const query = libraryTab === 'public'
      ? { pageNo, pageSize: PAGE_SIZE, assetScope: 'public' as const, practiceMode: 'acm' as const }
      : { pageNo, pageSize: PAGE_SIZE, owner: superMode ? ('all' as const) : ('mine' as const), assetScope: 'personal' as const, practiceMode: 'acm' as const };
    api.listProblemsPage(query)
      .then((result) => {
        setLibraryState((current) => ({ ...current, [libraryTab]: { loading: false, items: result.data, pageNo: result.page?.pageNo ?? pageNo, pageSize: result.page?.pageSize ?? PAGE_SIZE, total: result.page?.total ?? result.data.length } }));
      })
      .catch((e) => {
        toast('error', `加载题库失败：${e instanceof Error ? e.message : String(e)}`);
        setLibraryState((current) => ({ ...current, [libraryTab]: { ...current[libraryTab], loading: false, items: [], total: 0 } }));
      });
  }, [libraryOpen, libraryPages, libraryTab, superMode, toast, practice]);

  const importAsset = async (problem: Problem) => {
    if (!practice || workingProblemId) return;
    setWorkingProblemId(problem.id);
    try {
      const nextLabel = nextProblemLabel(practice.problems?.length ?? 0);
      const saved = await api.importPracticeProblemFromAsset(practice.id, { assetProblemId: problem.id, label: nextLabel });
      onPracticeChange(saved);
      toast('success', `已复制 ${problem.title} 到练习`);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setWorkingProblemId(null);
    }
  };

  const updateProblemField = async (item: PracticeProblemItem, patch: { label?: string; aliasTitle?: string; released?: boolean }) => {
    if (!practice) return;
    const optimistic = { ...practice, problems: (practice.problems ?? []).map((current) => current.problemId === item.problemId ? { ...current, ...patch } : current) };
    onPracticeChange(optimistic);
    try {
      const saved = await api.updatePracticeProblem(practice.id, item.problemId, patch);
      onPracticeChange(saved);
      const hint = 'label' in patch ? `题号已改为 ${patch.label}` : 'aliasTitle' in patch ? '别名已更新' : patch.released ? '题目已设为可见' : '题目已设为隐藏';
      toast('success', hint);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
      // 失败回滚：从服务端恢复题目列表（对齐比赛 ContestProblemsEditor.refreshContest）
      api.getPractice(practice.id).then(onPracticeChange).catch(() => undefined);
    }
  };

  const removeProblem = async (item: PracticeProblemItem) => {
    if (!practice) return;
    setWorkingProblemId(item.problemId);
    try {
      const saved = await api.removePracticeProblem(practice.id, item.problemId);
      onPracticeChange(saved);
      toast('success', `已移除 ${item.label}`);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setWorkingProblemId(null);
    }
  };

  const problems = practice?.problems ?? [];
  const existingOriginIds = useMemo(() => new Set(problems.map((p) => p.originProblemId).filter((id): id is number => id != null)), [problems]);
  const totalPages = Math.max(1, Math.ceil((currentLibrary.total || 0) / (currentLibrary.pageSize || PAGE_SIZE)));

  return (
    <div className="flex col gap-16">
      <Card>
        <CardHeader
          title="当前赛题"
          icon={<ListPlus style={{ color: 'var(--brand)' }} />}
          action={(
            <>
              <span className="muted t-sm">{problems.length} 道题</span>
              <Button className="btn-ghost btn-sm" icon={<LibraryBig />} onClick={() => setLibraryOpen(true)}>题库导入</Button>
              <Button className="btn-primary btn-sm" icon={<Plus />} onClick={() => navigate(buildPracticeProblemCreatePath(contestScope, practice!.id, nextProblemLabel(problems.length), 'acm'))}>新建赛题</Button>
            </>
          )}
        />
        <div className="contest-problem-table-wrap">
          {problems.length > 0 ? (
            <table className="table contest-problem-table">
              <thead><tr><th>题号</th><th>题目</th><th className="contest-problem-release-col">可见</th><th className="contest-problem-action-col" /></tr></thead>
              <tbody>{problems.map((item) => (
                <tr key={item.problemId}>
                  <td><div className="contest-label-cell"><GripVertical /><input className="input" value={item.label} onBlur={(e) => updateProblemField(item, { label: e.target.value.toUpperCase() })} onChange={(e) => onPracticeChange({ ...practice!, problems: (practice!.problems ?? []).map((current) => current.problemId === item.problemId ? { ...current, label: e.target.value.toUpperCase() } : current) })} /></div></td>
                  <td>
                    <div className="contest-problem-main">
                      <b>{item.aliasTitle || item.title}</b>
                      <div className="contest-problem-meta">
                        <span className="muted mono">{item.problemId}</span>
                      </div>
                    </div>
                  </td>
                  <td><Switch checked={item.released} onChange={(checked) => updateProblemField(item, { released: checked })} label="练习题可见" /></td>
                  <td>
                    <div className="row-actions">
                      <Button className="btn-icon btn-sm btn-ghost" icon={<Pencil />} title="编辑题面" onClick={() => navigate(buildPracticeProblemEditPath(contestScope, practice!.id, item.problemId))} />
                      <Button className="btn-icon btn-sm btn-ghost" icon={<ExternalLink />} title="验题" onClick={() => navigate(problemHref('practice', item.problemId, practice!.id))} />
                      <Button className="btn-icon btn-sm btn-ghost" icon={<Trash2 />} title="移除" disabled={workingProblemId === item.problemId} onClick={() => onDeleteTarget(item)} />
                    </div>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          ) : <EmptyState title="还没有赛题" detail="可以直接新建练习题，或从题库导入公共题与私有题。" icon={<ListPlus />} />}
        </div>
      </Card>

      <Drawer open={libraryOpen} onClose={() => setLibraryOpen(false)} title="题库导入" half>
        <div className="flex col gap-16 contest-import-drawer">
          <div className="contest-library-head">
            <div className="segmented">
              <button className={libraryTab === 'public' ? 'active' : ''} onClick={() => setLibraryTab('public')}>公共题库</button>
              <button className={libraryTab === 'private' ? 'active' : ''} onClick={() => setLibraryTab('private')}>私有题库</button>
            </div>
            <span className="muted t-sm">{libraryTab === 'public' ? '仅展示 ACM 判分模式的公共题。' : '仅展示 ACM 判分模式的私有题。'}</span>
          </div>
          <Card>
            <div className="card-hd">
              <FilePlus2 />
              <h3>{libraryTab === 'public' ? '公共题库' : '私有题库'}</h3>
              <div className="sp" />
              <span className="muted t-sm">共 {currentLibrary.total} 道题</span>
            </div>
            {currentLibrary.loading ? (
              <div className="sub-drawer-loading"><div className="skel-block skel-hd" /><div className="skel-row"><div className="skel-block skel-kpi" /><div className="skel-block skel-kpi" /></div><div className="skel-block skel-io" /><div className="skel-block skel-io" /><div className="skel-block skel-io" /></div>
            ) : currentLibrary.items.length > 0 ? (
              <>
                <div className="contest-bank-list contest-library-list mt-16">
                  {currentLibrary.items.map((problem) => {
                    const imported = Boolean(existingOriginIds.has(problem.idInt ?? Number(problem.id.replace(/\D/g, ''))));
                    const busy = workingProblemId === problem.id;
                    const statusMeta = problemStatusMeta(problem.status);
                    return (
                      <button key={problem.id} className="contest-bank-item contest-library-item" onClick={() => importAsset(problem)} disabled={busy || imported}>
                        <span>
                          <b>{problem.title}</b>
                          <small className="mono">{problem.id} · {problem.difficulty}</small>
                        </span>
                        <div className="problem-pill-row">
                          {libraryTab === 'private' ? <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge> : null}
                          {imported ? <Badge tone="gray">已在练习中</Badge> : null}
                          <Badge tone={libraryTab === 'public' ? 'brand' : 'gray'}>{libraryTab === 'public' ? '公共资产' : '私有资产'}</Badge>
                          <Badge tone="gray">{busy ? '导入中' : '导入'}</Badge>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="contest-library-pagination">
                  <span className="muted t-sm">第 {currentLibrary.total ? ((currentLibrary.pageNo - 1) * currentLibrary.pageSize + 1) : 0}–{Math.min(currentLibrary.pageNo * currentLibrary.pageSize, currentLibrary.total)} 条，共 {currentLibrary.total} 条</span>
                  <div className="row-actions">
                    <Button className="btn-sm btn-ghost btn-icon" icon={<ChevronLeft />} disabled={currentLibrary.pageNo <= 1} onClick={() => setLibraryPages((current) => ({ ...current, [libraryTab]: Math.max(1, current[libraryTab] - 1) }))} />
                    {paginationItems(currentLibrary.pageNo, totalPages).map((item, index) => item === 'ellipsis' ? (
                      <span key={`ellipsis-${index}`} className="muted t-sm">...</span>
                    ) : (
                      <Button key={`${libraryTab}-${item}`} className={currentLibrary.pageNo === item ? 'btn-sm btn-primary' : 'btn-sm btn-ghost'} onClick={() => setLibraryPages((current) => ({ ...current, [libraryTab]: item }))}>{item}</Button>
                    ))}
                    <Button className="btn-sm btn-ghost btn-icon" icon={<ChevronRight />} disabled={currentLibrary.pageNo >= totalPages} onClick={() => setLibraryPages((current) => ({ ...current, [libraryTab]: Math.min(totalPages, current[libraryTab] + 1) }))} />
                  </div>
                </div>
              </>
            ) : (
              <EmptyState title={libraryTab === 'public' ? '公共题库暂无可导入题目' : '私有题库暂无可导入题目'} detail={libraryTab === 'public' ? '公开审核通过并发布的题目会出现在这里。' : '先在我的题目中准备私有资产题，再导入到练习。'} icon={<SearchX />} />
            )}
          </Card>
        </div>
      </Drawer>
    </div>
  );
}

function paginationItems(page: number, totalPages: number) {
  if (totalPages <= 5) return Array.from({ length: totalPages }, (_, index) => index + 1);
  return [1, page - 1, page, page + 1, totalPages]
    .filter((item, index, list) => item > 0 && item <= totalPages && list.indexOf(item) === index)
    .flatMap((item, index, list) => {
      const prev = list[index - 1];
      return index > 0 && prev !== undefined && item - prev > 1 ? ['ellipsis', item] : [item];
    }) as Array<number | 'ellipsis'>;
}
