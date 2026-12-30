import { ListPlaceholder } from '../../shared/components/ListPlaceholder';
import { AppLink } from '../../shared/ui/AppLink';
import { Eye, EyeOff, FileText, FolderOpen, Info, Layers, Link2, Plus, SearchX, Send, ShieldCheck, Pencil, Tags, TrendingUp, Upload, CheckCircle2, XCircle, UserRound, Copy, Download} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { navigate } from '../../shared/lib/router';
import { FilterSelect } from '../../shared/components/FilterSelect';
import { Button, Card, CardHeader, ConfirmDialog, EmptyState, Pagination, SearchBox, TagList, useSearchKeywordState } from '../../shared/ui';
import type { Problem, User } from '../../shared/types';
import { problemCanonicalId, problemPublicCode } from '../../shared/lib/problemIdentity';
import { TagManageModal } from './components/TagManageModal';
import {
  ProblemMetric,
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

/** URL ?tab= 初始化（通知深链跳转：/admin/problems?tab=public 等）；tab 切换回写 URL */
type SuperTab = 'all' | 'public' | 'teacher' | 'admin' | 'review' | 'contest' | 'course' | 'practice';
type PortfolioTab = 'all' | 'personal' | 'public' | 'review' | 'contest' | 'course' | 'practice';
const SUPER_TABS = ['all', 'public', 'teacher', 'admin', 'review', 'contest', 'course', 'practice'];
const PORTFOLIO_TABS = ['all', 'personal', 'public', 'review', 'contest', 'course', 'practice'];
function tabFromUrl<T extends string>(valid: readonly string[], fallback: T): T {
  const t = new URLSearchParams(window.location.search).get('tab');
  return t && valid.includes(t) ? t as T : fallback;
}

/** context 题来源跳转：课程题（有 sourceCourseId/sourceAssignmentId）→ 作业编辑路由；练习克隆题 → 练习详情；比赛题 → 比赛详情 */
function contextSourceHref(problem: Problem): string {
  if (problem.sourceCourseId && problem.sourceAssignmentId) {
    return `/teacher/courses/${problem.sourceCourseId}/assignments/${problem.sourceAssignmentId}`;
  }
  if (problem.sourceContextType === 'practice') {
    return `/practices/${problem.sourceContextId ?? ''}`;
  }
  return `/contests/${problem.sourceContextId ?? ''}`;
}

export function ManageProblems({ config, user, toast }: Props) {
  const { capabilities, metrics } = config;
  const [superTab, setSuperTab] = useState<SuperTab>(() => tabFromUrl(SUPER_TABS, 'all'));
  const [portfolioTab, setPortfolioTab] = useState<PortfolioTab>(() => tabFromUrl(PORTFOLIO_TABS, 'all'));
  const changeTab = (tab: SuperTab | PortfolioTab) => {
    if (config.scope === 'super') setSuperTab(tab as SuperTab); else setPortfolioTab(tab as PortfolioTab);
    const url = new URL(window.location.href);
    if (tab === 'all') url.searchParams.delete('tab'); else url.searchParams.set('tab', tab);
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  };
  const [tagManageOpen, setTagManageOpen] = useState(false);
  // docs/19：服务端分页 + 搜索（tab 维度由后端过滤，KPI/tab 计数由后端 counts 聚合）
  const activeTab = config.scope === 'super' ? superTab : portfolioTab;
  const { inputValue: searchInput, keyword: searchKeyword, setInputValue: setSearchInput, commitKeyword: commitSearchKeyword } = useSearchKeywordState();
  const [difficulty, setDifficulty] = useState('all');
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const logic = useManageProblems(user, toast, config.routeOwner, config.manageScope, {
    tab: activeTab,
    search: searchKeyword,
    difficulty: difficulty === 'all' ? undefined : difficulty,
    pageNo: page,
    pageSize,
  });
  useEffect(() => { setPage(1); }, [superTab, portfolioTab, searchKeyword, difficulty]);
  const superPublicCount = logic.publicCount;
  const superTeacherCount = logic.teacherCount;
  const superAdminCount = logic.adminCount;
  const portfolioPersonalCount = logic.personalCount;
  const portfolioPublicCount = logic.publicCount;
  const emptyStateTitle = config.scope === 'super'
    ? ({
      public: '当前没有已公开到公共题库的题目',
      teacher: '当前没有教师域题目',
      admin: '当前没有管理员域题目',
      review: '当前没有待审核的公开申请',
      contest: '当前没有比赛题目',
      course: '当前没有课程题目',
      practice: '当前没有练习题目',
      all: '当前还没有全站题目',
    } as const)[superTab]
    : ({
      personal: '当前没有个人题目',
      public: '当前没有已公开到公共题库的题目',
      review: '当前没有待审核的公开申请',
      contest: '当前没有比赛题目',
      course: '当前没有课程题目',
      practice: '当前没有练习题目',
      all: '当前还没有题目',
    } as const)[portfolioTab];
  const emptyStateDetail = config.scope === 'super'
    ? ({
      public: '审核通过或被设为公共可见的题目会出现在这里。',
      teacher: '教师域创建的题目会出现在这里。',
      admin: '管理员域创建的题目会出现在这里。',
      review: '教师或管理员提交公开申请后会出现在这里。',
      contest: '全站比赛/活动中新建的题目会出现在这里。',
      course: '全站课程作业/考试中新建的题目会出现在这里。',
      practice: '全站练习场中新建的题目会出现在这里。',
      all: '全站任意域创建的题目都会汇总在这里。',
    } as const)[superTab]
    : ({
      personal: '在当前角色菜单下新建的私有题目会出现在这里。',
      public: '公开审核通过或被设为公开后的题目会出现在这里。',
      review: '提交公开申请后，等待审核的题目会出现在这里。',
      contest: '你在比赛/活动中新建的题目会出现在这里。',
      course: '你在课程作业/考试中新建的题目会出现在这里。',
      practice: '你在练习场中新建的题目会出现在这里。',
      all: '当前角色域下的全部题目都会汇总在这里。',
    } as const)[portfolioTab];
  // 仅关键词 + 难度下拉筛选视为“搜/筛无结果”；分类 tab 不算筛选（保留各分类领域文案）
  const isQuerying = !!searchKeyword || difficulty !== 'all';

  return (
    <div>
      {/* ── Page Head ── */}
      <div className="page-head">
        <div className="copy">
          <h2>{config.title}</h2>
          <p>{config.subtitle}</p>
        </div>
        <div className="head-actions">
          {config.scope === 'super' ? (
            <>
              <Button className="btn-ghost btn-sm" icon={<Tags />} onClick={() => setTagManageOpen(true)}>标签管理</Button>
              <Button className="btn-ghost btn-sm" icon={<Upload />}>批量导入</Button>
            </>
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
      </div>

      {/* ── KPI 卡片 ── */}
      <div className="metric-grid">
        {metrics(logic).map((m) => (
          <ProblemMetric key={m.label} icon={m.icon} label={m.label} value={m.value} />
        ))}
      </div>

      {/* ── Toolbar：开关 Tabs（左） + 难度筛选/搜索（右） ── */}
      <div className="toolbar problem-manage-toolbar">
        {config.scope === 'super' ? (
          <div className="tabs problem-manage-tabs tab-wrap">
            <button className={superTab === 'all' ? 'active' : ''} onClick={() => changeTab('all')}>
              All
              <span className="cnt">{logic.totalCount}</span>
            </button>
            <button className={superTab === 'public' ? 'active' : ''} onClick={() => changeTab('public')}>
              公开
              <span className="cnt">{superPublicCount}</span>
            </button>
            <button className={superTab === 'teacher' ? 'active' : ''} onClick={() => changeTab('teacher')}>
              教师
              <span className="cnt">{superTeacherCount}</span>
            </button>
            <button className={superTab === 'admin' ? 'active' : ''} onClick={() => changeTab('admin')}>
              管理员
              <span className="cnt">{superAdminCount}</span>
            </button>
            <button className={superTab === 'review' ? 'active' : ''} onClick={() => changeTab('review')}>
              待审核
              <span className={`cnt ${logic.pendingCount > 0 ? 'cnt-danger' : ''}`}>{logic.pendingCount}</span>
            </button>
            <button className={superTab === 'contest' ? 'active' : ''} onClick={() => changeTab('contest')}>
              比赛
              <span className="cnt">{logic.contextContestCount}</span>
            </button>
            <button className={superTab === 'course' ? 'active' : ''} onClick={() => changeTab('course')}>
              课程
              <span className="cnt">{logic.contextCourseCount}</span>
            </button>
            <button className={superTab === 'practice' ? 'active' : ''} onClick={() => changeTab('practice')}>
              练习
              <span className="cnt">{logic.contextPracticeCount}</span>
            </button>
          </div>
        ) : config.scope === 'teacher' || config.scope === 'admin' ? (
          <div className="tabs problem-manage-tabs tab-wrap">
            <button className={portfolioTab === 'all' ? 'active' : ''} onClick={() => changeTab('all')}>
              All
              <span className="cnt">{logic.totalCount}</span>
            </button>
            <button className={portfolioTab === 'personal' ? 'active' : ''} onClick={() => changeTab('personal')}>
              个人
              <span className="cnt">{portfolioPersonalCount}</span>
            </button>
            <button className={portfolioTab === 'public' ? 'active' : ''} onClick={() => changeTab('public')}>
              公开
              <span className="cnt">{portfolioPublicCount}</span>
            </button>
            <button className={portfolioTab === 'review' ? 'active' : ''} onClick={() => changeTab('review')}>
              待审核
              <span className={`cnt ${logic.pendingCount > 0 ? 'cnt-danger' : ''}`}>{logic.pendingCount}</span>
            </button>
            {config.scope === 'admin' ? (
              <>
                <button className={portfolioTab === 'contest' ? 'active' : ''} onClick={() => changeTab('contest')}>
                  比赛
                  <span className="cnt">{logic.contextContestCount}</span>
                </button>
                <button className={portfolioTab === 'practice' ? 'active' : ''} onClick={() => changeTab('practice')}>
                  练习
                  <span className="cnt">{logic.contextPracticeCount}</span>
                </button>
              </>
            ) : null}
            {config.scope === 'teacher' ? (
              <button className={portfolioTab === 'course' ? 'active' : ''} onClick={() => changeTab('course')}>
                课程
                <span className="cnt">{logic.contextCourseCount}</span>
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="toolbar-right">
          <FilterSelect icon={<Layers />} label="难度" value={difficulty} onChange={(v) => { setDifficulty(v); setPage(1); }} options={[
            { value: 'all', label: '全部难度' },
            { value: 'easy', label: '简单' },
            { value: 'mid', label: '中等' },
            { value: 'hard', label: '困难' },
          ]} />
          <SearchBox
            value={searchInput}
            onChange={setSearchInput}
            onSearch={(kw) => { commitSearchKeyword(kw); setPage(1); }}
            live
            placeholder="搜索题目 / 题号…"
          />
          <span className="muted t-sm">{logic.total} 道</span>
        </div>
      </div>

      {/* ── Split / Table ── */}
      <div>
        <Card className="card-list-card">
          <CardHeader
            title="题目列表"
            icon={<Layers style={{ color: 'var(--brand)' }} />}
            action={activeTab === 'all' ? (
              <span className="muted t-sm" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <Info size={13} />不含比赛/课程中新建的题目
              </span>
            ) : undefined}
          />
          <div className="problem-manage-table-wrap">
            {logic.request.failed || (logic.request.loading && !logic.items.length) ? (
              <ListPlaceholder request={logic.request} layout="table" />
            ) : logic.items.length > 0 ? (
              <div className="card-row-list">
                {logic.items.map((problem) => (
                  <div key={problem.id} className="card-row">
                    <div className="card-row-main">
                    <div className="card-row-title">
                      {problem.kind === 'context' ? (
                        <span className="title">{problem.title}</span>
                      ) : (
                        <AppLink className="title" href={`/problems/${problemCanonicalId(problem)}`}>{problem.title}</AppLink>
                      )}
                      <span className={`diff ${problem.difficulty}`}>{diffName(problem.difficulty)}</span>
                      {problem.kind !== 'context' ? (
                        <span className="title-status"><ProblemStatus problem={problem} /></span>
                      ) : null}
                    </div>
                    <div className="card-row-meta">
                      <span className="mono muted">{problemPublicCode(problem)}</span>
                      {problem.kind !== 'context' ? config.renderDomainCell(problem) : null}
                      {problem.kind === 'context' && problem.sourceTitle ? (
                        <AppLink className="card-meta-item" style={{ color: 'var(--brand)' }}
                          href={contextSourceHref(problem)}
                          onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigate(contextSourceHref(problem)); }}>
                          <FolderOpen size={13} />{problem.sourceCourseId ? '课程' : problem.sourceContextType === 'practice' ? '练习' : '比赛'} · {problem.sourceTitle}
                        </AppLink>
                      ) : null}
                      {problem.tags?.length ? <TagList tags={problem.tags} /> : null}
                      <span className="card-meta-item"><Send size={13} />{problem.submissions} 提交</span>
                      <span className="card-meta-item"><TrendingUp size={13} />{problem.acceptance.toFixed(1)}% 通过率</span>
                      <span className="card-meta-item"><Link2 size={13} />{problem.referenceCount ?? 0} 引用</span>
                      {problem.ownerRealName || problem.ownerUsername ? <span className="card-meta-item"><UserRound size={13} />{problem.ownerRealName || problem.ownerUsername}</span> : null}
                    </div>
                  </div>
                  <div className="card-row-side">
                    {problem.kind !== 'context' ? (
                      <span className="side-status"><ProblemStatus problem={problem} /></span>
                    ) : null}
                    <ProblemActions problem={problem} config={config} toast={toast} refresh={logic.refresh} />
                  </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                title={isQuerying ? '没有符合条件的题目' : emptyStateTitle}
                detail={isQuerying ? '请调整筛选条件或清空搜索。' : emptyStateDetail}
                icon={isQuerying ? <SearchX /> : undefined}
              />
            )}
          </div>
        </Card>
        {/* 分页用当前查询的筛选后 total（logic.total），KPI 的 totalCount 是全量聚合、不带搜索/难度筛选 */}
        <Pagination page={page} totalPages={Math.max(1, Math.ceil(logic.total / pageSize))} total={logic.total} pageSize={pageSize} onChange={setPage} />
      </div>

      <TagManageModal open={tagManageOpen} onClose={() => setTagManageOpen(false)} toast={toast} />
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
  const [confirm, setConfirm] = useState<null | { title: string; detail: string; confirmText: string; danger?: boolean; action: () => Promise<void> }>(null);

  const runAction = (title: string, detail: string, confirmText: string, danger: boolean | undefined, action: () => Promise<void>) => {
    setConfirm({ title, detail, confirmText, danger, action });
  };

  return (
    <>
      <div className="row-actions">
        {problem.testcaseId ? (
          <Button className="btn-sm btn-ghost" icon={<Download />}
            title="下载测试样例包（.in/.out + mate.json）"
            onClick={async () => {
              try { await api.downloadTestcase(problem.testcaseId!); toast('success', '测试样例包已开始下载'); }
              catch (e) { toast('error', (e as Error).message); }
            }}>下载样例</Button>
        ) : null}
        {problem.kind === 'context' && config.manageScope ? (
          <Button className="btn-sm btn-ghost" icon={<Copy />}
            onClick={() => runAction(
              '复制到我的题库',
              `将「${problem.title}」复制为独立题库题（归属${config.manageScope === 'teacher' ? '教师域' : '管理员域'}），原比赛/课程题不受影响。`,
              '确认复制',
              undefined,
              async () => { await api.copyProblemToAsset(problem.id, config.manageScope); toast('success', '已复制到我的题库'); refresh(); },
            )}>复制到题库</Button>
        ) : null}
        {capabilities.canPublish && problem.status === 'draft' && problem.kind !== 'context' ? (
          <Button className="btn-sm btn-ac" icon={<FileText />}
            onClick={() => runAction(
              '发布题目',
              `发布「${problem.title}」后将对范围内用户可见，发布后可下架但不可删除。`,
              '确认发布',
              undefined,
              async () => { await api.publishProblem(problem.id); toast('success', '已发布'); refresh(); },
            )}>发布</Button>
        ) : null}

        {capabilities.canSubmitForReview && problem.kind !== 'context' && canSubmitPublicReview(problem) ? (
          <Button className="btn-sm btn-ghost" icon={<ShieldCheck />}
            onClick={async () => {
              try { await api.submitProblemForReview(problem.id); toast('success', '已提交公共题库审核'); refresh(); }
              catch (e) { toast('error', (e as Error).message); }
            }}>申请公开</Button>
        ) : null}

        {capabilities.canReview && problem.reviewStatus === 'pending' ? (
          <>
          <Button className="btn-sm btn-ac" icon={<CheckCircle2 />}
            onClick={() => runAction(
              '审核通过',
                `通过后「${problem.title}」将纳入公共题库，所有用户可看到并作答。`,
                '确认通过',
                undefined,
                async () => { await api.reviewProblem(problem.id, true); toast('success', '已纳入公共题库'); refresh(); },
              )}>通过</Button>
          <Button className="btn-sm btn-ghost" icon={<XCircle />}
            onClick={() => runAction(
              '驳回审核',
                `驳回「${problem.title}」的公共题库申请，题目保持私有。`,
                '确认驳回',
                undefined,
                async () => { await api.reviewProblem(problem.id, false); toast('success', '已驳回'); refresh(); },
              )}>驳回</Button>
          </>
        ) : null}

        {config.scope === 'super' && problem.kind === 'asset' && problem.status === 'published' && problem.reviewStatus !== 'pending' ? (
          <Button className="btn-sm btn-ghost" icon={problem.assetScope === 'public' ? <EyeOff /> : <Eye />}
            onClick={() => runAction(
              problem.assetScope === 'public' ? '移出公共题库' : '设为公共可见',
              problem.assetScope === 'public'
                ? `将「${problem.title}」移出公共题库，普通用户将不可再访问。`
                : `将「${problem.title}」设为公共题库可见，所有用户可看到并作答。`,
              problem.assetScope === 'public' ? '确认移出' : '确认设为公共',
              undefined,
              async () => {
                await api.setProblemPublicVisibility(problem.id, problem.assetScope !== 'public');
                toast('success', problem.assetScope === 'public' ? '已移出公共题库' : '已设为公共题库可见');
                refresh();
              },
            )}>
            {problem.assetScope === 'public' ? '隐藏公共可见性' : '设为公共可见'}
          </Button>
        ) : null}

        {problem.kind !== 'context' ? (
          <Button className="btn-sm btn-ghost" icon={<Eye />} onClick={() => { navigate(`/problems/${problemCanonicalId(problem)}`); }}>查看</Button>
        ) : null}
        {capabilities.canEdit(problem) && problem.kind !== 'context' ? (
          <Button className="btn-sm btn-ghost" icon={<Pencil />}
            onClick={() => navigate(buildProblemEditPath(config.scope, problem.id))}>编辑</Button>
        ) : null}
      </div>

      <ConfirmDialog
        open={confirm != null}
        title={confirm?.title ?? ''}
        detail={confirm?.detail ?? ''}
        confirmText={confirm?.confirmText}
        danger={confirm?.danger}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          const action = confirm?.action;
          setConfirm(null);
          if (!action) return;
          try { await action(); }
          catch (e) { toast('error', (e as Error).message); }
        }}
      />
    </>
  );
}

function diffName(diff: string) {
  return ({ easy: '简单', mid: '中等', hard: '困难' } as Record<string, string>)[diff] ?? diff;
}
