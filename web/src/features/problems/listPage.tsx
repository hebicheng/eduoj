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
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../shared/api';
import { navigate } from '../../shared/lib/router';
import { FilterSelect } from '../../shared/components/FilterSelect';
import { Badge, Button, Card, CardHeader, diffName, EmptyState, Pagination, SearchBox, TagList, TipLink, useSearchKeywordState } from '../../shared/ui';
import type { Contest, Course, Homework, Problem, ProblemBankProgress, ProblemListMeta, Submission, User } from '../../shared/types';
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
        <a href="/problems/P1208" className="btn btn-primary btn-block"><Play />去挑战</a>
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
  const [recentPractice, setRecentPractice] = useState<Array<{ problemId: string; title: string; difficulty: string; submittedAt: string }>>([]);

  useEffect(() => {
    if (!user) {
      setRecentPractice([]);
      return;
    }
    api.getMyRecentProblems(7)
      .then((items) => {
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
      })
      .catch(() => setRecentPractice([]));
  }, [user?.id]);

  return (
    <Card className="card-pad">
      <div className="sec-h"><History style={{ width: 15, height: 15 }} /> 近期练习</div>
      <div className="recent-list">
        {recentPractice.length ? recentPractice.map((item) => (
          <a className="recent-item" key={`${item.problemId}-${item.submittedAt}`} href={`/problems/${item.problemId}`}>
            <span className="recent-title">{item.title}</span>
            <span className={`diff ${item.difficulty}`}>{diffName(item.difficulty)}</span>
            <span className="recent-time">{formatDistanceStrict(new Date(item.submittedAt), new Date(), { addSuffix: true, locale: zhCN })}</span>
          </a>
        )) : <EmptyState title={user ? '还没有近期练习' : '登录后查看近期练习'} detail={user ? '去题库提交几道题后，这里会显示你的练习记录。' : '近期练习仅对登录用户展示。'} />}
      </div>
    </Card>
  );
}

