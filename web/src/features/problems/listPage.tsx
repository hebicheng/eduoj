import { actionError } from '../../shared/api/http';
import { RequestFailure } from '../../shared/components/RequestFailure';
import { useListRequest } from '../../shared/hooks/useListRequest';
import { ListPlaceholder } from '../../shared/components/ListPlaceholder';
import { Skeleton } from '../../shared/ui/Skeleton';
import { AppLink } from '../../shared/ui/AppLink';
import {
  CheckCircle2,
  Circle,
  CircleDot,
  ChevronDown,
  Flame,
  History,
  Layers,
  ListChecks,
  Play,
  Shuffle,
  Target,
  SearchX,
  X,
} from 'lucide-react';
import { formatDistanceStrict } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../../shared/api';
import { navigate } from '../../shared/lib/router';
import { FilterSelect } from '../../shared/components/FilterSelect';
import { Badge, Button, Card, CardHeader, diffName, EmptyState, Pagination, SearchBox, TagList, TipLink } from '../../shared/ui';
import type { Problem, User } from '../../shared/types';
import { problemCanonicalId, problemPublicCode } from '../../shared/lib/problemIdentity';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return <div className="metric"><div className="label">{icon}{label}</div><div className="value">{value}</div></div>;
}

function ProblemMini({ problem }: { problem: Problem }) {
  return (
    <div className="work-item">
      <div>
        <TipLink className="title" href={`/problems/${problemCanonicalId(problem)}`} text={problem.title} />
        <p className="muted">{problem.tags.slice(0, 2).join(' · ')} · 通过率 {problem.acceptance}%</p>
      </div>
      <span className={`diff ${problem.difficulty}`}>{diffName(problem.difficulty)}</span>
    </div>
  );
}

function DailyProblem({ toast }: { toast: ToastFn }) {
  return (
    <Card className="card-pad">
      <div className="flex items-center gap-10 mb-12"><Target style={{ color: 'var(--brand)' }} /><b>每日一题</b><div className="sp" /><Badge tone="brand">+18 Rating</Badge></div>
      <h3>二叉树的最近公共祖先</h3>
      <p className="muted mt-8">推荐理由：本周课程正在学习树结构，班级该知识点掌握度为 68%。</p>
      <div className="hero-actions">
        <AppLink href="/problems/P1208" className="btn btn-primary btn-block"><Play />去挑战</AppLink>
        <Button className="btn-ghost" onClick={() => toast('info', '已收藏每日一题')}>收藏</Button>
      </div>
    </Card>
  );
}

function Bars() {
  const values = [4, 7, 3, 8, 12, 9, 11];
  return <div className="bar-row">{values.map((v, i) => <i key={i} style={{ height: `${30 + v * 8}px` }} />)}</div>;
}

/** 近期练习卡片 */
function RecentPracticeCard({ user }: { user: User | null }) {
  const request = useListRequest();
  const [recentPractice, setRecentPractice] = useState<Array<{ problemId: string; title: string; difficulty: string; submittedAt: string }>>([]);

  useEffect(() => {
    if (!user) {
      setRecentPractice([]);
      return;
    }
    request.run(() => api.getMyRecentProblems(7), (items) => {
        const list = Array.isArray(items) ? items : [];
        // 按题去重：同一题多次提交只保留最新一次，避免近期练习被单题刷屏
        const seen = new Set<string>();
        const deduped = list.filter((it) => {
          if (!it.problemId || seen.has(it.problemId)) return false;
          seen.add(it.problemId);
          return true;
        }).map((it) => ({
          problemId: it.problemId,
          title: it.title ?? '',
          difficulty: it.difficulty ?? 'easy',
          submittedAt: it.submittedAt ?? '',
        }));
        setRecentPractice(deduped);
    });
  }, [user?.id]);

  return (
    <Card className="card-pad">
      <div className="sec-h"><History style={{ width: 15, height: 15 }} /> 近期练习</div>
      <div className="recent-list">
        {user && (request.failed || (request.loading && !recentPractice.length)) ? <ListPlaceholder resource="近期练习" request={request} layout="text" /> : recentPractice.length ? recentPractice.map((item) => (
          <AppLink className="recent-item" key={`${item.problemId}-${item.submittedAt}`} href={`/problems/${item.problemId}`}>
            <span className="recent-title">{item.title}</span>
            <span className={`diff ${item.difficulty}`}>{diffName(item.difficulty)}</span>
            <span className="recent-time">{formatDistanceStrict(new Date(item.submittedAt), new Date(), { addSuffix: true, locale: zhCN })}</span>
          </AppLink>
        )) : <EmptyState title={user ? '还没有近期练习' : '登录后查看近期练习'} detail={user ? '去题库提交几道题后，这里会显示你的练习记录。' : '近期练习仅对登录用户展示。'} />}
      </div>
    </Card>
  );
}

