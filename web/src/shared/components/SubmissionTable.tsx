import { AppLink } from '../ui/AppLink';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Layers, RotateCcw, SearchX, X } from 'lucide-react';
import type { Problem, Submission, User } from '../types';
import { Avatar, Badge, Button, EmptyState, Pagination, SearchBox, TipLink } from '../ui';
import { FilterSelect } from './FilterSelect';
import { hasCapability } from '../auth/policy';
import { problemHref } from '../../features/problems/utils/routing';
import { normalizeProblemIdLike, sameProblem } from '../lib/problemIdentity';
import { profileHref } from '../lib/router';

/**
 * 提交列表表格（比赛 / 作业 / 全站提交中心 共用）。
 * 外层由页面负责提供 Card，这里只渲染卡片内部的筛选、表格和分页。
 */
export function SubmissionTable(props: {
  submissions: Submission[];
  problems: Problem[];
  users?: User[];
  /** 比赛场景：题号标签映射 problemId → A/B/C；作业场景可不传 */
  probLabels?: Record<string, string>;
  /** 题目链接；比赛等上下文可覆盖默认公共题库链接 */
  problemLink?: (submission: Submission) => string;
  /** 是否显示提交者列（比赛显示，作业不显示） */
  showUser?: boolean;
  /** 是否显示筛选栏（搜索框 + FilterSelect + chip），默认 true */
  showFilters?: boolean;
  onRowClick: (submission: Submission) => void;
  /** 当前登录用户（用于重判权限判断） */
  currentUser?: User | null;
  /** 是否显示重判列（有权限的用户可见按钮） */
  showRejudge?: boolean;
  /** 重判回调 */
  onRejudge?: (submission: Submission) => void;
  /** 每页条数，默认 20 */
  pageSize?: number;
  /** 是否显示题目筛选(默认 true；提交中心页面传 false) */
  showProblemFilter?: boolean;
  /** 服务端分页(传了则禁用前端分页) */
  serverPage?: { pageNo: number; pageSize: number; total: number; onChange: (page: number) => void };
  /** 筛选变化回调(用于服务端筛选) */
  onFilterChange?: (filters: { problemId?: string; verdict?: string; keyword?: string }) => void;
  /** 隐藏组件内空状态(由外层自行渲染，避免与提交中心外层 EmptyState 重叠) */
  hideEmptyState?: boolean;
  /** 首次加载中：表格体渲染骨架行（仅当前无数据时显示，翻页/筛选时保留旧数据不闪烁） */
  loading?: boolean;
}) {
  const { submissions, problems, users, probLabels, problemLink, showUser, showFilters = true, onRowClick,
    currentUser, showRejudge, onRejudge, pageSize = 20, showProblemFilter = true, serverPage, onFilterChange,
    hideEmptyState = false, loading = false } = props;

  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [problemIdFilter, setProblemIdFilter] = useState<string>('all');
  const [verdictFilter, setVerdictFilter] = useState<string>('all');
  // 题目筛选生效仅当 showProblemFilter=true
  const effectiveProblemFilter = showProblemFilter ? problemIdFilter : 'all';
  const [page, setPage] = useState(1);
  const didNotifyInitialFilters = useRef(false);
  const getProblemLabel = (problemId: string | number | null | undefined) => {
    const normalized = normalizeProblemIdLike(problemId);
    // 有题号标签(比赛 A/B/C 等)用标签；否则统一 P{id} 前缀（带不带 P 的 id 都能命中）
    if (probLabels && probLabels[normalized]) return probLabels[normalized];
    if (normalized) return `P${normalized}`;
    return String(problemId ?? '');
  };

  /** 题目标题/难度优先读 submission 自身 JOIN 字段;回退用 problems prop(兼容比赛/作业等场景) */
  const problemById = useMemo(() => new Map(problems.map((p) => [normalizeProblemIdLike(p.idInt), p])), [problems]);
  const submissionTitle = (s: import('../types').Submission) => s.problemTitle ?? problemById.get(normalizeProblemIdLike(s.problemId))?.title ?? s.problemId;
  const submissionDiff = (s: import('../types').Submission) => s.problemDifficulty ?? problemById.get(normalizeProblemIdLike(s.problemId))?.difficulty;
  const userById = useMemo(() => new Map((users ?? []).map((u) => [u.id, u])), [users]);

  const verdicts = useMemo(() => Array.from(new Set(submissions.map((s) => s.verdict))).sort(), [submissions]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return submissions.filter((s) => {
      if (effectiveProblemFilter !== 'all' && normalizeProblemIdLike(s.problemId) !== normalizeProblemIdLike(effectiveProblemFilter)) return false;
      if (verdictFilter !== 'all' && s.verdict !== verdictFilter) return false;
      if (kw) {
        const user = userById.get(s.userId);
        const hay = [
          submissionTitle(s),
          getProblemLabel(s.problemId),
          user?.realName ?? '',
          s.verdict,
          s.language,
        ].join(' ').toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [submissions, keyword, effectiveProblemFilter, verdictFilter, userById, probLabels, submissionTitle]);

  const rows = useMemo(
    () => filtered.slice().sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)),
    [filtered],
  );

  const activeFilterCount = [problemIdFilter !== 'all', verdictFilter !== 'all'].filter(Boolean).length;
  // 是否处于搜索/筛选态（两种分页模式通用）：用于空状态区分 SearchX 与默认图标。
  // 注意：服务端分页时 submissions 仅含当前页，不能用 submissions.length 判空。
  const isQuerying = keyword.trim() !== '' || problemIdFilter !== 'all' || verdictFilter !== 'all';
  const effectivePageSize = pageSize;

  // 服务端分页: serverPage 存在则禁用前端分页/排序
  const useServerPaging = !!serverPage;
  const filteredSubs = useServerPaging ? submissions : filtered;
  const displayRows = useServerPaging ? filteredSubs : filtered;
  const pageItems = useServerPaging ? displayRows : displayRows.slice((page - 1) * effectivePageSize, page * effectivePageSize);
  const totalPages = useServerPaging
    ? Math.max(1, Math.ceil(serverPage.total / serverPage.pageSize))
    : Math.max(1, Math.ceil(displayRows.length / effectivePageSize));
  const currentPage = useServerPaging ? serverPage.pageNo : page;

  // 服务端筛选: 通知父组件筛选变化
  // 注意: deps 只放 verdictFilter/keyword — onFilterChange/serverPage 是父级传入的不稳定引用,
  // 若加入 deps 会导致父级 inline arrow / inline object 每次 render 触发本 effect → 无限循环。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (onFilterChange && serverPage) {
      if (!didNotifyInitialFilters.current) {
        didNotifyInitialFilters.current = true;
        return;
      }
      onFilterChange({
        problemId: effectiveProblemFilter !== 'all' ? effectiveProblemFilter : undefined,
        verdict: verdictFilter !== 'all' ? verdictFilter : undefined,
        keyword: keyword.trim() || undefined,
      });
    }
  }, [effectiveProblemFilter, verdictFilter, keyword]);

  /** 判断当前用户是否有权重判该提交 */
  const canRejudge = (s: Submission): boolean => {
    if (!currentUser || !showRejudge) return false;
    // 超管始终可重判
    if (hasCapability(currentUser, 'problem.manage.all')) return true;
    // 题目拥有者可重判
    const problem = problemById.get(normalizeProblemIdLike(s.problemId));
    return problem != null && (problem.ownerId ?? problem.creatorId) === currentUser.id;
  };

  useEffect(() => {
    setPage(1);
  }, [keyword, problemIdFilter, verdictFilter]);

  const clearFilters = () => {
    setProblemIdFilter('all');
    setVerdictFilter('all');
    setKeywordInput('');
    setKeyword('');
  };

  const activeFilters = [
    showProblemFilter && problemIdFilter !== 'all' ? {
      key: 'problemId',
      cat: '题目',
      label: problems.find((p) => sameProblem(p, problemIdFilter)) ? `${getProblemLabel(problemIdFilter)} · ${problems.find((p) => sameProblem(p, problemIdFilter))?.title}` : problemIdFilter,
      clear: () => setProblemIdFilter('all'),
    } : null,
    verdictFilter !== 'all' ? { key: 'verdict', cat: '结果', label: verdictLabel(verdictFilter), clear: () => setVerdictFilter('all') } : null,
  ].filter(Boolean) as Array<{ key: string; cat: string; label: string; clear: () => void }>;

  return (
    <>
      {showFilters ? (
        <div className="sub-filter-panel">
          <div className="sub-filterbar">
            <div className="sub-filter-fields">
              {showProblemFilter ? (
                <FilterSelect
                  icon={<FileText />}
                  label="题目"
                  value={problemIdFilter}
                  onChange={setProblemIdFilter}
                  options={[
                    { value: 'all', label: '全部题目' },
                    ...problems.map((p) => ({ value: normalizeProblemIdLike(p.idInt ?? p.id), label: `${getProblemLabel(p.idInt ?? p.id)} · ${p.title}` })),
                  ]}
                />
              ) : null}
              <FilterSelect
                icon={<Layers />}
                label="结果"
                value={verdictFilter}
                onChange={setVerdictFilter}
                options={[
                  { value: 'all', label: '全部结果' },
                  ...verdicts.map((v) => ({ value: v, label: verdictLabel(v) })),
                ]}
              />
            </div>
            <div className="sp" />
            <SearchBox
              className="sub-searchbox"
              value={keywordInput}
              onChange={setKeywordInput}
              onSearch={(next) => setKeyword(next.trim())}
              live
              placeholder={showUser ? '搜索题目 / 提交者 / 提交ID前缀' : '搜索题目 / 语言 / 结果'}
            />
          </div>

          {activeFilters.length ? (
            <div className="filter-chips">
              {activeFilters.map((f) => (
                <button key={f.key} className="chip" onClick={f.clear}>
                  <span className="chip-cat">{f.cat}</span>
                  <span className="chip-label">{f.label}</span>
                  <X className="chip-x" />
                </button>
              ))}
              <button className="chip-clear" onClick={clearFilters}>清空全部</button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="scroll-x sub-table-scroller">
        <table className="table sub-table">
          <thead>
            <tr>
              <th style={{ width: 46 }}>#</th>
              <th>题目</th>
              {showUser ? <th style={{ width: 188 }}>提交者</th> : null}
              <th style={{ width: 108 }}>结果</th>
              <th style={{ width: 78 }} className="num sub-col-center">得分</th>
              <th style={{ width: 92 }} className="num sub-col-center">用时</th>
              <th style={{ width: 96 }} className="num sub-col-center">内存</th>
              <th style={{ width: 96 }} className="sub-col-center">语言</th>
              <th style={{ width: 132 }}>提交时间</th>
              {showRejudge ? <th style={{ width: 60 }} className="sub-col-center">操作</th> : null}
            </tr>
          </thead>
          <tbody>
            {loading && pageItems.length === 0 ? (
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={`skel-${i}`} className="sub-skel-tr" aria-hidden>
                  <td colSpan={9 + (showUser ? 1 : 0) + (showRejudge ? 1 : 0)} style={{ padding: 0 }}>
                    <div className="sub-skel-row">
                      <span className="sub-skel-cell" style={{ width: 36 }} />
                      <span className="sub-skel-cell" style={{ width: 280 }} />
                      {showUser ? <span className="sub-skel-cell" style={{ width: 150 }} /> : null}
                      <span className="sub-skel-cell" style={{ width: 72 }} />
                      <span className="sub-skel-cell" style={{ width: 58 }} />
                      <span className="sub-skel-cell" style={{ width: 66 }} />
                      <span className="sub-skel-cell" style={{ width: 86 }} />
                      <span className="sub-skel-cell" style={{ width: 128 }} />
                    </div>
                  </td>
                </tr>
              ))
            ) : pageItems.length ? pageItems.map((s, index) => {
              const submitter = userById.get(s.userId);
              const submitterName = submitter?.realName ?? s.userName ?? s.userId;
              const submitterAvatarText = submitter?.avatarText ?? s.userAvatar;
              const submitterAvatarUrl = submitter?.avatarUrl ?? s.avatarUrl;
              const submitterHref = profileHref(s.userId);
              const isActive = s.judgeStatus === 'queued' || s.judgeStatus === 'compiling' || s.judgeStatus === 'running';
              return (
                <tr key={s.id} className={`sub-tr ${verdictTone(s.verdict)} ${isActive ? 'active' : ''}`} onClick={() => onRowClick(s)}>
                  <td className="muted mono sub-index-cell">{(currentPage - 1) * effectivePageSize + index + 1}</td>
                  <td className="submission-title">
                    <div className="sub-problem-cell">
                      <div className="sub-problem-title">
                        <span className="prob-label">{getProblemLabel(s.problemId)}</span>
                        <TipLink className="title" href={problemLink?.(s) ?? problemHref('public', String(s.problemId))} text={submissionTitle(s)} onClick={(event) => event.stopPropagation()} />
                      </div>
                    </div>
                  </td>
                  {showUser ? (
                    <td>
                      <div className="submitter-cell">
                        <Avatar name={submitterName} avatarText={submitterAvatarText} avatarUrl={submitterAvatarUrl} size="sm" />
                        <div className="submitter-info">
                          {submitterHref ? (
                            <AppLink className="submitter-name" href={submitterHref} onClick={(event) => event.stopPropagation()}>{submitterName}</AppLink>
                          ) : <b>{submitterName}</b>}
                          {submitter?.studentNo ? <small>{submitter.studentNo}</small> : null}
                        </div>
                      </div>
                    </td>
                  ) : null}
                  <td className="submission-result">
                    <Badge tone={isActive ? 'pe' : verdictTone(s.verdict)}>{isActive ? '评测中' : verdictLabel(s.verdict)}</Badge>
                  </td>
                  <td className="num tabnum sub-col-center submission-score">{isActive || s.verdict === 'PENDING' || s.verdict === 'SUBMITTED' ? '—' : renderScoreCell(s.score)}</td>
                  <td className="num tabnum sub-col-center">{renderMetricCell(formatRuntime(s.timeMs))}</td>
                  <td className="num tabnum sub-col-center">{renderMetricCell(formatMemory(s.memoryKb))}</td>
                  <td className="mono sub-col-center submission-lang">{s.language}</td>
                  <td className="muted tabnum submission-date">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      {formatDate(s.submittedAt)}
                      {s.late ? <Badge tone="tle">逾期</Badge> : null}
                    </span>
                  </td>
                  {showRejudge ? (
                    <td className="sub-col-center submission-action">
                      {canRejudge(s) ? (
                        <Button className="btn-icon btn-sm btn-ghost" title="重判" onClick={(e) => { e.stopPropagation(); onRejudge?.(s); }}>
                          <RotateCcw width={14} height={14} />
                        </Button>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              );
            }) : hideEmptyState ? (
              <tr>
                <td colSpan={9 + (showUser ? 1 : 0) + (showRejudge ? 1 : 0)} style={{ padding: 0 }} />
              </tr>
            ) : (
              <tr>
                <td colSpan={9 + (showUser ? 1 : 0) + (showRejudge ? 1 : 0)} style={{ padding: 0 }}>
                  <EmptyState
                    title={isQuerying ? '没有符合条件的提交' : '暂无提交记录'}
                    detail={isQuerying ? '试试调整筛选条件或搜索关键词。' : '还没有人在这里提交过代码。'}
                    icon={isQuerying ? <SearchX /> : undefined}
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {(useServerPaging ? serverPage.total > 0 : displayRows.length > 0) ? (
        <Pagination
          page={currentPage}
          totalPages={totalPages}
          total={useServerPaging ? serverPage.total : displayRows.length}
          pageSize={effectivePageSize}
          onChange={useServerPaging ? serverPage.onChange : setPage}
          className="sub-table-footer"
          note={useServerPaging ? '' : (submissions.length !== displayRows.length ? `（总计 ${submissions.length} 条）` : '')}
        />
      ) : null}
    </>
  );
}

function verdictLabel(verdict: string) {
  const map: Record<string, string> = {
    AC: '通过', WA: '答案错', TLE: '超时', MLE: '超内存', RE: '运行错',
    CE: '编译错', PE: '格式错', OLE: '输出超限', SE: '系统错误',
    PA: '部分正确', PENDING: '评测中', SUBMITTED: '已提交', SKIPPED: '已取消',
  };
  return map[verdict] ?? verdict;
}

function verdictTone(verdict: string) {
  return verdict === 'AC' ? 'ac' : verdict === 'PE' ? 'pe' : verdict === 'CE' ? 'ce' : verdict === 'PA' ? 'pe' : (verdict === 'PENDING' || verdict === 'SUBMITTED' || verdict === 'SKIPPED') ? 'pending' : 'wa';
}

function formatDate(value: string) {
  return new Date(value).toLocaleString('zh-CN', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

function formatRuntime(value?: number) {
  return value === undefined || value === null ? null : { value: String(value), unit: 'ms' };
}

function formatMemory(value?: number) {
  return value === undefined || value === null ? null : { value: (value / 1024).toFixed(1), unit: 'MB' };
}

function renderMetricCell(metric: { value: string; unit: string } | null) {
  if (!metric) return <span className="sub-metric-empty">—</span>;
  return (
    <span className="sub-metric">
      <span className="sub-metric-value">{metric.value}</span>
      <span className="sub-metric-unit">{metric.unit}</span>
    </span>
  );
}

function renderScoreCell(score: number | null | undefined) {
  return (
    <span className="sub-score">
      <span className="sub-score-value">{score ?? '-'}</span>
      <span className="sub-score-unit">分</span>
    </span>
  );
}
