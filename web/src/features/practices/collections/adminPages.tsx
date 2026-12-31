import { RequestFailure } from '../../../shared/components/RequestFailure';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { useListRequest } from '../../../shared/hooks/useListRequest';
import { ListPlaceholder } from '../../../shared/components/ListPlaceholder';
import { AppLink } from '../../../shared/ui/AppLink';
import { ChevronDown, ChevronUp, FolderKanban, Globe, GripVertical, Info, ListPlus, Lock, Plus, Save, SearchX, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../../shared/api';
import { forceNavigate, navigate } from '../../../shared/lib/router';
import { useLeaveGuard } from '../../../shared/hooks/useLeaveGuard';
import { Badge, Button, Card, CardHeader, ConfirmDialog, Drawer, EmptyState, MarkdownToolbarEditor, Pagination, SearchBox, useSearchKeywordState } from '../../../shared/ui';
import { ModeTabs, type PracticeMode } from '../../../shared/components/ModeTabs';
import { CreateFirstCard } from '../../../shared/components/CreateFirstCard';
import { CoverPicker } from '../../courses/edit/components/CoverPicker';
import type { PracticeCollection, PracticeCollectionListItem, PracticeListItem, User } from '../../../shared/types';
import { practiceStatusMeta } from '../pages';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

// ── 合集管理列表（docs/24 §7.3）：统计卡 + 卡片 tab + 卡片网格（管理/删除） ──

function CollectionAdminCard({ item, onManage, onDelete }: {
  item: PracticeCollectionListItem; onManage: () => void; onDelete: () => void;
}) {
  return (
    <div className="collection-card admin">
      {item.coverUrl ? (
        <img className="cc-cover" src={item.coverUrl} alt={item.name} loading="lazy" />
      ) : (
        <div className="cc-cover placeholder">
          <span className="ph-dot" aria-hidden="true" />
          <span className="ph-text">{item.name || '未命名合集'}</span>
        </div>
      )}
      <span className={`cc-vis${item.visibility === 'private' ? ' private' : ''}`}>
        {item.visibility === 'public' ? <Globe size={12} /> : <Lock size={12} />}
        {item.visibility === 'public' ? '公开' : '私密'}
      </span>
      <div className="cc-body">
        <div className="cc-title-row"><span className="bar" /><h3>{item.name}</h3></div>
        <p className="cc-desc">{item.brief || '暂无简介'}</p>
        <div className="cc-admin-meta">
          <span>{item.practiceCount} 个练习</span>
          <span>{item.problemCount} 题</span>
          <span className="sp" />
          {item.ownerName ? <span>{item.ownerName} 创建</span> : null}
        </div>
        <div className="row-actions">
          <Button className="btn-sm btn-ghost" onClick={onManage}>管理</Button>
          <Button className="btn-sm btn-ghost" onClick={onDelete}>删除</Button>
        </div>
      </div>
    </div>
  );
}

export function PracticeCollectionAdminPage({ user, toast, superMode = false }: { user: User; toast: ToastFn; superMode?: boolean }) {
  const [items, setItems] = useState<PracticeCollectionListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({ all: 0, public: 0, private: 0 });
  const [practiceTotal, setPracticeTotal] = useState<number | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(12);
  const { inputValue: keywordInput, keyword, setInputValue: setKeywordInput, commitKeyword } = useSearchKeywordState();
  const [deleteTarget, setDeleteTarget] = useState<PracticeCollectionListItem | null>(null);
  const [busy, setBusy] = useState(false);

  const request = useListRequest();
  const refresh = () => {
    const ownerParam = superMode ? ({ scope: 'manage' } as const) : ({ owner: 'mine' } as const);
    request.run(() => api.listPracticeCollections({ ...ownerParam, keyword: keyword || undefined, pageNo: page, pageSize }), (result) => {
        setItems(result.items);
        setTotal(result.total);
        const c = result.counts ?? {};
        setCounts({ all: c.all ?? result.total, public: c.public ?? 0, private: c.private ?? 0 });
      });
  };
  useEffect(() => { refresh(); }, [user.id, superMode, keyword, page]);

  // 练习 tab 计数（轻量：只取 total）
  useEffect(() => {
    api.listPractices({ status: 'all', pageNo: 1, pageSize: 1 })
      .then((res) => setPracticeTotal(res.total))
      .catch(() => setPracticeTotal(undefined));
  }, [user.id, superMode]);

  const remove = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api.deletePracticeCollection(deleteTarget.id);
      toast('success', '合集已删除');
      setDeleteTarget(null);
      refresh();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const adminPrefix = superMode ? '/super' : '/admin';

  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <h2>{superMode ? '全站合集' : '合集管理'}</h2>
          <p>{superMode ? '从全站视角治理练习合集。' : '把多个练习打包成一条学习路线。'}</p>
        </div>
        {!superMode ? (
          <Button className="btn-primary btn-sm" icon={<Plus />} onClick={() => navigate(`${adminPrefix}/collections/new`)}>新建合集</Button>
        ) : null}
      </div>

      <div className="mode-head">
        <ModeTabs
          mode="collections"
          practiceCount={practiceTotal}
          collectionCount={counts.all}
          onChange={(m: PracticeMode) => navigate(m === 'practices' ? `${adminPrefix}/practices` : `${adminPrefix}/collections`)}
        />
        <div className="sp" />
        <SearchBox value={keywordInput} onChange={setKeywordInput} onSearch={(kw) => { commitKeyword(kw); setPage(1); }} live placeholder="搜索合集…" />
      </div>

      <Card className="card-list-card">
        <CardHeader title="合集列表" icon={<FolderKanban style={{ color: 'var(--brand)' }} />} />
        <div className="collection-grid">
          {items.map((c) => (
            <CollectionAdminCard
              key={c.id}
              item={c}
              onManage={() => navigate(`${adminPrefix}/collections/${c.id}/edit`)}
              onDelete={() => setDeleteTarget(c)}
          />
        ))}
      </div>

      {request.failed || (request.loading && !items.length) ? (
        <ListPlaceholder request={request} layout="cards" />
      ) : !items.length ? (
        <EmptyState
          title={keyword ? '没有符合条件的合集' : '暂无合集'}
          detail={keyword ? '调整关键词或清空搜索。' : superMode ? '全站合集列表会在这里展示。' : '创建你的第一个合集，把练习打包成学习路线。'}
          icon={keyword ? <SearchX /> : <FolderKanban />}
        />
      ) : null}

      </Card>

      <Pagination page={page} totalPages={Math.max(1, Math.ceil(total / pageSize))} total={total} pageSize={pageSize} onChange={setPage} />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除合集"
        detail="删除合集不会影响其中的练习，仅移除合集本身及其编排。"
        confirmText="确认删除"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void remove()}
      />
    </div>
  );
}

