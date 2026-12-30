import { Skeleton, SkeletonBar } from '../../../shared/ui/Skeleton';
import { useListRequest } from '../../../shared/hooks/useListRequest';
import { ListPlaceholder } from '../../../shared/components/ListPlaceholder';
import { BookOpen, Check, CheckCircle2, CircleDot, Clock, FolderKanban, Globe, ListChecks, Lock, Play, SearchX, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../../shared/api';
import { navigate } from '../../../shared/lib/router';
import { Badge, Button, EmptyState, Modal, Pagination, RichText, SearchBox, useSearchKeywordState } from '../../../shared/ui';
import { ModeTabs, type PracticeMode } from '../../../shared/components/ModeTabs';
import { FavoriteButton } from '../../../shared/components/FavoriteButton';
import { ResourceNotFound } from '../../../shared/components/ResourceNotFound';
import type { PracticeCollection, PracticeCollectionListItem, PracticeListItem, User } from '../../../shared/types';
import { practiceStatusMeta } from '../pages';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 合集卡片（docs/24 §7.2）：课程卡片骨架 + 完成度进度条 + 聚合统计 */
function CollectionCard({ item, loggedIn, toast, onClick }: { item: PracticeCollectionListItem; loggedIn: boolean; toast: ToastFn; onClick: () => void }) {
  const totalCount = (item.total ?? 0) || item.problemCount;
  const percent = totalCount ? Math.round(((item.solved ?? 0) * 100) / totalCount) : 0;
  const done = totalCount > 0 && (item.solved ?? 0) >= totalCount;
  return (
    <button type="button" className="collection-card" onClick={onClick} style={{ textAlign: 'left', cursor: 'pointer' }}>
      {item.coverUrl ? (
        <img className="cc-cover" src={item.coverUrl} alt={item.name} loading="lazy" />
      ) : (
        <div className="cc-cover placeholder">
          <span className="ph-dot" aria-hidden="true" />
          <span className="ph-text">{item.name || '未命名合集'}</span>
        </div>
      )}
      <div className="cc-body">
        <div className="cc-title-row"><span className="bar" /><h3>{item.name}</h3><span className="sp" /><FavoriteButton type="practice_collection" targetId={item.id} favorited={Boolean(item.favorited)} toast={toast} /></div>
        <p className="cc-desc">{item.brief || '暂无简介'}</p>
        {loggedIn ? (
          <div className="cc-progress">
            <div className="cc-progress-hd"><span>我的完成度</span><span className={done ? 'done' : ''}>{done ? '已完成' : `${percent}%`}</span></div>
            <div className="cc-bar"><div className="cc-bar-fill" style={{ width: `${percent}%` }} /></div>
          </div>
        ) : null}
        <div className="cc-foot">
          <span className="cc-meta">{item.practiceCount} 个练习 · {item.problemCount} 题</span>
          <span className="sp" />
          {loggedIn ? <span className="cc-solved">{totalCount > 0 ? `已解 ${item.solved ?? 0}/${totalCount}` : '暂无题目'}</span> : null}
          <span className="cc-users"><Users size={13} />{item.participants} 人练习</span>
        </div>
      </div>
    </button>
  );
}

/** 用户端合集列表（docs/24 §7.2）：卡片 tab + 仅搜索/分页 + 合集卡片网格 */
export function PracticeCollectionListPage({ user, toast }: { user: User | null; toast: ToastFn }) {
  const [items, setItems] = useState<PracticeCollectionListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [practiceTotal, setPracticeTotal] = useState<number | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(12);
  const { inputValue: keywordInput, keyword, setInputValue: setKeywordInput, commitKeyword } = useSearchKeywordState();
  const loggedIn = Boolean(user && user.id !== '__guest__');

  useEffect(() => { setPage(1); }, [keyword]);

  const filtering = Boolean(keyword);
  const clearFilters = () => {
    setKeywordInput('');
    commitKeyword('');
    setPage(1);
  };
  const request = useListRequest();
  useEffect(() => {
    request.run(() => api.listPracticeCollections({ keyword: keyword || undefined, pageNo: page, pageSize }), (res) => { setItems(res.items); setTotal(res.total); });
  }, [user?.id, keyword, page]);

  // 练习 tab 计数（轻量：只取 total）
  useEffect(() => {
    api.listPractices({ status: 'all', pageNo: 1, pageSize: 1 })
      .then((res) => setPracticeTotal(res.total))
      .catch(() => setPracticeTotal(undefined));
  }, [user?.id]);

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>练习</h2>
          <p>{request.loading && !total ? <SkeletonBar width="75%" /> : request.failed ? null : <>共 {total} 个合集 · 按合集整理刷题路线，一览整体进度</>}</p>
        </div>
      </div>

      <div className="mode-head">
        <ModeTabs
          mode="collections"
          practiceCount={practiceTotal}
          collectionCount={total}
          onChange={(m: PracticeMode) => navigate(m === 'practices' ? '/practices' : '/collections')}
        />
        <div className="sp" />
        <SearchBox value={keywordInput} onChange={setKeywordInput} onSearch={(kw) => { commitKeyword(kw); setPage(1); }} live placeholder="搜索合集…" />
      </div>

      <div className="collection-grid">
        {items.map((c) => (
          <CollectionCard key={c.id} item={c} loggedIn={loggedIn} toast={toast} onClick={() => navigate(`/collections/${c.id}`)} />
        ))}
      </div>

      {request.failed || (request.loading && !items.length) ? (
        <ListPlaceholder request={request} layout="cards" />
      ) : !items.length ? (
        <EmptyState
          title={filtering ? '没有符合条件的合集' : '暂无合集'}
          detail={filtering ? '试试其他关键词或清除筛选条件。' : '新合集发布后会显示在这里。'}
          icon={filtering ? <SearchX /> : <FolderKanban />}
          action={filtering && <Button className="btn-soft btn-sm" onClick={clearFilters}>清除筛选</Button>}
        />
      ) : null}

      <Pagination page={page} totalPages={Math.max(1, Math.ceil(total / pageSize))} total={total} pageSize={pageSize} onChange={setPage} />
    </div>
  );
}