function useLatestRequest<T>(load: (signal: AbortSignal) => Promise<T>, enabled = true) {
  const [attempt, retry] = useState(0);
  const sequence = useRef(0);
  const [result, setResult] = useState<{ load: typeof load; attempt: number; data?: T; failed: boolean; error?: unknown }>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const id = ++sequence.current;
    const publish = (failed: boolean, data?: T, error?: unknown) => {
      if (!controller.signal.aborted && sequence.current === id) setResult({ load, attempt, failed, error, data });
    };
    load(controller.signal).then(data => publish(false, data), error => publish(true, undefined, error));
    return () => controller.abort();
  }, [load, attempt, enabled]);
  const current = enabled && result?.load === load && result.attempt === attempt ? result : undefined;
  return { data: current?.data, failed: current?.failed, error: current?.error, retry: () => retry(n => n + 1) };
}

export function ProblemsPage({ user, toast }: { user: User | null; toast: ToastFn }) {
  const params = new URLSearchParams(window.location.search);
  const choice = (key: string, allowed: string[]) => {
    const value = params.get(key);
    return value && allowed.includes(value) ? value : 'all';
  };
  const type = choice('type', ['program', 'function', 'blank']);
  const difficulty = choice('difficulty', ['easy', 'mid', 'hard']);
  const status = choice('status', ['solved', 'tried', 'todo']);
  const tag = params.get('tag') || 'all';
  const search = params.get('keyword') || '';
  const rawPage = Number(params.get('page'));
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 && rawPage <= 1000000 ? rawPage : 1;
  const [searchInput, setSearchInput] = useState(search);
  useEffect(() => setSearchInput(search), [search]);
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(window.location.search);
    if (key !== 'page') next.delete('page');
    if (!value || (key === 'page' && value === '1') || (key !== 'keyword' && value === 'all')) next.delete(key);
    else next.set(key, value);
    navigate('/problems' + (next.size ? '?' + next : ''));
  };
  const setType = (value: string) => update('type', value);
  const setDifficulty = (value: string) => update('difficulty', value);
  const setStatus = (value: string) => update('status', value);
  const setTag = (value: string) => update('tag', value);
  const setPage = (value: number) => update('page', String(value));
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [tagsExpanded, setTagsExpanded] = useState(false);
  const pageSize = 12;
  const list = useLatestRequest(useCallback((signal: AbortSignal) =>
    api.listProblemsPage({ type, search, difficulty, tag: tag === 'all' ? undefined : tag, status, pageNo: page, pageSize }, signal),
    [user?.id, type, search, difficulty, tag, status, page]));
  const stats = useLatestRequest(useCallback((signal: AbortSignal) =>
    api.getProblemBankProgress(signal), [user?.id]), !!user);
  const problems = list.data?.data ?? [];
  const realTotal = list.data?.page?.total ?? problems.length;
  const totalPages = Math.max(1, Math.ceil(realTotal / (list.data?.page?.pageSize || pageSize)));
  const progress = stats.data;

  // 标签列内容自适应：渲染后测量各行「标签 + +N」的自然单行宽度，取最大值作为列宽
  // （展开查看全部标签的行不参与测量，展开态允许换行）。拖拽手柄可在此基础上手动微调。
  const TAG_COL_MIN = 90;
  const TAG_COL_MAX = 240;
  const [tagColWidth, setTagColWidth] = useState(150);
  const tableRef = useRef<HTMLTableElement>(null);
  const dragState = useRef<{ startX: number; startW: number } | null>(null);

  useLayoutEffect(() => {
    const anchor = history.state?.bankAnchor;
    if (!anchor || !list.data || anchor.user !== user?.id) return;
    const link = Array.from(tableRef.current?.querySelectorAll('a') ?? [])
      .find(a => a.href === anchor.href && a.getClientRects().length);
    if (!link) return;
    link.focus({ preventScroll: true });
    window.scrollTo(0, anchor.y);
    history.replaceState({ ...history.state, bankAnchor: null }, '');
  }, [list.data, user?.id]);

  useLayoutEffect(() => {
    const tds = tableRef.current?.querySelectorAll('td.tag-cell');
    if (!tds?.length) return;
    let max = 0;
    tds.forEach((td) => {
      const list = td.querySelector<HTMLElement>('.tag-list');
      if (!list || list.hasAttribute('data-expanded')) return;
      const prev = list.style.cssText;
      list.style.flexWrap = 'nowrap';
      list.style.width = 'max-content';
      max = Math.max(max, list.offsetWidth);
      list.style.cssText = prev;
    });
    if (max) {
      const needed = Math.min(TAG_COL_MAX, Math.max(TAG_COL_MIN, max + 30)); // +30 = 单元格左右 padding 及余量
      setTagColWidth((w) => (w === needed ? w : needed));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problems]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragState.current) return;
      // 向右拖 → 题目列变宽 → 标签列收窄
      setTagColWidth(Math.min(TAG_COL_MAX, Math.max(TAG_COL_MIN, dragState.current.startW - (e.clientX - dragState.current.startX))));
    };
    const onUp = () => {
      if (!dragState.current) return;
      dragState.current = null;
      document.body.classList.remove('col-resizing');
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  const totalBankCount = progress?.total ?? 0;
  const solvedBankCount = progress?.solved ?? 0;
  const coveredKnowledgeCount = progress?.byKnowledge.filter((k) => k.solved > 0).length;
  const solvedPercent = Math.round((progress?.percent ?? 0) * 100);
  const topicTags = list.data?.meta?.topicTags?.map((item) => item.label) ?? [];
  const allTags = ['all', ...new Set([...topicTags, ...(progress?.byKnowledge.map((item) => item.tag) ?? [])])];
  const streakCells = progress?.streak.cells ?? [];
  const streakLevel = (count: number) => (count <= 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4);
  const categoryLabels: Record<string, string> = {
    type: '题型', tag: '标签', keyword: '搜索', difficulty: '难度',
    status: '状态',
  };
  const activeFilters = [
    type !== 'all' ? { key: 'type', label: ({ program: '编程题', function: '函数题', blank: '填空题' } as Record<string, string>)[type], clear: () => setType('all') } : null,
    tag !== 'all' ? { key: 'tag', label: tag, clear: () => setTag('all') } : null,
    search ? { key: 'keyword', label: search, clear: () => update('keyword', '') } : null,
    difficulty !== 'all' ? { key: 'difficulty', label: diffName(difficulty), clear: () => setDifficulty('all') } : null,
    status !== 'all' ? { key: 'status', label: ({ solved: '已通过', tried: '尝试过', todo: '未开始' } as Record<string, string>)[status], clear: () => setStatus('all') } : null,
  ].filter(Boolean) as Array<{ key: string; label: string; clear: () => void }>;
  const isFiltering = difficulty !== 'all' || status !== 'all' || tag !== 'all' || type !== 'all' || !!search;
  const clearFilters = () => {
    setSearchInput('');
    navigate('/problems');
    toast('info', '已重置题库筛选');
  };
  const goRandomProblem = async () => {
    try {
      // 走后端随机接口（mode=unsolved：优先抽未通过题，全 AC 时回退全量），避免前端全量拉取列表
      const random = await api.getRandomProblem('unsolved');
      if (!random) {
        toast('error', '题库暂时没有可挑战题目');
        return;
      }
      navigate(`/problems/${problemCanonicalId(random)}`);
    } catch (error) {
      toast('error', actionError(error, '随机题目拉取失败，请稍后再试'));
    }
  };
  return (
    <div className="bank-container"><div className="pset">
      <div>
        <div className="bank-head">
          <div>
            <h2>题库</h2>
            {progress ? <p>共 {totalBankCount.toLocaleString()} 道题 · {progress.byKnowledge.length} 个知识点 / 已通过 {solvedBankCount} 道 · 覆盖 {coveredKnowledgeCount} 个知识点</p> : !user ? <p>登录后记录做题进度</p> : null}
          </div>
          <div className="sp" />
          <div className="segmented tab-hscroll">
            {[
              ['all', '全部'], ['program', '编程题'], ['function', '函数题'], ['blank', '填空题'],
            ].map(([key, label]) => <button key={key} className={type === key ? 'active' : ''} onClick={() => setType(key)}>{label}</button>)}
          </div>
        </div>

        <div className="toolbar problem-toolbar">
          <FilterSelect icon={<Layers />} label="难度" value={difficulty} onChange={setDifficulty} options={[
            { value: 'all', label: '全部难度' },
            { value: 'easy', label: '简单' },
            { value: 'mid', label: '中等' },
            { value: 'hard', label: '困难' },
          ]} />
          <FilterSelect icon={<CheckCircle2 />} label="状态" value={status} onChange={setStatus} options={[
            { value: 'all', label: '全部状态' },
            { value: 'solved', label: '已通过' },
            { value: 'tried', label: '尝试过' },
            { value: 'todo', label: '未开始' },
          ]} />
          <div className="sp" />
          <SearchBox
            className="problem-searchbox"
            value={searchInput}
            onChange={setSearchInput}
            onSearch={(kw) => update("keyword", kw.trim())}
            live
            placeholder="搜索题目、标签"
          />
          <button className="filter-pill" onClick={goRandomProblem}><Shuffle />全库随机</button>
        </div>

        {activeFilters.length ? (
          <div className="filter-chips">
            {activeFilters.map((f) => (
              <button key={f.key} className="chip" onClick={f.clear}>
                <span className="chip-cat">{categoryLabels[f.key]}</span>
                <span className="chip-label">{f.label}</span>
                <X className="chip-x" />
              </button>
            ))}
            <button className="chip-clear" onClick={clearFilters}>清空全部</button>
          </div>
        ) : null}

        <div className={`topic-row ${tagsExpanded ? 'expanded' : ''}`}>
          <button className={`tag ${tag === 'all' ? 'kp' : ''}`} onClick={() => setTag('all')}>全部</button>
          {(tagsExpanded ? allTags.filter((t) => t !== 'all') : topicTags).map((item) => (
            <button key={item} className={`tag ${tag === item ? 'kp' : ''}`} onClick={() => setTag(item)}>{item}</button>
          ))}
          {allTags.length - 1 - topicTags.length > 0 ? (
            <button className="tag outline expand-toggle" onClick={() => setTagsExpanded((v) => !v)}>
              {tagsExpanded ? '收起' : `+ ${allTags.length - 1 - topicTags.length}`}
              <ChevronDown className="expand-caret" />
            </button>
          ) : null}
        </div>

        <Card>
          <CardHeader title={`题目列表${tag !== 'all' ? ` · ${tag}` : ''}`} icon={<ListChecks style={{ color: 'var(--brand)' }} />} />
          {list.failed ? <RequestFailure resource="题目列表" error={list.error} retry={list.retry} retryLabel="重试列表" />
            : !list.data ? <Skeleton layout="table" rows={10} label="正在加载题目" />
            : problems.length ? <div className="scroll-x">
            <table className="table problem-table" ref={tableRef} onClickCapture={event => {
              const link = (event.target as Element).closest('a');
              if (link && !event.metaKey && !event.ctrlKey) {
                const bankAnchor = { href: link.href, y: window.scrollY, user: user?.id };
                history.replaceState({ ...history.state, bankAnchor }, '');
              }
            }}>
            <thead>
              <tr>
                <th className="row-status" style={{ width: 44 }} />
                <th style={{ width: 84 }}>#</th>
                <th className="col-resizable">
                  题目
                  <span
                    className="col-resizer"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="拖动调整题目列宽度"
                    onMouseDown={(e) => {
                      const th = e.currentTarget.closest('th');
                      const tagTh = e.currentTarget.closest('tr')?.querySelector('th:nth-child(4)') as HTMLElement | null;
                      if (!th || !tagTh) return;
                      dragState.current = { startX: e.clientX, startW: tagTh.offsetWidth };
                      document.body.classList.add('col-resizing');
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                  />
                </th>
                <th className="col-tag" style={{ width: tagColWidth }}>标签</th>
                <th style={{ width: 90 }}>难度</th>
                <th style={{ width: 150 }}>通过率</th>
                <th style={{ width: 80 }} className="num">提交</th>
              </tr>
            </thead>
            <tbody>
              {problems.map((problem) => (
                <tr key={problem.id}>
                  <td className="row-status">{user && <span className="bank-status">{problem.solved ? '已通过' : problem.tried ? '尝试过' : '未开始'}</span>}{problem.solved ? <CheckCircle2 className="st-ac" /> : problem.tried ? <CircleDot className="st-try" /> : <Circle className="st-none" />}</td>
                  <td className="muted mono">{problemPublicCode(problem)}</td>
                  <td><AppLink className="bank-link" href={'/problems/' + problemCanonicalId(problem)}>{problemPublicCode(problem)}　{problem.title}</AppLink><TipLink className="title" href={`/problems/${problemCanonicalId(problem)}`} text={problem.title} /></td>
                  <td className="tag-cell"><TagList tags={problem.tags} max={1} /></td>
                  <td><span className={`diff ${problem.difficulty}`}>{diffName(problem.difficulty)}</span></td>
                  <td>
                    <span className="acc-mini">
                      <span className="progress"><i style={{ width: `${problem.acceptance}%` }} /></span>
                      <span className="muted t-xs tabnum">{problem.acceptance}%</span>
                    </span>
                  </td>
                  <td className="num muted tabnum">{formatSubmissionCount(problem.submissions)}</td>
                </tr>
              ))}
            </tbody>
            </table>
          </div>
          : <>
            <EmptyState
              title={isFiltering ? '没有符合条件的题目' : '暂无题目'}
              detail={isFiltering ? '请调整筛选条件或清空搜索。' : '题库暂未收录题目。'}
              icon={isFiltering ? <SearchX /> : undefined}
              action={isFiltering && <Button onClick={clearFilters}>清除筛选</Button>}
            />
          </>}
        </Card>

        {list.data && <Pagination
          page={page}
          totalPages={totalPages}
          total={realTotal}
          pageSize={pageSize}
          onChange={setPage}
          className="problem-pager"
          note="匹配结果"
        />}
      </div>

        <div className="flex col gap-16">
          <Card className="card-pad side-card">
            <div className="sec-h">我的进度</div>
            {!user ? <AppLink href="/login">登录后查看个人进度</AppLink>
              : stats.failed ? <RequestFailure resource="进度" error={stats.error} retry={stats.retry} retryLabel="重试进度" />
              : !progress ? <Skeleton layout="text" rows={5} label="正在加载进度" /> : <>
            <div className="ring-wrap">
              <svg className="ring" viewBox="0 0 36 36" aria-label={`已完成 ${solvedPercent}%`}>
                <circle cx="18" cy="18" r="15.9" fill="none" stroke="#eceef1" strokeWidth="3.4" />
                <circle cx="18" cy="18" r="15.9" fill="none" stroke="var(--ac)" strokeWidth="3.4" strokeDasharray="100" strokeDashoffset={100 - solvedPercent} strokeLinecap="round" transform="rotate(-90 18 18)" />
                <text x="18" y="18.8" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="var(--ink)">{solvedPercent}%</text>
                <text x="18" y="25" textAnchor="middle" fontSize="3.4" fill="var(--ink-3)">{solvedBankCount} / {totalBankCount}</text>
              </svg>
              <div className="legend">
                {[
                  ['easy', '简单', 'var(--easy)'],
                  ['mid', '中等', 'var(--mid)'],
                  ['hard', '困难', 'var(--hard)'],
                ].map(([key, label, color]) => {
                  const stat = progress.byDifficulty[key as 'easy' | 'mid' | 'hard'];
                  return (
                    <div className="it" key={key}>
                      <span className="d" style={{ background: String(color) }} />{label}<b>{stat.solved}/{stat.total}</b>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="divider" />
            <div className="flex items-center justify-between t-sm">
              <span className="muted-2"><Flame style={{ color: 'var(--tle)', width: 15, height: 15, verticalAlign: -2 }} /> 连续打卡</span>
              <b className="tabnum">{progress.streak.days} 天</b>
            </div>
            <div className="streak-cal">
              {streakCells.map((count, index) => {
                const level = streakLevel(count);
                return (
                  <button
                    key={`${count}-${index}`}
                    className={`${level ? `l${level}` : ''} ${selectedDay === index ? 'active' : ''}`}
                    aria-label={`第 ${index + 1} 天刷题记录`}
                    onClick={() => {
                      setSelectedDay(index);
                      toast('info', `第 ${index + 1} 天提交 ${count} 次`);
                    }}
                  />
                );
              })}
            </div>
          </>}</Card>

          <RecentPracticeCard key={user?.id} user={user} />
        </div>
    </div></div>
  );
}

function formatSubmissionCount(value: number) {
  if (value >= 10000) return `${(value / 1000).toFixed(1)}k`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}
