import { Eye, EyeOff, FileText, Plus, ShieldCheck, SquarePen, Upload, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../../shared/api';
import { navigate } from '../../shared/lib/router';
import { Button, Card, EmptyState } from '../../shared/ui';
import type { Problem, User } from '../../shared/types';
import { problemCanonicalId } from '../../shared/lib/problemIdentity';
import {
  ProblemIdentityCell,
  ProblemMetric,
  ProblemMetrics,
  ProblemOwnerCell,
  ProblemStatus,
  canSubmitPublicReview,
} from './components/problemManageCells';
import { buildProblemCreatePath, buildProblemEditPath } from './editorRoutes';
import type { ManageProblemsConfig } from './manageProblemsConfig';
import { useManageProblems } from './manageProblemsLogic';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

interface Props {
  config: ManageProblemsConfig;
  user: User;
  toast: ToastFn;
}

/**
 * 题目管理页共享主组件 — 三角色共用。
 *
 * 所有差异点由 config 驱动：能力（capabilities）、KPI（metrics）、
 * 第 4 列（renderDomainCell）等。
 */
export function ManageProblems({ config, user, toast }: Props) {
  const logic = useManageProblems(user, toast, config.routeOwner, config.manageScope);
  const { capabilities, metrics } = config;
  const [superTab, setSuperTab] = useState<'all' | 'public' | 'teacher' | 'admin' | 'review'>('all');
  const [portfolioTab, setPortfolioTab] = useState<'all' | 'personal' | 'public' | 'review'>('all');
  // docs/19：本地搜索 + 本地分页（tab 过滤结果内，数据量中等）
  const [searchKeyword, setSearchKeyword] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const displayProblems = useMemo(() => {
    if (config.scope === 'super') {
      switch (superTab) {
        case 'public':
          return logic.problems.filter((problem) => problem.kind === 'asset' && problem.assetScope === 'public');
        case 'teacher':
          return logic.problems.filter((problem) => problem.ownerType === 'teacher');
        case 'admin':
          return logic.problems.filter((problem) => problem.ownerType === 'admin');
        case 'review':
          return logic.problems.filter((problem) => problem.reviewStatus === 'pending');
        case 'all':
        default:
          return logic.problems;
      }
    }
    switch (portfolioTab) {
      case 'personal':
        return logic.problems.filter((problem) => problem.assetScope !== 'public' && problem.reviewStatus !== 'pending');
      case 'public':
        return logic.problems.filter((problem) => problem.assetScope === 'public');
      case 'review':
        return logic.problems.filter((problem) => problem.reviewStatus === 'pending');
      case 'all':
      default:
        return logic.problems;
    }
  }, [config.scope, logic.problems, portfolioTab, superTab]);
  // 本地搜索（标题/题号）→ 本地分页
  const searched = useMemo(() => {
    const kw = searchKeyword.trim().toLowerCase();
    if (!kw) return displayProblems;
    return displayProblems.filter((p) => {
      const title = `${p.title ?? ''} ${p.problemId ?? ''} ${p.aliasTitle ?? ''}`.toLowerCase();
      return title.includes(kw);
    });
  }, [displayProblems, searchKeyword]);
  const pageItems = searched.slice((page - 1) * pageSize, page * pageSize);
  useEffect(() => { setPage(1); }, [superTab, portfolioTab, searchKeyword]);
  const superPublicCount = logic.problems.filter((problem) => problem.kind === 'asset' && problem.assetScope === 'public').length;
  const superTeacherCount = logic.problems.filter((problem) => problem.ownerType === 'teacher').length;
  const superAdminCount = logic.problems.filter((problem) => problem.ownerType === 'admin').length;
  const portfolioPersonalCount = logic.problems.filter((problem) => problem.assetScope !== 'public' && problem.reviewStatus !== 'pending').length;
  const portfolioPublicCount = logic.problems.filter((problem) => problem.assetScope === 'public').length;
  const emptyStateTitle = config.scope === 'super'
    ? ({
      public: '当前没有已公开到公共题库的题目',
      teacher: '当前没有教师域题目',
      admin: '当前没有管理员域题目',
      review: '当前没有待审核的公开申请',
      all: '当前还没有全站题目',
    } as const)[superTab]
    : ({
      personal: '当前没有个人题目',
      public: '当前没有已公开到公共题库的题目',
      review: '当前没有待审核的公开申请',
      all: '当前还没有题目',
    } as const)[portfolioTab];
  const emptyStateDetail = config.scope === 'super'
    ? ({
      public: '审核通过或被设为公共可见的题目会出现在这里。',
      teacher: '教师域创建的题目会出现在这里。',
      admin: '管理员域创建的题目会出现在这里。',
      review: '教师或管理员提交公开申请后会出现在这里。',
      all: '全站任意域创建的题目都会汇总在这里。',
    } as const)[superTab]
    : ({
      personal: '在当前角色菜单下新建的私有题目会出现在这里。',
      public: '公开审核通过或被设为公开后的题目会出现在这里。',
      review: '提交公开申请后，等待审核的题目会出现在这里。',
      all: '当前角色域下的全部题目都会汇总在这里。',
    } as const)[portfolioTab];

  return (
    <div>
      {/* ── Page Head ── */}
      <div className="page-head">
        <div className="copy">
          <h2>{config.title}</h2>
          <p>{config.subtitle}</p>
        </div>
        {config.scope === 'super' ? (
          <Button className="btn-ghost btn-sm" icon={<Upload />}>批量导入</Button>
        ) : null}
        {capabilities.canCreate ? (
          <Button
            className="btn-primary btn-sm"
            icon={<Plus />}
            onClick={() => {
              if (!config.manageScope) return;
              navigate(buildProblemCreatePath(config.manageScope));
            }}
          >
            新建题目
          </Button>
        ) : null}
      </div>

      {/* ── KPI 卡片 ── */}
      <div className="metric-grid">
        {metrics(logic).map((m) => (
          <ProblemMetric key={m.label} icon={m.icon} label={m.label} value={m.value} />
        ))}
      </div>

      {/* ── Toolbar ── */}
      {config.scope === 'super' ? (
        <div className="toolbar problem-manage-toolbar">
          <div className="tabs problem-manage-tabs">
            <button className={superTab === 'all' ? 'active' : ''} onClick={() => setSuperTab('all')}>
              All
              <span className="cnt">{logic.total}</span>
            </button>
            <button className={superTab === 'public' ? 'active' : ''} onClick={() => setSuperTab('public')}>
              已公开
              <span className="cnt">{superPublicCount}</span>
            </button>
            <button className={superTab === 'teacher' ? 'active' : ''} onClick={() => setSuperTab('teacher')}>
              教师题目
              <span className="cnt">{superTeacherCount}</span>
            </button>
            <button className={superTab === 'admin' ? 'active' : ''} onClick={() => setSuperTab('admin')}>
              管理员题目
              <span className="cnt">{superAdminCount}</span>
            </button>
            <button className={superTab === 'review' ? 'active' : ''} onClick={() => setSuperTab('review')}>
              待审核申请
              <span className={`cnt ${logic.pendingCount > 0 ? 'cnt-danger' : ''}`}>{logic.pendingCount}</span>
            </button>
          </div>
        </div>
      ) : config.scope === 'teacher' || config.scope === 'admin' ? (
        <div className="toolbar problem-manage-toolbar">
          <div className="tabs problem-manage-tabs">
            <button className={portfolioTab === 'all' ? 'active' : ''} onClick={() => setPortfolioTab('all')}>
              All
              <span className="cnt">{logic.total}</span>
            </button>
            <button className={portfolioTab === 'personal' ? 'active' : ''} onClick={() => setPortfolioTab('personal')}>
              个人题目
              <span className="cnt">{portfolioPersonalCount}</span>
            </button>
            <button className={portfolioTab === 'public' ? 'active' : ''} onClick={() => setPortfolioTab('public')}>
              已公开
              <span className="cnt">{portfolioPublicCount}</span>
            </button>
            <button className={portfolioTab === 'review' ? 'active' : ''} onClick={() => setPortfolioTab('review')}>
              待审核申请
              <span className={`cnt ${logic.pendingCount > 0 ? 'cnt-danger' : ''}`}>{logic.pendingCount}</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* ── Split / Table ── */}
      <div>
        <div className="toolbar contest-manage-toolbar">
          <SearchBox
            value={searchKeyword}
            onChange={setSearchKeyword}
            onSearch={setSearchKeyword}
            placeholder="搜索题目 / 题号…"
            className="sb-wide"
          />
          <span className="muted t-sm">{searched.length} 道</span>
        </div>
        <Card>
          <div className="problem-manage-table-wrap">
            {pageItems.length > 0 ? (
              <table className="table problem-manage-table">
                <colgroup>
                  <col className="col-problem" />
                  <col className="col-owner" />
                  <col className="col-diff" />
                  <col className="col-status" />
                  <col className="col-domain" />
                  <col className="col-metrics" />
                  <col className="col-actions" />
                </colgroup>
                <thead>
                  <tr>
                    <th>题目</th>
                    <th>归属用户</th>
                    <th>难度</th>
                    <th>状态</th>
                    <th>{config.domainColumnLabel}</th>
                    <th>概览</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((problem) => (
                    <tr key={problem.id}>
                      <td><ProblemIdentityCell problem={problem} /></td>
                      <td><ProblemOwnerCell problem={problem} /></td>
                      <td><span className={`diff ${problem.difficulty}`}>{diffName(problem.difficulty)}</span></td>
                      <td><ProblemStatus problem={problem} /></td>
                      <td>{config.renderDomainCell(problem)}</td>
                      <td><ProblemMetrics problem={problem} /></td>
                      <td>
                        <ProblemActions problem={problem} config={config} toast={toast} refresh={logic.refresh} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <EmptyState title={emptyStateTitle} detail={emptyStateDetail} />
            )}
          </div>
          <Pagination page={page} totalPages={Math.max(1, Math.ceil(searched.length / pageSize))} total={searched.length} pageSize={pageSize} onChange={setPage} />
        </Card>
      </div>

    </div>
  );
}

/** 操作列 — 按 capabilities 决定显示哪个按钮，由题目状态+角色能力共同决定 */
function ProblemActions({
  problem,
  config,
  toast,
  refresh,
}: {
  problem: Problem;
  config: ManageProblemsConfig;
  toast: ToastFn;
  refresh: () => void;
}) {
  const { capabilities } = config;
  return (
    <div className="row-actions">
      <Button className="btn-icon btn-sm btn-ghost" title="查看" icon={<Eye />}
        onClick={() => { navigate(`/problems/${problemCanonicalId(problem)}`); }} />

      {capabilities.canEdit(problem) ? (
        <Button className="btn-icon btn-sm btn-ghost" title="编辑" icon={<SquarePen />}
          onClick={() => navigate(buildProblemEditPath(config.scope, problem.id))} />
      ) : null}

      {capabilities.canPublish && problem.status === 'draft' ? (
        <Button className="btn-sm btn-ac" icon={<FileText />}
          onClick={async () => {
            try { await api.publishProblem(problem.id); toast('success', '已发布'); refresh(); }
            catch (e) { toast('error', (e as Error).message); }
          }}>发布</Button>
      ) : null}

      {capabilities.canSubmitForReview && canSubmitPublicReview(problem) ? (
        <Button className="btn-sm btn-ghost" icon={<ShieldCheck />}
          onClick={async () => {
            try { await api.submitProblemForReview(problem.id); toast('success', '已提交公共题库审核'); refresh(); }
            catch (e) { toast('error', (e as Error).message); }
          }}>申请公开</Button>
      ) : null}

      {capabilities.canReview && problem.reviewStatus === 'pending' ? (
        <>
          <Button className="btn-sm btn-ac" icon={<ShieldCheck />}
            onClick={async () => {
              try { await api.reviewProblem(problem.id, true); toast('success', '已纳入公共题库'); refresh(); }
              catch (e) { toast('error', (e as Error).message); }
            }}>通过</Button>
          <Button className="btn-sm btn-ghost" icon={<X />}
            onClick={async () => {
              try { await api.reviewProblem(problem.id, false); toast('success', '已驳回'); refresh(); }
              catch (e) { toast('error', (e as Error).message); }
            }}>驳回</Button>
        </>
      ) : null}

      {config.scope === 'super' && problem.kind === 'asset' && problem.status === 'published' && problem.reviewStatus !== 'pending' ? (
        <Button className={problem.assetScope === 'public' ? 'btn-sm btn-ghost' : 'btn-sm btn-soft'} icon={problem.assetScope === 'public' ? <EyeOff /> : <Eye />}
          onClick={async () => {
            try {
              await api.setProblemPublicVisibility(problem.id, problem.assetScope !== 'public');
              toast('success', problem.assetScope === 'public' ? '已移出公共题库' : '已设为公共题库可见');
              refresh();
            } catch (e) { toast('error', (e as Error).message); }
          }}>
          {problem.assetScope === 'public' ? '隐藏公共可见性' : '设为公共可见'}
        </Button>
      ) : null}
    </div>
  );
}

function diffName(diff: string) {
  return ({ easy: '简单', mid: '中等', hard: '困难' } as Record<string, string>)[diff] ?? diff;
}