/** 详情页练习行（docs/24 §7.4 时间线版）：左节点列（完成态圆点）+ 右练习卡（复用 practice-row 信息/进度环） */
function CollectionPracticeRow({ p, index, last, loggedIn, toast }: { p: PracticeListItem; index: number; last: boolean; loggedIn: boolean; toast: ToastFn }) {
  const meta = practiceStatusMeta(p.status);
  const totalCount = (p.total ?? 0) || (p.problemCount ?? 0);
  const percent = totalCount ? Math.round(((p.solved ?? 0) * 100) / totalCount) : 0;
  const solved = p.solved ?? 0;
  const done = loggedIn && totalCount > 0 && solved >= totalCount && solved > 0;
  const started = loggedIn && solved > 0;
  return (
    <div className="tl-item">
      <div className={`tl-node${done ? ' done' : started ? ' active' : ''}`}>
        {index > 0 ? <span className="tl-line top" /> : <span className="tl-gap" />}
        <span className="tl-dot">{done ? <Check size={14} strokeWidth={3} /> : index + 1}</span>
        {!last ? <span className="tl-line bottom" /> : null}
      </div>
      <div className="tl-card" onClick={() => navigate(`/practices/${p.id}`)}>
        <div className="pr-main">
          <div className="pr-top">
            <h3 className="pr-title">{p.title}</h3>
            <Badge tone={meta.tone}>{p.status === 'open' ? <CircleDot /> : p.status === 'waiting' ? <Clock /> : null}{meta.label}</Badge>
            {p.difficultyHint?.level ? (
              <span className={`diff-chip ${p.difficultyHint.level === 1 ? 'easy' : p.difficultyHint.level === 2 ? 'mid' : 'hard'}`}>
                {p.difficultyHint.text || (p.difficultyHint.level === 1 ? '简单' : p.difficultyHint.level === 2 ? '中等' : '困难')}
              </span>
            ) : null}
            {loggedIn ? (
              done
                ? <span className="pr-prog-tag done">已完成</span>
                : started
                  ? <span className="pr-prog-tag">进行中 {percent}%</span>
                  : <span className="pr-prog-tag todo">未做题</span>
            ) : null}
          </div>
          {p.tagline ? <p className="pr-desc">{p.tagline}</p> : null}
          <div className="pr-meta">
            <span className="pr-meta-item"><ListChecks />{p.problemCount ?? 0} 题</span>
            <span className="pr-meta-item"><Users />{p.participants} 人练习</span>
            {p.creatorName ? <span className="pr-meta-item">创建者 {p.creatorName}</span> : null}
          </div>
        </div>
        <div className="pr-side">
          {loggedIn ? (
            <div className="pr-progress">
              <div className="pr-progress-ring" style={{ ['--p' as never]: `${percent}%` }}>
                <span>{percent}%</span>
              </div>
              <span className="muted t-xs">已做 {p.solved ?? 0}/{totalCount}</span>
            </div>
          ) : null}
          <div className="pr-actions">
            <FavoriteButton type="practice" targetId={p.id} favorited={Boolean(p.favorited)} toast={toast} />
            <Button className="btn-primary btn-sm" icon={<Play />} onClick={(e) => { e.stopPropagation(); navigate(`/practices/${p.id}`); }}>进入</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 用户端合集详情（docs/24 §7.4）：banner hero + 统计条 + 练习卡片列表 */
export function PracticeCollectionDetailPage({ user, toast, collectionId }: { user: User | null; toast: ToastFn; collectionId: string }) {
  const [collection, setCollection] = useState<PracticeCollection | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const loggedIn = Boolean(user && user.id !== '__guest__');

  useEffect(() => {
    api.getPracticeCollection(collectionId)
      .then(setCollection)
      .catch(() => setNotFound(true));
  }, [collectionId]);

  // 完成度刷新：窗口聚焦或定时拉 progress，避免整页重拉（docs/24 P1 轮询项）
  useEffect(() => {
    if (!loggedIn) return;
    let timer: number | undefined;
    const refresh = () => {
      api.getPracticeCollectionProgress(collectionId)
        .then((p) => setCollection((c) => (
          c && (c.solved !== p.solved || (c.total ?? 0) !== p.total)
            ? { ...c, solved: p.solved, total: p.total }
            : c
        )))
        .catch(() => {});
    };
    window.addEventListener('focus', refresh);
    timer = window.setInterval(refresh, 60000);
    return () => {
      window.removeEventListener('focus', refresh);
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [loggedIn, collectionId]);

  if (notFound) return <ResourceNotFound title="合集不存在" detail="合集可能已被删除，或链接不正确。" backHref="/collections" backLabel="返回合集列表" />;
  if (!collection) return <Skeleton layout="detail" label="正在加载" />;

  const totalCount = (collection.total ?? 0) || collection.problemCount;
  const percent = totalCount ? Math.round(((collection.solved ?? 0) * 100) / totalCount) : 0;
  const done = totalCount > 0 && (collection.solved ?? 0) >= totalCount;

  return (
    <div>
      <div className="course-hero collection-hero">
        {collection.coverUrl ? (
          <img className="hero-cover" src={collection.coverUrl} alt={collection.name} loading="lazy" />
        ) : (
          <div className="hero-cover hero-cover-empty">
            <span className="ph-dot" aria-hidden="true" />
            <span className="ph-text">{collection.name || '未命名合集'}</span>
          </div>
        )}
        <div className="hero-main">
          <div className="flex items-center gap-8 wrap">
            <Badge tone="info">{collection.visibility === 'public' ? <Globe /> : <Lock />}{collection.visibility === 'public' ? '公开合集' : '私密合集'}</Badge>
          </div>
          <div className="flex items-center gap-8 wrap">
            <h1>{collection.name}</h1>
            <FavoriteButton type="practice_collection" targetId={collection.id} favorited={Boolean(collection.favorited)} toast={toast} size={17} />
          </div>
          {collection.ownerName || (collection.participants ?? 0) > 0 || collection.createdAt ? (
            <p className="muted collection-hero-meta">
              {collection.ownerName ? <span>创建者 {collection.ownerName}</span> : null}
              {(collection.participants ?? 0) > 0 ? <span>{collection.participants} 人练习</span> : null}
              {collection.createdAt ? <span>{collection.createdAt.slice(0, 10)} 创建</span> : null}
            </p>
          ) : null}
          {collection.brief ? <p className="muted">{collection.brief}</p> : null}
          {collection.description ? (
            <div className="hero-actions">
              <Button className="btn-ghost" icon={<BookOpen />} onClick={() => setDetailOpen(true)}>查看详情</Button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="collection-stats">
        <div className="cs-stat">
          <span className="cs-ico"><FolderKanban size={17} /></span>
          <span><i>练习</i><b>{collection.practiceCount}</b></span>
        </div>
        <div className="cs-stat">
          <span className="cs-ico"><ListChecks size={17} /></span>
          <span><i>题目</i><b>{collection.problemCount}</b></span>
        </div>
        <div className="cs-stat">
          <span className="cs-ico on"><CheckCircle2 size={17} /></span>
          <span className="cs-progress-cell">
            <i>我的完成度</i>
            {!loggedIn ? (
              <b className="cs-hint">登录后查看</b>
            ) : totalCount > 0 ? (
              <b>{done ? '已完成' : `${percent}%`}<small> · {collection.solved ?? 0}/{totalCount}</small></b>
            ) : (
              <b className="cs-hint">未做题</b>
            )}
          </span>
          {loggedIn && totalCount > 0 ? (
            <span className="cs-minibar"><span style={{ width: `${percent}%` }} /></span>
          ) : null}
        </div>
      </div>

      <div className="collection-list-head">
        <span>合集练习</span>
        <span className="muted t-sm">按合集编排顺序展示</span>
        <span className="sp" />
        <span className="muted t-sm">共 {collection.practiceCount} 个练习</span>
      </div>

      <div className="collection-timeline">
        {collection.practices.map((p, idx) => (
          <CollectionPracticeRow key={p.id} p={p} index={idx} last={idx === collection.practices.length - 1} loggedIn={loggedIn} toast={toast} />
        ))}
      </div>

      {!collection.practices.length ? (
        <EmptyState title="合集还没有练习" detail="合集是练习的整理容器，添加练习后这里会展示。" icon={<FolderKanban />} />
      ) : null}

      <Modal title={`合集详情 · ${collection.name}`} open={detailOpen} onClose={() => setDetailOpen(false)} wide>
        {collection.description ? (
          <RichText text={collection.description} />
        ) : (
          <p className="muted">创建者暂未填写合集详情。</p>
        )}
      </Modal>
    </div>
  );
}