// ── 合集新建/编辑（docs/24 §8）：基本信息 + 练习配置（添加/排序/移除） ──

interface CollectionDraft {
  name: string;
  brief: string;
  description: string;
  coverUrl: string | null;
  visibility: 'public' | 'private';
}

type EditTab = 'basic' | 'practices';

function defaultDraft(): CollectionDraft {
  return { name: '', brief: '', description: '', coverUrl: null, visibility: 'public' };
}

function toDraft(collection: PracticeCollection): CollectionDraft {
  return {
    name: collection.name ?? '',
    brief: collection.brief ?? '',
    description: collection.description ?? '',
    coverUrl: collection.coverUrl ?? null,
    visibility: collection.visibility === 'private' ? 'private' : 'public',
  };
}

export function PracticeCollectionEditPage({ collectionId, user, toast, superMode = false }: { collectionId: string; user: User; toast: ToastFn; superMode?: boolean }) {
  const isNew = collectionId === 'new';
  const routeTab = (new URLSearchParams(window.location.search).get('tab') as EditTab | null) ?? 'basic';
  const [collection, setCollection] = useState<PracticeCollection | null>(null);
  const [draft, setDraft] = useState<CollectionDraft>(defaultDraft());
  const [savedDraft, setSavedDraft] = useState<CollectionDraft | null>(null);
  const [tab, setTab] = useState<EditTab>(routeTab);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  // 未保存修改时的离开确认目标路径（与练习编辑页一致：浏览器关闭由 beforeunload 覆盖，站内 navigate 由 useLeaveGuard 拦截）
  const [leaveTarget, setLeaveTarget] = useState<string | null>(null);

  useEffect(() => {
    if (isNew) {
      setCollection(null);
      setDraft(defaultDraft());
      setSavedDraft(null);
      setLoading(false);
      return;
    }
    setLoadError(null);
    setLoading(true);
    api.getPracticeCollection(collectionId)
      .then((c) => {
        setCollection(c);
        const loaded = toDraft(c);
        setDraft(loaded);
        setSavedDraft(structuredClone(loaded));
      })
      .catch(setLoadError)
      .finally(() => setLoading(false));
  }, [collectionId, isNew, loadAttempt]);

  const dirty = Boolean(!isNew && draft && savedDraft && JSON.stringify(draft) !== JSON.stringify(savedDraft));
  useEffect(() => {
    if (isNew) return;
    const handler = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty, isNew]);
  // 全局离开守卫：覆盖站内 navigate
  useLeaveGuard(dirty);

  // 页面内返回：有未保存修改时先确认
  const handleLeave = (path: string) => {
    if (!isNew && dirty) {
      setLeaveTarget(path);
      return;
    }
    navigate(path);
  };

  const save = async () => {
    if (!draft.name.trim()) {
      toast('error', '请填写合集名称');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: draft.name.trim(),
        brief: draft.brief.trim(),
        description: draft.description,
        coverUrl: draft.coverUrl,
        visibility: draft.visibility,
      };
      const saved = isNew ? await api.createPracticeCollection(payload) : await api.updatePracticeCollection(collectionId, payload);
      setCollection(saved);
      const normalized = toDraft(saved);
      setDraft(normalized);
      setSavedDraft(structuredClone(normalized));
      if (isNew) {
        toast('success', '合集已创建，去添加练习吧');
        navigate(`/${superMode ? 'super' : 'admin'}/collections/${saved.id}/edit?tab=practices&fresh=1`, { replace: true });
      } else {
        toast('success', '合集配置已保存');
      }
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Skeleton layout="form" label="正在加载" />;
  if (loadError) return <RequestFailure resource="合集" error={loadError} retry={() => setLoadAttempt(n => n + 1)}
    backHref={`/${superMode ? 'super' : 'admin'}/collections`} backLabel="返回合集列表" />;

  const adminPrefix = superMode ? '/super' : '/admin';
  // 练习配置依赖合集 id：新建未保存 / 编辑尚未加载完成时锁定（对齐练习编辑页）
  const practicesLocked = isNew || !collection;

  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <h2>{isNew ? '新建合集' : collection?.name}</h2>
          <p>{isNew ? '把多个练习打包成一条学习路线。' : '维护合集信息与其中的练习。'}</p>
        </div>
        <Button className="btn-ghost btn-sm" onClick={() => handleLeave(`${adminPrefix}/collections`)}>返回列表</Button>
        <Button className="btn-primary btn-sm" icon={<Save />} disabled={!draft.name.trim() || saving || (!isNew && !dirty)} onClick={() => void save()}>
          {saving ? (isNew ? '创建中' : '保存中') : isNew ? '创建' : dirty ? '保存修改' : '已保存'}
        </Button>
      </div>

      <div className="contest-edit-tabs tabs">
        <button className={tab === 'basic' ? 'active' : ''} onClick={() => setTab('basic')}><Info />基本信息</button>
        <button className={tab === 'practices' ? 'active' : ''} title={practicesLocked ? '创建合集后才能进入' : undefined} onClick={() => setTab('practices')}>
          <ListPlus />练习配置{collection?.practices?.length ? ` · ${collection.practices.length}` : ''}
          {practicesLocked ? <Lock size={12} style={{ opacity: 0.6 }} /> : null}
        </button>
      </div>

      {tab === 'basic' ? (
        <div className="flex col gap-16">
          <Card className="card-pad contest-edit-card">
            <h3>基本信息</h3>
            <div className="edit-form-grid mt-16">
              <label className="form-field"><span className="req">合集名称</span>
                <input className="input" value={draft.name} placeholder="例如：动态规划系统训练" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </label>
              <label className="form-field"><span>一句话简介</span>
                <input className="input" value={draft.brief} placeholder="选填，展示在列表卡片上" onChange={(e) => setDraft({ ...draft, brief: e.target.value })} />
              </label>
              <div className="form-field span-2">
                <span>合集封面</span>
                <CoverPicker value={draft.coverUrl} onChange={(url) => setDraft({ ...draft, coverUrl: url })} toast={toast} />
              </div>
              <div className="form-field span-2">
                <span>可见性</span>
                <div className="segmented">
                  <button type="button" className={draft.visibility === 'public' ? 'active' : ''} onClick={() => setDraft({ ...draft, visibility: 'public' })}>公开</button>
                  <button type="button" className={draft.visibility === 'private' ? 'active' : ''} onClick={() => setDraft({ ...draft, visibility: 'private' })}>私密</button>
                </div>
                <p className="muted t-sm mt-8">合集只是"壳"：公开/私密只控制合集本身对谁可见；其中练习仍按各自可见性独立生效，仅合集统计按当前用户可见练习计算。</p>
              </div>
              <div className="form-field span-2">
                <span>合集说明（Markdown）</span>
                <MarkdownToolbarEditor value={draft.description} onChange={(description) => setDraft({ ...draft, description })} height={160} minHeight={120} maxHeight={320} placeholder="补充学习路线说明、使用建议等，支持 Markdown" toast={toast} />
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {tab === 'practices' ? (
        collection ? (
          <CollectionItemsEditor collection={collection} superMode={superMode} toast={toast} onChange={setCollection} />
        ) : (
          <CreateFirstCard
            title="先创建合集，再配置练习"
            detail="保存基础信息并生成正式合集后，才可挑选练习加入合集、调整顺序。"
            onGoBasic={() => setTab('basic')}
          />
        )
      ) : null}

      <ConfirmDialog
        open={Boolean(leaveTarget)}
        title="有未保存的修改"
        detail="离开后，尚未保存的修改将丢失。"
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

// ── 练习配置（docs/24 §5）：添加（Drawer 选练习）/ 上移下移排序 / 移除，全部即时生效 ──

function CollectionItemsEditor({
  collection, superMode, toast, onChange,
}: {
  collection: PracticeCollection;
  superMode: boolean;
  toast: ToastFn;
  onChange: (collection: PracticeCollection) => void;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [libItems, setLibItems] = useState<PracticeListItem[]>([]);
  const [libTotal, setLibTotal] = useState(0);
  const [libPage, setLibPage] = useState(1);
  const [libKeyword, setLibKeyword] = useState('');
  const [working, setWorking] = useState<string | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const PAGE_SIZE = 8;

  const library = useListRequest();
  const loadLibrary = () => {
    const query = superMode
      ? { scope: 'manage' as const, keyword: libKeyword || undefined, pageNo: libPage, pageSize: PAGE_SIZE }
      : { owner: 'mine' as const, keyword: libKeyword || undefined, pageNo: libPage, pageSize: PAGE_SIZE };
    library.run(() => api.listPractices(query), res => {
      setLibItems(res.items);
      setLibTotal(res.total);
    });
  };
  useEffect(() => { if (drawerOpen) loadLibrary(); }, [drawerOpen, libPage, libKeyword, superMode]);

  const practices = collection.practices ?? [];

  const add = async (practice: PracticeListItem) => {
    if (working) return;
    setWorking(practice.id);
    try {
      const saved = await api.addPracticeCollectionPractices(collection.id, [practice.id]);
      onChange(saved);
      toast('success', `已加入 ${practice.title}`);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(null);
    }
  };

  const remove = async (practice: PracticeListItem) => {
    if (working) return;
    setWorking(practice.id);
    try {
      const saved = await api.removePracticeCollectionPractice(collection.id, practice.id);
      onChange(saved);
      toast('success', `已移除 ${practice.title}`);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(null);
    }
  };

  const move = async (idx: number, dir: -1 | 1) => {
    if (working) return;
    const j = idx + dir;
    if (j < 0 || j >= practices.length) return;
    const next = [...practices];
    [next[idx], next[j]] = [next[j], next[idx]];
    setWorking(practices[idx].id);
    try {
      const saved = await api.reorderPracticeCollectionPractices(collection.id, next.map((p) => p.id));
      onChange(saved);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(null);
    }
  };

  // 拖拽排序：原生 HTML5 DnD，drop 时按目标位置插入并持久化
  const drop = async (target: number) => {
    if (dragIdx === null || working) { setDragIdx(null); setOverIdx(null); return; }
    const from = dragIdx;
    setDragIdx(null);
    setOverIdx(null);
    if (from === target) return;
    const next = [...practices];
    const [moved] = next.splice(from, 1);
    next.splice(target, 0, moved);
    setWorking(moved.id);
    try {
      const saved = await api.reorderPracticeCollectionPractices(collection.id, next.map((p) => p.id));
      onChange(saved);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(null);
    }
  };

  return (
    <div className="flex col gap-16">
      <Card>
        <CardHeader
          title="合集练习"
          icon={<ListPlus style={{ color: 'var(--brand)' }} />}
          action={(
            <>
              <span className="muted t-sm">{practices.length} 个练习</span>
              <Button className="btn-primary btn-sm" icon={<Plus />} onClick={() => setDrawerOpen(true)}>添加练习</Button>
            </>
          )}
        />
        <div className="practice-tbl">
          {practices.length > 0 ? (
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 70 }}>排序</th>
                  <th>练习</th>
                  <th style={{ width: 70 }}>题目</th>
                  <th style={{ width: 90 }}>状态</th>
                  <th style={{ width: 140 }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {practices.map((p, idx) => {
                  const meta = practiceStatusMeta(p.status);
                  return (
                    <tr
                      key={p.id}
                      draggable={!working}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', p.id);
                        setDragIdx(idx);
                      }}
                      onDragOver={(e) => { e.preventDefault(); setOverIdx(idx); }}
                      onDrop={(e) => { e.preventDefault(); void drop(idx); }}
                      onDragEnd={() => { setDragIdx(null); setOverIdx(null); }}
                      className={dragIdx !== null && overIdx === idx && dragIdx !== idx ? 'drag-over' : ''}
                      title={working ? undefined : '拖拽调整排序'}
                    >
                      <td>
                        <div className="row-actions" style={{ justifyContent: 'flex-start' }}>
                          <GripVertical size={14} className="muted" />
                          <span className="mono t-sm muted">{idx + 1}</span>
                        </div>
                      </td>
                      <td>
                        <AppLink className="link-strong" style={{ cursor: 'pointer' }} href={`/practices/${p.id}`}>{p.title}</AppLink>
                        {p.tagline ? <div className="muted t-xs">{p.tagline}</div> : null}
                      </td>
                      <td>{p.problemCount ?? 0}</td>
                      <td><Badge tone={meta.tone}>{meta.label}</Badge></td>
                      <td>
                        <div className="row-actions">
                          <Button className="btn-icon btn-sm btn-ghost" icon={<ChevronUp />} title="上移" disabled={idx === 0 || Boolean(working)} onClick={() => move(idx, -1)} />
                          <Button className="btn-icon btn-sm btn-ghost" icon={<ChevronDown />} title="下移" disabled={idx === practices.length - 1 || Boolean(working)} onClick={() => move(idx, 1)} />
                          <Button className="btn-icon btn-sm btn-ghost" icon={<Trash2 />} title="移除" disabled={Boolean(working)} onClick={() => remove(p)} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <EmptyState title="合集还没有练习" detail="从你的练习中挑选，加入合集。" icon={<ListPlus />} />
          )}
        </div>
      </Card>

      <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="添加练习" half>
        <div className="flex col gap-16 contest-import-drawer">
          <div className="contest-library-head">
            <span className="muted t-sm">{superMode ? '展示全站练习。' : '从你创建的练习中选择，练习可同时加入多个合集。'}</span>
            <div className="sp" />
            <SearchBox value={libKeyword} onChange={setLibKeyword} onSearch={(kw) => { setLibKeyword(kw); setLibPage(1); }} live placeholder="搜索练习…" />
          </div>
          <Card>
            <div className="card-hd">
              <FolderKanban />
              <h3>{superMode ? '全站练习' : '我的练习'}</h3>
              <div className="sp" />
              <span className="muted t-sm">共 {libTotal} 个</span>
            </div>
            {library.failed || library.loading ? <ListPlaceholder resource="练习列表" request={library} layout="list" /> : libItems.length > 0 ? (
              <div className="contest-bank-list contest-library-list mt-16">
                {libItems.map((p) => {
                  const added = practices.some((x) => x.id === p.id);
                  const busy = working === p.id;
                  return (
                    <button key={p.id} className="contest-bank-item contest-library-item" onClick={() => add(p)} disabled={added || Boolean(working)}>
                      <span>
                        <b>{p.title}</b>
                        <small className="mono">{p.problemCount ?? 0} 题 · {p.participants} 人</small>
                      </span>
                      <div className="problem-pill-row">
                        {added ? <Badge tone="gray">已在合集中</Badge> : <Badge tone="gray">{busy ? '添加中' : '加入'}</Badge>}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <EmptyState title="暂无可添加的练习" detail={superMode ? '全站还没有可用的练习。' : '先创建练习，再把它加入合集。'} icon={<SearchX />} />
            )}
          </Card>
          <Pagination
            className="mt-0"
            page={libPage}
            totalPages={Math.max(1, Math.ceil(libTotal / PAGE_SIZE))}
            total={libTotal}
            pageSize={PAGE_SIZE}
            onChange={setLibPage}
          />
        </div>
      </Drawer>
    </div>
  );
}
