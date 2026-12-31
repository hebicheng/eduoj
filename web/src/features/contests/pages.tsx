import { SkeletonBar } from '../../shared/ui/Skeleton';
import { useListRequest } from '../../shared/hooks/useListRequest';
import { ListPlaceholder } from '../../shared/components/ListPlaceholder';
import { AppLink } from '../../shared/ui/AppLink';
import {
  BarChart3,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Eye,
  GraduationCap,
  History,
  Info,
  Layers,
  ListChecks,
  Play,
  Timer,
  Trophy,
  SearchX,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import type { ContestListItem, User } from '../../shared/types';
import { Button, EmptyState, Pagination, SearchBox, useSearchKeywordState } from '../../shared/ui';
import { FavoriteButton } from '../../shared/components/FavoriteButton';
import { FilterSelect } from '../../shared/components/FilterSelect';
import { contestDuration, formatContestPeriod, formatCountdown } from './utils/contest';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

function statusBadge(status: ContestListItem['status']) {
  switch (status) {
    case 'running':
      return <span className="badge live"><Play />进行中</span>;
    case 'waiting':
      return <span className="badge upcoming"><Clock />未开始</span>;
    case 'ended':
      return <span className="badge ended"><Flag />已结束</span>;
    case 'archived':
      return <span className="badge ghost"><Flag />已归档</span>;
    default:
      return <span className="badge ghost"><Info />{status}</span>;
  }
}

const FMT_LABEL: Record<string, string> = { ACM: 'ACM', OI: 'OI' };

export function ContestsPage({ user, toast }: { user: User | null; toast: ToastFn }) {
  // 服务端分页 + 状态/我的筛选 + 搜索（docs/19）：items/total；支持 ?keyword= 从全局搜索进入
  const urlKeyword = (() => {
    const k = new URLSearchParams(window.location.search).get('keyword');
    return k ? decodeURIComponent(k) : '';
  })();
  const [contests, setContests] = useState<ContestListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState('all');
  const [format, setFormat] = useState('all');
  const { inputValue: keywordInput, keyword, setInputValue: setKeywordInput, commitKeyword } = useSearchKeywordState(urlKeyword);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(6);
  // Hero 轮播数据：置顶的比赛（任意状态）+ 进行中的比赛（不受分页/筛选影响）
  const [heroContests, setHeroContests] = useState<ContestListItem[]>([]);

  useEffect(() => {
    Promise.all([
      api.listContests({ status: 'running', pageNo: 1, pageSize: 50 }),
      api.listContests({ status: 'all', pageNo: 1, pageSize: 200 }),
    ]).then(([runningRes, allRes]) => {
      const running = runningRes.items ?? [];
      const pinned = (allRes.items ?? []).filter((c) => c.pinned);
      const pinnedIds = new Set(pinned.map((c) => c.id));
      const seen = new Set<string>();
      const merged = [...pinned, ...running].filter((c) => {
        if (seen.has(c.id)) return false;
        seen.add(c.id);
        return true;
      });
      // 置顶比赛排最前，其余（进行中）按开始时间倒序
      merged.sort((a, b) => {
        const ap = pinnedIds.has(a.id) ? 0 : 1;
        const bp = pinnedIds.has(b.id) ? 0 : 1;
        if (ap !== bp) return ap - bp;
        return ((b.startAt ?? '') as string).localeCompare(a.startAt ?? '');
      });
      setHeroContests(merged);
    }).catch(() => {});
  }, [user?.id]);

  const filtering = Boolean(keyword) || filter !== 'all' || format !== 'all';
  const clearFilters = () => {
    setKeywordInput('');
    commitKeyword('');
    setFilter('all');
    setFormat('all');
    setPage(1);
  };
  const request = useListRequest();
  useEffect(() => {
    const status = filter === 'mine' || filter === 'all' ? ('all' as const) : (filter as 'running' | 'waiting' | 'ended');
    request.run(() => api.listContests({
      status,
      participated: filter === 'mine' ? true : undefined,
      keyword: keyword || undefined,
      format: format === 'all' ? undefined : (format as 'ACM' | 'OI'),
      pageNo: page,
      pageSize,
    }), (result) => {
      setContests(result.items);
      setTotal(result.total);
      setCounts(result.counts ?? {});
    });
  }, [user?.id, filter, keyword, format, page]);

  useEffect(() => { setPage(1); }, [filter, keyword, format]);

  const running = contests.filter((c) => c.status === 'running');
  const pageItems = contests;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  // 统计用后端全量 counts（服务端 scope 口径），不再对当前页过滤导致"已参赛 N 场"不准确
  const myCount = counts.my ?? 0;
  const runningCount = counts.running ?? 0;
  const waitingCount = counts.waiting ?? 0;

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>比赛</h2>
          <p>{request.loading && !total ? <SkeletonBar width="75%" /> : request.failed ? null : <>共 {counts.all ?? total} 场比赛 · 进行中 {runningCount} · 未开始 {waitingCount}{user ? ` · 已参赛 ${myCount} 场` : ''}</>}</p>
        </div>
        <div className="sp" />
        <div className="segmented tab-hscroll">
          {(['all', 'running', 'waiting', 'ended', 'mine'] as const)
            .filter((key) => key !== 'mine' || user)
            .map((key) => {
              const label = { all: '全部', running: '进行中', waiting: '未开始', ended: '已结束', mine: '我的' }[key];
              return <button key={key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>{label}</button>;
            })}
        </div>
      </div>

      {heroContests.length ? <ContestHeroCarousel contests={heroContests} /> : null}

      <div className="sec-h mb-16">
        <span>全部比赛</span>
        <span className="sp" />
        <SearchBox
          value={keywordInput}
          onChange={setKeywordInput}
          onSearch={(kw) => { commitKeyword(kw); setPage(1); }}
          live
          placeholder="搜索比赛…"
        />
        <FilterSelect
          icon={<Trophy />}
          label="赛制"
          value={format}
          onChange={setFormat}
          options={[
            { value: 'all', label: '全部赛制' },
            { value: 'ACM', label: 'ACM' },
            { value: 'OI', label: 'OI' },
          ]}
        />
      </div>
      <div className="clist">
        {pageItems.map((contest) => (
          <ContestCard
            key={contest.id}
            contest={contest}
            fmtLabel={FMT_LABEL[contest.format] || contest.format}
            toast={toast}
          />
        ))}
      </div>
      {request.failed || (request.loading && !pageItems.length) ? (
        <ListPlaceholder request={request} layout="list" />
      ) : !pageItems.length ? (
        <EmptyState
          title={!keyword && format === 'all' && filter === 'mine' ? '你还没有参加比赛' : filtering ? '没有符合条件的比赛' : '暂无比赛'}
          detail={filtering ? '试试其他关键词或清除筛选条件。' : '新比赛发布后会显示在这里。'}
          icon={filtering ? <SearchX /> : <Trophy />}
          action={filtering && <Button className="btn-soft btn-sm" onClick={clearFilters}>清除筛选</Button>}
        />
      ) : null}

      {/* 服务端分页（docs/19）：total 来自后端 */}
      <Pagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onChange={setPage} className="mt-24" />
    </div>
  );
}

function ContestHero({ contest }: { contest: ContestListItem }) {
  // P1-2（docs/19）：倒计时每秒刷新（原只在 render 时算一次，页面停留会一直显示初始剩余时间）
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const isRunning = contest.status === 'running';
  const isWaiting = contest.status === 'waiting';
  const remain = Math.max(0, new Date(isRunning ? contest.endAt : contest.startAt).getTime() - now);
  const cd = formatCountdown(remain);
  return (
    <div className="hero">
      <div className="hero-in">
        <div>
          <div className="eyebrow">
            {isRunning ? <><Zap />正在进行</> : isWaiting ? <><Clock />即将开始</> : <><Flag />已结束</>}
          </div>
          <h3>{contest.title}</h3>
          <div className="flex items-center gap-8 wrap mb-16">
            {statusBadge(contest.status)}
            <span className="badge ghost"><Trophy />{contest.format} 赛制</span>
            <span className="badge ghost"><ListChecks />{contest.problemCount ?? 0} 题</span>
          </div>
          <div className="meta-row">
            <span className="m"><Users /><b>{contest.participants}</b> 人参赛</span>
            <span className="m"><Calendar />{formatContestPeriod(contest.startAt, contest.endAt)}</span>
          </div>
        </div>
        <div className="cd-box">
          {isRunning ? (
            <>
              <div className="lbl"><Timer style={{ width: 13, height: 13, verticalAlign: -2 }} /> 距结束剩余</div>
              <div className="cd mono">{cd}</div>
            </>
          ) : isWaiting ? (
            <>
              <div className="lbl"><Timer style={{ width: 13, height: 13, verticalAlign: -2 }} /> 距开始剩余</div>
              <div className="cd mono">{cd}</div>
            </>
          ) : (
            <>
              <div className="lbl"><Flag style={{ width: 13, height: 13, verticalAlign: -2 }} /> 比赛时长</div>
              <DurationText startAt={contest.startAt} endAt={contest.endAt} />
            </>
          )}
          <AppLink href={`/contests/${contest.id}`} className="btn btn-lg btn-enter"><Play />进入详情</AppLink>
        </div>
      </div>
    </div>
  );
}

/** 比赛时长文本：按长度分级字号，避免超长（天/月/年）溢出 */
function DurationText({ startAt, endAt }: { startAt: string; endAt: string }) {
  const text = contestDuration(startAt, endAt);
  const fontSize = text.length > 12 ? 15 : text.length > 9 ? 18 : text.length > 6 ? 24 : 34;
  return <div className="cd mono" style={{ fontSize }}>{text}</div>;
}

/** Hero 轮播：置顶 + 进行中的比赛全部展示，自动播放 + 手动切换；单张不轮播 */
function ContestHeroCarousel({ contests }: { contests: ContestListItem[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => { setIndex(0); }, [contests.length]);
  useEffect(() => {
    if (contests.length <= 1) return;
    const timer = setInterval(() => {
      if (!paused) setIndex((i) => (i + 1) % contests.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [contests.length, paused]);
  if (!contests.length) return null;
  const single = contests.length === 1;
  const go = (next: number) => setIndex((next + contests.length) % contests.length);
  return (
    <div className="hero-carousel mb-24" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="hero-track" style={{ transform: `translateX(-${index * 100}%)` }}>
        {contests.map((c) => (
          <div className="hero-slide" key={c.id}><ContestHero contest={c} /></div>
        ))}
      </div>
      {!single ? (
        <>
          <div className="hero-dots">
            {contests.map((c, i) => (
              <button key={c.id} type="button" className={i === index ? 'active' : ''} aria-label={`第 ${i + 1} 个`} onClick={() => setIndex(i)} />
            ))}
          </div>
          <button type="button" className="hero-nav prev" aria-label="上一个" onClick={() => go(index - 1)}><ChevronLeft /></button>
          <button type="button" className="hero-nav next" aria-label="下一个" onClick={() => go(index + 1)}><ChevronRight /></button>
        </>
      ) : null}
    </div>
  );
}

function ContestCard({ contest, fmtLabel, toast }: { contest: ContestListItem; fmtLabel: string; toast: ToastFn }) {
  return (
    <div className="card card-hover ccard">
      <div className="cc-top">
        <div className="cc-title">
          <div>
            <h4><AppLink href={`/contests/${contest.id}`}>{contest.title}</AppLink></h4>
            <div className="flex items-center gap-8 mt-8">
              <span className={`fmt ${contest.format.toLowerCase()}`}>{fmtLabel} 赛制</span>
              {statusBadge(contest.status)}
              {contest.examMode ? <span className="badge exam"><GraduationCap size={11} />考试</span> : null}
              <span className="badge ghost">免报名</span>
            </div>
          </div>
          <span className="cc-sp" />
        </div>
        <div className="cc-info">
          <div className="li"><Calendar />{formatContestPeriod(contest.startAt, contest.endAt)} <span className="muted">· {contestDuration(contest.startAt, contest.endAt)}</span></div>
          <div className="li"><ListChecks /><b>{contest.problemCount ?? 0}</b> 道题目<span className="dot-sep" /><Users style={{ marginLeft: 0 }} /><b>{contest.participants}</b> 人参赛</div>
        </div>
      </div>
      <div className="cc-foot">
        {contest.status === 'running'
          ? <AppLink className="btn btn-sm btn-primary" href={`/contests/${contest.id}`}><Play />进入详情</AppLink>
          : <AppLink className="btn btn-sm btn-ghost" href={`/contests/${contest.id}`}><Eye />详情</AppLink>}
        {contest.status === 'ended' ? <AppLink className="btn btn-sm btn-soft" href={`/contests/${contest.id}`}><BarChart3 />查看榜单</AppLink> : null}
        {contest.access?.canJoinVirtual ? <AppLink className="btn btn-sm btn-ghost" href={`/contests/${contest.id}`}><History />虚拟参赛</AppLink> : null}
        <span className="sp" />
        <FavoriteButton type="contest" targetId={contest.id} favorited={contest.favorited} toast={toast} />
      </div>
    </div>
  );
}
