import { RequestFailure } from '../../shared/components/RequestFailure';
import { Skeleton, SkeletonBar } from '../../shared/ui/Skeleton';
import { useListRequest } from '../../shared/hooks/useListRequest';
import { ListPlaceholder } from '../../shared/components/ListPlaceholder';
import { BarChart3, CheckCircle2, CircleDot, Clock, Flag, Globe, History, Layers, ListChecks, Lock, Megaphone, MessageSquareText, Play, SearchX, Target, TrendingUp, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { navigate } from '../../shared/lib/router';
import { Badge, Button, Card, EmptyState, Modal, Pagination, RichText, SearchBox, diffName, useSearchKeywordState } from '../../shared/ui';
import { FilterSelect } from '../../shared/components/FilterSelect';
import { FavoriteButton } from '../../shared/components/FavoriteButton';
import { ModeTabs, type PracticeMode } from '../../shared/components/ModeTabs';
import { problemHref } from '../problems/utils/routing';
import { formatContestPeriod } from '../contests/utils/contest';
import { PracticeAnnouncementsTab } from './components/PracticeAnnouncementsTab';
import { PracticeClarificationsTab } from './components/PracticeClarificationsTab';
import { PracticeStandingsTab } from './components/PracticeStandingsTab';
import { PracticeSubmissionsTab } from './components/PracticeSubmissionsTab';
import { PracticeOverview } from './components/PracticeOverview';
import { PracticeProblemsTab } from './components/PracticeProblemsTab';
import type { ContestAnnouncement, ContestClarification, Practice, PracticeListItem, PracticeStanding, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;
type ListFilter = 'all' | 'mine' | 'favorite';
type DetailTab = 'overview' | 'problems' | 'standing' | 'submissions' | 'announcements' | 'clarifications';

const GUEST_USER: User = {
  id: '__guest__',
  username: 'guest',
  realName: '游客',
  avatarText: '游',
  email: '',
  role: 'user',
  roles: [],
  status: 'active',
  rating: 0,
  solved: 0,
  submissions: 0,
};

export function practiceStatusMeta(status: PracticeListItem['status']) {
  switch (status) {
    case 'open': return { label: '开放中', tone: 'ac' as const };
    case 'waiting': return { label: '未开放', tone: 'brand' as const };
    case 'ended': return { label: '已关闭', tone: 'gray' as const };
    default: return { label: '已归档', tone: 'gray' as const };
  }
}

function StatusBadge({ status }: { status: PracticeListItem['status'] }) {
  const meta = practiceStatusMeta(status);
  return <Badge tone={meta.tone}>{status === 'open' ? <CircleDot /> : status === 'waiting' ? <Clock /> : <Flag />}{meta.label}</Badge>;
}

function detailTabFromLocation(): DetailTab {
  const requested = new URLSearchParams(window.location.search).get('tab');
  return requested === 'overview' || requested === 'problems' || requested === 'standing' || requested === 'submissions' || requested === 'announcements' || requested === 'clarifications'
    ? requested
    : 'overview';
}

/** 练习列表（docs/23 §6.2）：全部 / 我的练习 / 已收藏 + 搜索 + 难度筛选 + 进度条。 */
export function PracticeListPage({ user, toast }: { user: User | null; toast: ToastFn }) {
  const [practices, setPractices] = useState<PracticeListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [filter, setFilter] = useState<ListFilter>('all');
  const [difficulty, setDifficulty] = useState<'all' | 'easy' | 'mid' | 'hard'>('all');
  const [progressFilter, setProgressFilter] = useState<'all' | 'ongoing' | 'done'>('all');
  const [collectionTotal, setCollectionTotal] = useState<number | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(12);
  const { inputValue: keywordInput, keyword, setInputValue: setKeywordInput, commitKeyword } = useSearchKeywordState();
  const loggedIn = Boolean(user && user.id !== '__guest__');

  useEffect(() => { setPage(1); }, [filter, keyword, difficulty, progressFilter]);

  // 合集 tab 计数（docs/24：轻量只取 total）
  useEffect(() => {
    api.listPracticeCollections({ pageNo: 1, pageSize: 1 })
      .then((res) => setCollectionTotal(res.total))
      .catch(() => setCollectionTotal(undefined));
  }, [user?.id]);

  const filtering = Boolean(keyword) || filter !== 'all' || difficulty !== 'all' || progressFilter !== 'all';
  const clearFilters = () => {
    setKeywordInput('');
    commitKeyword('');
    setFilter('all');
    setDifficulty('all');
    setProgressFilter('all');
    setPage(1);
  };
  const request = useListRequest();
  useEffect(() => {
    request.run(() => api.listPractices({
      status: filter === 'all' ? 'all' : undefined,
      participated: filter === 'mine' ? true : undefined,
      favorited: filter === 'favorite' ? true : undefined,
      keyword: keyword || undefined,
      difficulty: difficulty !== 'all' ? difficulty : undefined,
      pageNo: page,
      pageSize,
    }), (res) => {
      setPractices(res.items);
      setTotal(res.total);
    });
  }, [user?.id, filter, keyword, difficulty, page]);

  const visiblePractices = (() => {
    const rows = practices.filter((p) => {
      if (!loggedIn || progressFilter === 'all') return true;
      const totalCount = (p.total ?? 0) || (p.problemCount ?? 0);
      const solved = p.solved ?? 0;
      if (progressFilter === 'done') return totalCount > 0 && solved >= totalCount;
      return solved < totalCount; // ongoing
    });
    // 全部视图下：进行中（未做完）置顶，已完成靠后
    if (progressFilter === 'all') {
      rows.sort((a, b) => {
        const total = (p: PracticeListItem) => (p.total ?? 0) || (p.problemCount ?? 0);
        const done = (p: PracticeListItem) => total(p) > 0 && (p.solved ?? 0) >= total(p);
        return Number(done(a)) - Number(done(b));
      });
    }
    return rows;
  })();

  return (
    <div>
      <div className="page-head filter-in-head">
        <div>
          <h2>练习</h2>
          <p>{request.loading && !total ? <SkeletonBar width="75%" /> : request.failed ? null : <>共 {total} 个练习 · 无时间限制，按通过题数查看练习进度</>}</p>
        </div>
        <div className="sp" />
        <div className="segmented tab-hscroll">
          {([['all', '全部'], ...(loggedIn ? [['mine', '我的练习'] as [ListFilter, string]] : [])] as Array<[ListFilter, string]>).map(([key, label]) => (
            <button key={key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="mode-head">
        <ModeTabs
          mode="practices"
          practiceCount={total}
          collectionCount={collectionTotal}
          onChange={(m: PracticeMode) => navigate(m === 'practices' ? '/practices' : '/collections')}
        />
        <div className="sp" />
        <SearchBox value={keywordInput} onChange={setKeywordInput} onSearch={(kw) => { commitKeyword(kw); setPage(1); }} live placeholder="搜索练习…" />
        <FilterSelect
          icon={<Layers />}
          label="难度"
          value={difficulty}
          onChange={(v) => setDifficulty(v as 'all' | 'easy' | 'mid' | 'hard')}
          options={[
            { value: 'all', label: '全部难度' },
            { value: 'easy', label: '简单' },
            { value: 'mid', label: '中等' },
            { value: 'hard', label: '困难' },
          ]}
        />
        {loggedIn ? (
          <FilterSelect
            icon={<CheckCircle2 />}
            label="进度"
            value={progressFilter}
            onChange={(v) => setProgressFilter(v as 'all' | 'ongoing' | 'done')}
            options={[
              { value: 'all', label: '全部进度' },
              { value: 'ongoing', label: '进行中' },
              { value: 'done', label: '已完成' },
            ]}
          />
        ) : null}
      </div>

      <div className="clist practice-list">
        {visiblePractices.map((p) => {
          const solved = p.solved ?? 0;
          // total 后端未提交练习时返回 0，回退到 problemCount 保证环显示（已登录未加入按 0 进度显示）
          const totalCount = (p.total ?? 0) || (p.problemCount ?? 0);
          const percent = totalCount ? Math.round((solved * 100) / totalCount) : 0;
          return (
            <div key={p.id} className="card practice-row" onClick={() => navigate(`/practices/${p.id}`)}>
              <div className="pr-main">
                <div className="pr-top">
                  <h3 className="pr-title">{p.title}</h3>
                  <StatusBadge status={p.status} />
                  {p.difficultyHint?.level ? (
                    <span className={`diff-chip ${p.difficultyHint.level === 1 ? 'easy' : p.difficultyHint.level === 2 ? 'mid' : 'hard'}`}>
                      {p.difficultyHint.text || diffName(p.difficultyHint.level === 1 ? 'easy' : p.difficultyHint.level === 2 ? 'mid' : 'hard')}
                    </span>
                  ) : null}
                  {loggedIn ? (
                    solved >= totalCount && solved > 0
                      ? <span className="pr-prog-tag done">已完成</span>
                      : solved > 0
                        ? <span className="pr-prog-tag">进行中 {percent}%</span>
                        : <span className="pr-prog-tag todo">未做题</span>
                  ) : null}
                </div>
                {p.tagline ? <p className="pr-desc">{p.tagline}</p> : null}
                <div className="pr-meta">
                  <span className="pr-meta-item"><ListChecks />{p.problemCount ?? 0} 题</span>
                  <span className="pr-meta-item"><Users />{p.participants} 人练习</span>
                  {p.startAt && p.endAt ? <span className="pr-meta-item"><Clock />{formatContestPeriod(p.startAt, p.endAt)}</span> : null}
                  {p.creatorName ? <span className="pr-meta-item">创建者 {p.creatorName}</span> : null}
                </div>
              </div>
                <div className="pr-side">
                {loggedIn ? (
                  <div className="pr-progress">
                    <div className="pr-progress-ring" style={{ ['--p' as never]: `${percent}%` }}>
                      <span>{percent}%</span>
                    </div>
                    {p.joined === false
                      ? <span className={`pr-join-tag${p.canManage ? ' mgr' : ''}`} title={p.canManage ? '你是该练习的管理员，提交将作为验题，不计入进度榜' : undefined}>{p.canManage ? '验题模式' : '未参加'}</span>
                      : <span className="muted t-xs">已做 {solved}/{totalCount}</span>}
                  </div>
                ) : null}
                <div className="pr-actions">
                  <FavoriteButton type="practice" targetId={p.id} favorited={Boolean(p.favorited)} toast={toast} />
                  <Button className="btn-primary btn-sm" icon={<Play />} onClick={(e) => { e.stopPropagation(); navigate(`/practices/${p.id}`); }}>进入</Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {request.failed || (request.loading && !visiblePractices.length) ? (
        <ListPlaceholder request={request} layout="list" />
      ) : !visiblePractices.length ? (
        <EmptyState
          title={!keyword && difficulty === 'all' && progressFilter === 'all' && filter === 'mine' ? '你还没有开始练习' : filtering ? '没有符合条件的练习' : '暂无练习'}
          detail={filtering ? '试试其他关键词或清除筛选条件。' : '可以先到题库挑选题目练习。'}
          icon={filtering ? <SearchX /> : <Target />}
          action={filtering && <Button className="btn-soft btn-sm" onClick={clearFilters}>清除筛选</Button>}
        />
      ) : null}
      <Pagination page={page} totalPages={Math.max(1, Math.ceil(total / pageSize))} total={total} pageSize={pageSize} onChange={setPage} />
    </div>
  );
}

/** 练习详情（docs/23 §6.3）：Hero 进度 + Tab（题目/排行榜/提交记录/公告/讨论）。 */
export function PracticeDetailPage({ user, toast, practiceId }: { user: User | null; toast: ToastFn; practiceId: string }) {
  const [practice, setPractice] = useState<Practice | null>(null);
  const detail = useListRequest(true);
  const [tab, setTab] = useState<DetailTab>(detailTabFromLocation);
  const [announcements, setAnnouncements] = useState<ContestAnnouncement[]>([]);
  const [clarifications, setClarifications] = useState<ContestClarification[]>([]);
  const [standing, setStanding] = useState<PracticeStanding | null>(null);
  const [submissionRows, setSubmissionRows] = useState<Array<Record<string, unknown>>>([]);
  const [submissionTotal, setSubmissionTotal] = useState(0);
  const [submissionPage, setSubmissionPage] = useState(1);
  const [submissionScope, setSubmissionScope] = useState<'official' | 'admin_test'>('official');
  const [submissionFilter, setSubmissionFilter] = useState<{ problemId?: string; verdict?: string }>({});
  const [entering, setEntering] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinPassword, setJoinPassword] = useState('');
  const [pendingProblemId, setPendingProblemId] = useState<string | null>(null);
  const loggedIn = Boolean(user && user.id !== '__guest__');

  const standingsRequest = useListRequest(true);
  const submissionsRequest = useListRequest();
  const announcementsRequest = useListRequest(true);
  const clarificationsRequest = useListRequest(true);
  const refreshStandings = () => standingsRequest.run(() => api.getPracticeStandings(practiceId), setStanding);
  const refreshSubmissions = () => {
    submissionsRequest.run(() => api.listPracticeSubmissions(practiceId, {
      pageNo: submissionPage, pageSize: 20, scope: submissionScope,
      problemId: submissionFilter.problemId, verdict: submissionFilter.verdict,
    }), res => {
      setSubmissionRows(res.items as Array<Record<string, unknown>>);
      setSubmissionTotal(res.total);
    });
  };
  const refreshAnnouncements = () => {
    announcementsRequest.run(() => api.listPracticeAnnouncements(practiceId), setAnnouncements);
  };
  const refreshClarifications = () => {
    // 答疑开关关闭时前端不请求（避免 403）；管理员/超管可预览但开关关闭时详情页不渲染该 tab
    clarificationsRequest.run(() => api.listPracticeClarifications(practiceId), setClarifications);
  };

  const loadPractice = () => {
    detail.run(() => api.getPractice(practiceId), p => {
      setPractice(p);
      if (loggedIn) {
        refreshAnnouncements();
        if (p.clarificationEnabled) refreshClarifications();
      }
    });
  };

  const handleEnter = (problemId?: string) => {
    if (!loggedIn) { navigate('/login'); return; }
    setEntering(true);
    api.enterPractice(practiceId, { password: practice?.passwordRequired ? joinPassword : undefined })
      .then((p) => {
        setPractice(p);
        setJoinOpen(false);
        setJoinPassword('');
        if (problemId) navigate(problemHref('practice', problemId, practiceId));
      })
      .catch((e) => toast('error', e instanceof Error ? e.message : '参加失败'))
      .finally(() => setEntering(false));
  };

  const openProblemGuarded = (problemId: string) => {
    // 管理员无需参加即可进入做题页（验题提交）；普通用户未加入时先弹确认加入
    const canManage = Boolean(practice?.access?.canManage);
    const needJoin = loggedIn && practice && practice.joined === false && practice.visibility !== 'private' && !canManage;
    if (needJoin) { setPendingProblemId(problemId); setJoinOpen(true); return; }
    navigate(problemHref('practice', problemId, practiceId));
  };

  // 对齐比赛：点击 tab 时刷新对应数据（standings/submissions 由 useEffect 随 tab 变化加载）
  const activateTab = (nextTab: DetailTab) => {
    setTab(nextTab);
    if (nextTab === 'announcements') refreshAnnouncements();
    if (nextTab === 'clarifications') refreshClarifications();
  };

  useEffect(() => {
    loadPractice();
    // 对齐比赛：窗口重新聚焦 / 从解题页（验题）返回时刷新题目状态与进度
    const onVisible = () => { if (document.visibilityState === 'visible') loadPractice(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practiceId]);

  // 对齐比赛 ContestDetailPage：20s 轮询刷新进度/榜单/提交记录/公告/答疑（轮询失败不触发 404）
  useEffect(() => {
    if (detail.failed) return;
    const timer = window.setInterval(() => {
      detail.run(() => api.getPractice(practiceId), setPractice);
      if (tab === 'announcements') refreshAnnouncements();
      if (tab === 'clarifications') refreshClarifications();
      if (tab === 'standing' && loggedIn) {
        refreshStandings();
      }
      if (tab === 'submissions' && loggedIn) {
        refreshSubmissions();
      }
    }, 20000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practiceId, tab, loggedIn, submissionPage, submissionScope, submissionFilter, detail.failed]);

  useEffect(() => {
    if (tab !== 'standing' || !loggedIn || !practice) return;
    refreshStandings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, practiceId, loggedIn, practice]);

  useEffect(() => {
    if (tab !== 'submissions' || !loggedIn || !practice) return;
    refreshSubmissions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, practiceId, loggedIn, practice, submissionPage, submissionScope, submissionFilter]);

  useEffect(() => { setSubmissionPage(1); }, [submissionScope, submissionFilter]);

  const canManage = Boolean(practice?.access?.canManage);

  // 非管理员且开关关闭时，隐藏的 tab 不允许停留（管理员始终可见，可预览）
  useEffect(() => {
    if (!practice) return;
    if (!canManage && tab === 'standing' && !practice.showLeaderboard) setTab('overview');
    else if (!canManage && tab === 'submissions' && !practice.showSubmissions) setTab('overview');
    else if (tab === 'clarifications' && !(practice.clarificationEnabled && loggedIn)) setTab('overview');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practice, tab, canManage, loggedIn]);

  if (detail.failed) return <RequestFailure resource="练习" error={detail.error} retry={loadPractice} backHref="/practices" backLabel="返回练习列表" />;
  if (detail.loading || !practice) return <Skeleton layout="detail" label="正在加载" />;

  const statusMeta = practiceStatusMeta(practice.status);
  const firstProblem = practice.problems?.[0];
  const problems = practice.problems ?? [];
  const totalCount = practice.problemCount ?? problems.length ?? 0;
  const myPercent = totalCount ? Math.round(((practice.solved ?? 0) * 100) / totalCount) : 0;
  const anonymous = !loggedIn;
  const showLeaderboard = Boolean(practice.showLeaderboard) || canManage;
  const showSubmissions = Boolean(practice.showSubmissions) || canManage;
  const probLabels: Record<string, string> = {};
  problems.forEach((p) => { probLabels[p.problemId.replace(/^P/i, '')] = p.label; });
  const problemLabels = problems.map((p) => p.label);

  const tabBar = (
    <div className="tabs mt-16 tab-hscroll">
      <button className={`tab ${tab === 'overview' ? 'active' : ''}`} onClick={() => activateTab('overview')}><BarChart3 />总览</button>
      <button className={`tab ${tab === 'problems' ? 'active' : ''}`} onClick={() => activateTab('problems')}><ListChecks />题目</button>
      {showLeaderboard ? <button className={`tab ${tab === 'standing' ? 'active' : ''}`} onClick={() => activateTab('standing')}><TrendingUp />进度</button> : null}
      {showSubmissions ? <button className={`tab ${tab === 'submissions' ? 'active' : ''}`} onClick={() => activateTab('submissions')}><History />提交记录</button> : null}
      <button className={`tab ${tab === 'announcements' ? 'active' : ''}`} onClick={() => activateTab('announcements')}><Megaphone />公告{!announcementsRequest.failed && announcements.length ? ` · ${announcements.length}` : ''}</button>
      {practice.clarificationEnabled && loggedIn ? <button className={`tab ${tab === 'clarifications' ? 'active' : ''}`} onClick={() => activateTab('clarifications')}><MessageSquareText />答疑{!clarificationsRequest.failed && clarifications.length ? ` · ${clarifications.length}` : ''}</button> : null}
    </div>
  );

  return (
    <div>
      <div className="course-hero">
        <div className="hero-main">
          <div className="flex items-center gap-8 wrap">
            <Badge tone="info">{practice.visibility === 'public' ? <Globe /> : <Lock />}{practice.visibility === 'public' ? '公开练习' : practice.visibility === 'password' ? '口令练习' : '私有练习'}</Badge>
            <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
            {practice.difficultyHint ? (
              <span className={`diff-chip ${practice.difficultyHint.level === 1 ? 'easy' : practice.difficultyHint.level === 2 ? 'mid' : 'hard'}`}>
                {practice.difficultyHint.text || diffName(practice.difficultyHint.level === 1 ? 'easy' : practice.difficultyHint.level === 2 ? 'mid' : 'hard')}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-8 wrap">
            <h1>{practice.title}</h1>
            <FavoriteButton type="practice" targetId={practice.id} favorited={Boolean(practice.favorited)} toast={toast} size={17} />
          </div>
          {practice.tagline ? <p className="muted">{practice.tagline}</p> : null}
          <p className="muted">{practice.problemCount ?? practice.problems?.length ?? 0} 题{practice.difficultyHint?.text ? ` · ${practice.difficultyHint.text}` : ''}{practice.startAt && practice.endAt ? ` · ${formatContestPeriod(practice.startAt, practice.endAt)}` : ''}</p>
          <div className="hero-actions">
            {firstProblem ? (
              loggedIn && practice.joined === false && practice.visibility !== 'private' && !canManage ? (
                <Button
                  className="btn-primary"
                  icon={<Play />}
                  disabled={entering}
                  onClick={() => {
                    // 口令练习：先弹框输入口令（对齐比赛）；非口令直接参加
                    if (practice.passwordRequired) { setPendingProblemId(firstProblem.problemId); setJoinOpen(true); }
                    else handleEnter(firstProblem.problemId);
                  }}
                >
                  {entering ? '参加中…' : practice.passwordRequired ? '输入口令参加' : '参加练习'}
                </Button>
              ) : !anonymous ? (
                <Button className="btn-primary" icon={<Play />} onClick={() => navigate(problemHref('practice', firstProblem.problemId, practice.id))}>
                  {practice.solved ? '继续练习' : '开始练习'}
                </Button>
              ) : null
            ) : null}
          </div>
        </div>
        <div className="hero-stats">
          <div className="stat">
            <div className="top"><span className="ico"><CheckCircle2 /></span>我的进度</div>
            <div className="num">{practice.solved ?? 0}<small>/{totalCount}</small></div>
            <span className="muted t-sm">{totalCount ? `${myPercent}% 完成` : '暂无题目'}</span>
          </div>
          <div className="stat">
            <div className="top"><span className="ico c"><ListChecks /></span>题目</div>
            <div className="num">{totalCount}</div>
            <span className="muted t-sm">全部题单</span>
          </div>
          <div className="stat">
            <div className="top"><span className="ico"><Users /></span>练习人数</div>
            <div className="num">{practice.participants}</div>
            <span className="muted t-sm">参与练习</span>
          </div>
        </div>
      </div>

      {tabBar}

      {tab === 'overview' ? (
        <PracticeOverview practice={practice} loggedIn={loggedIn} />
      ) : null}

      {tab === 'problems' ? (
        practice.access?.canViewProblems ? (
          <PracticeProblemsTab
            practice={practice}
            problems={practice.problems ?? []}
            effectiveAccess={practice.access}
            onOpenProblem={openProblemGuarded}
          />
        ) : (
          <Card className="card-pad mt-16"><div className="muted">{practice.access?.reason || '当前不可查看题目'}</div></Card>
        )
      ) : null}

      {tab === 'standing' ? (
        anonymous ? <EmptyState title="登录后查看进度" detail="练习进度需要登录后查看。" icon={<TrendingUp />} />
          : showLeaderboard && (standingsRequest.failed || standingsRequest.loading) ? <ListPlaceholder resource="练习进度" request={standingsRequest} layout="table" />
          : showLeaderboard ? <PracticeStandingsTab standing={standing ?? { practiceId, rows: [], labels: [] }} showMine={Boolean(user && user.id !== '__guest__')} />
            : <EmptyState title="进度未开启" detail="管理员关闭了本练习的进度展示。" icon={<TrendingUp />} />
      ) : null}

      {tab === 'submissions' ? (
        anonymous ? <EmptyState title="登录后查看提交记录" detail="练习提交记录需要登录后查看。" icon={<History />} />
          : showSubmissions && (submissionsRequest.failed || (submissionsRequest.loading && !submissionRows.length)) ? <ListPlaceholder resource="提交记录" request={submissionsRequest} layout="table" />
          : showSubmissions ? (
            <PracticeSubmissionsTab
              practiceId={practice.id}
              rows={submissionRows}
              probLabels={probLabels}
              total={submissionTotal}
              pageNo={submissionPage}
              pageSize={20}
              scope={submissionScope}
              canManage={canManage}
              onPageChange={setSubmissionPage}
              onFilterChange={(f) => setSubmissionFilter({ problemId: f.problemId, verdict: f.verdict })}
              onScopeChange={(scope) => setSubmissionScope(scope)}
            />
          ) : <EmptyState title="提交记录未开放" detail="管理员关闭了本练习提交记录。" icon={<History />} />
      ) : null}

      {tab === 'announcements' ? (
        loggedIn && (announcementsRequest.loading || announcementsRequest.failed) ? <ListPlaceholder resource="公告" request={announcementsRequest} layout="list" /> :
        <PracticeAnnouncementsTab practice={practice} announcements={announcements} user={user ?? GUEST_USER} toast={toast} onChange={setAnnouncements} />
      ) : null}

      {tab === 'clarifications' ? (
        loggedIn && practice.clarificationEnabled && (clarificationsRequest.loading || clarificationsRequest.failed) ? <ListPlaceholder resource="答疑" request={clarificationsRequest} layout="list" /> :
        loggedIn ? (
          <div style={{ marginTop: '16px' }}>
            <PracticeClarificationsTab
              practice={practice}
              problemLabels={problemLabels}
              items={clarifications}
              user={user ?? GUEST_USER}
              toast={toast}
              onChange={setClarifications}
              onPromoted={refreshAnnouncements}
            />
          </div>
        ) : <EmptyState title="登录后参与讨论" detail="练习讨论区需要登录后参与。" icon={<MessageSquareText />} />
      ) : null}

      <Modal
        title={practice?.passwordRequired ? '参加练习 · 口令' : '参加练习'}
        open={joinOpen}
        onClose={() => { setJoinOpen(false); setJoinPassword(''); }}
        footer={(
          <>
            <Button className="btn-ghost" onClick={() => {
              setJoinOpen(false);
              setJoinPassword('');
              // 稍后再说：关闭确认框，仍可进入题目看题（提交时才要求已参加）
              if (pendingProblemId) navigate(problemHref('practice', pendingProblemId, practiceId));
            }}>稍后再说</Button>
            <Button className="btn-primary" disabled={entering} onClick={() => handleEnter(pendingProblemId ?? undefined)}>{entering ? '参加中…' : '确认参加'}</Button>
          </>
        )}
      >
        <p className="muted" style={{ lineHeight: 1.7, marginBottom: 12 }}>
          {practice?.passwordRequired
            ? '该练习设置了口令，输入口令后可参加。参加后会计入练习人数并保存你的做题进度。'
            : '参加后会计入练习人数并保存你的做题进度。确认参加即可开始练习。'}
        </p>
        {practice?.passwordRequired ? (
          <input
            className="input"
            type="password"
            value={joinPassword}
            autoFocus
            placeholder="请输入练习口令"
            onChange={(e) => setJoinPassword(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleEnter(pendingProblemId ?? undefined); }}
          />
        ) : null}
      </Modal>
    </div>
  );
}