export function ProblemsPage({ user, toast }: { user: User | null; toast: ToastFn }) {
  const [problems, setProblems] = useState<Problem[]>([]);
  const [problemMeta, setProblemMeta] = useState<ProblemListMeta>({ summary: { total: 0, solvedByMe: 0, knowledgePointCount: 0 }, topicTags: [], topicTagMoreCount: 0 });
  const [progress, setProgress] = useState<ProblemBankProgress>({
    percent: 0,
    solved: 0,
    total: 0,
    byDifficulty: {
      easy: { solved: 0, total: 0 },
      mid: { solved: 0, total: 0 },
      hard: { solved: 0, total: 0 },
    },
    streak: { days: 0, cells: Array.from({ length: 14 }, () => 0) },
    byKnowledge: [],
  });
  const [type, setType] = useState('all');
  // 支持 ?keyword= 从全局搜索进入（题库页定位搜索词）
  const urlSearch = (() => {
    const k = new URLSearchParams(window.location.search).get('keyword');
    return k ? decodeURIComponent(k) : '';
  })();
  const { inputValue: searchInput, keyword: search, setInputValue: setSearchInput, commitKeyword: commitSearch } = useSearchKeywordState(urlSearch);
  const [difficulty, setDifficulty] = useState('all');
  const [tag, setTag] = useState('all');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [tagsExpanded, setTagsExpanded] = useState(false);
  const [totalPages, setTotalPages] = useState(1);
  const [realTotal, setRealTotal] = useState(0);
  const pageSize = 12;

  // 标签列内容自适应：渲染后测量各行「标签 + +N」的自然单行宽度，取最大值作为列宽
  // （展开查看全部标签的行不参与测量，展开态允许换行）。拖拽手柄可在此基础上手动微调。
  const TAG_COL_MIN = 90;
  const TAG_COL_MAX = 360;
  const [tagColWidth, setTagColWidth] = useState(150);
  const tableRef = useRef<HTMLTableElement>(null);
  const dragState = useRef<{ startX: number; startW: number } | null>(null);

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

  useEffect(() => {
    api.listProblemsPage({ type, search, difficulty, tag: tag === 'all' ? undefined : tag, status, pageNo: page, pageSize }).then((res) => {
      setProblems(res.data);
      setProblemMeta(res.meta ?? { summary: { total: 0, solvedByMe: 0, knowledgePointCount: 0 }, topicTags: [], topicTagMoreCount: 0 });
      setTotalPages(Math.max(1, Math.ceil((res.page?.total ?? 0) / (res.page?.pageSize || pageSize))));
      setRealTotal(res.page?.total ?? 0);
    });
  }, [user?.id, type, search, difficulty, tag, status, page]);

  useEffect(() => {
    api.getProblemBankProgress().then(setProgress);
  }, [user?.id]);

  useEffect(() => {
    setPage(1);
  }, [type, search, difficulty, tag, status]);

  const totalBankCount = progress.total;
  const solvedBankCount = progress.solved;
  // 个人覆盖的知识点数：仅统计"已做对至少一题"的标签（byKnowledge 聚合的是全题库标签，solved 为当前用户在该标签下的做对数）
  const coveredKnowledgeCount = progress.byKnowledge.filter((k) => k.solved > 0).length;
  const solvedPercent = Math.round(progress.percent * 100);
  const topicTags = useMemo(() => problemMeta.topicTags.map((item) => item.label), [problemMeta.topicTags]);
  const allTags = useMemo(() => ['all', ...new Set([...topicTags, ...progress.byKnowledge.map((item) => item.tag)])], [topicTags, progress.byKnowledge]);
  // cells 为最近 14 天每日真实提交次数；颜色按次数区间分级，提示文案展示真实次数
  const streakCells = progress.streak.cells;
  const streakLevel = (count: number) => (count <= 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4);
  const categoryLabels: Record<string, string> = {
    difficulty: '难度',
    status: '状态',
  };
  const activeFilters = [
    difficulty !== 'all' ? { key: 'difficulty', label: diffName(difficulty), clear: () => setDifficulty('all') } : null,
    status !== 'all' ? { key: 'status', label: ({ solved: '已通过', tried: '尝试过', todo: '未开始' } as Record<string, string>)[status], clear: () => setStatus('all') } : null,
  ].filter(Boolean) as Array<{ key: string; label: string; clear: () => void }>;
  const isFiltering = difficulty !== 'all' || status !== 'all' || tag !== 'all' || type !== 'all' || !!search;
  const clearFilters = () => {
    setDifficulty('all');
    setTag('all');
    setStatus('all');
    setSearchInput('');
    commitSearch('');
    setType('all');
    setPage(1);
    toast('info', '已重置题库筛选');
  };
  const goRandomProblem = async () => {
    try {
      // 走后端随机接口（mode=unsolved：优先抽未通过题，全 AC 时回退全量），避免前端全量拉取列表
      const random = await api.getRandomProblem('unsolved');
      if (!random) {
        toast('error', '当前筛选下没有可挑战题目');
        return;
      }
      navigate(`/problems/${problemCanonicalId(random)}`);
    } catch {
      toast('error', '随机题目拉取失败，请稍后再试');
    }
  };
  return (
    <div className="pset">
      <div>
        <div className="bank-head">
          <div>
            <h2>题库</h2>
            <p>共 {totalBankCount.toLocaleString()} 道题 · {progress.byKnowledge.length} 个知识点 / 已通过 {solvedBankCount} 道 · 覆盖 {coveredKnowledgeCount} 个知识点</p>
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
            onSearch={(kw) => { commitSearch(kw); setPage(1); }}
            live
            placeholder="搜索题目、标签"
          />
          <button className="filter-pill" onClick={goRandomProblem}><Shuffle />随机一题</button>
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
          <div className="scroll-x">
            <table className="table problem-table" ref={tableRef}>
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
                  <td className="row-status">{problem.solved ? <CheckCircle2 className="st-ac" /> : problem.tried ? <CircleDot className="st-try" /> : <Circle className="st-none" />}</td>
                  <td className="muted mono">{problemPublicCode(problem)}</td>
                  <td><TipLink className="title" href={`/problems/${problemCanonicalId(problem)}`} text={problem.title} /></td>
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
          {!problems.length ? (
            <EmptyState
              title={isFiltering ? '没有符合条件的题目' : '暂无题目'}
              detail={isFiltering ? '请调整筛选条件或清空搜索。' : '题库暂未收录题目。'}
              icon={isFiltering ? <SearchX /> : undefined}
            />
          ) : null}
        </Card>

        <Pagination
          page={page}
          totalPages={totalPages}
          total={realTotal}
          pageSize={pageSize}
          onChange={setPage}
          className="problem-pager"
          note="匹配结果"
        />
      </div>

        <div className="flex col gap-16">
          <Card className="card-pad side-card">
            <div className="sec-h">我的进度</div>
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
          </Card>

          <RecentPracticeCard user={user} />
        </div>
    </div>
  );
}

function formatSubmissionCount(value: number) {
  if (value >= 10000) return `${(value / 1000).toFixed(1)}k`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}
