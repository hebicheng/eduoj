import { actionError } from '../../shared/api/http';
import { RequestFailure } from '../../shared/components/RequestFailure';
import { SkeletonBar } from '../../shared/ui/Skeleton';
import { useState } from 'react';
import { CheckCircle2, Clock, Percent, SearchX, Send, X } from 'lucide-react';
import { api } from '../../shared/api';
import { Badge, Button, Card, CardHeader, EmptyState } from '../../shared/ui';
import type { Submission, User } from '../../shared/types';
import { SubmissionTable } from '../../shared/components/SubmissionTable';
import { SubmissionDetailDrawer } from '../../shared/components/SubmissionDetailDrawer';
import { useSubmissionCenter } from './useSubmissionCenter';
import { hasCapability } from '../../shared/auth/policy';
import { sameProblem } from '../../shared/lib/problemIdentity';

/**
 * 全站提交中心 — 类似 LeetCode Submissions / Codeforces Status。
 * 所有用户可浏览列表；详情/代码仅本人+管理员；重判仅题目拥有者+超管。
 */
export function SubmissionsPage({ user }: { user: User | null }) {
  // 筛选模式: 'all' 看全部 | 'mine' 看自己的
  const [mode, setMode] = useState<'all' | 'mine'>('all');
  const [filter, setFilter] = useState<{ verdict?: string; keyword?: string }>({});
  const [selected, setSelected] = useState<Submission | null>(null);
  const [rejudgeError, setRejudgeError] = useState('');
  const [rejudgeTarget, setRejudgeTarget] = useState<Submission | null>(null);

  const { submissions, problems, loading, error, stats, refresh, upsertSubmission, pageNo, setPageNo, total, pageSize } = useSubmissionCenter({
    currentUser: user, mine: mode === 'mine', filter,
  });

  const title = mode === 'mine' ? '我的提交' : '提交中心';
  const subtitle = mode === 'mine'
    ? '查看自己在公开题库的提交记录'
    : '公开题库提交 · 所有用户可见';

  const canRejudgeAny = user != null && hasCapability(user, 'problem.manage.all');

  const handleRejudge = async (sub: Submission) => {
    setRejudgeError('');
    setRejudgeTarget(sub);
  };

  const confirmRejudge = async () => {
    if (!rejudgeTarget) return;
    const target = rejudgeTarget;
    try {
      await api.rejudgeSubmission(target.id);
      setRejudgeTarget(null);
      // 原地更新: 重置为 queued 状态(不刷新整页)
      upsertSubmission({ ...target, verdict: 'PENDING', score: undefined, judgeStatus: 'queued' });
      // 异步获取最新状态(如果已终态则更新, blank 题同步完成)
      fetchLatestStatus(target.id);
    } catch (error) {
      setRejudgeError(actionError(error, '重判失败，请稍后重试'));
    }
  };

  const fetchLatestStatus = async (id: string) => {
    try {
      const detail = await api.getSubmission(id);
      upsertSubmission(detail);
    } catch { /* ignore */ }
  };

  return (
    <div className="submissions-page">
      {/* 页面头部: 标题 + 全部/我的开关(水平, 复用 .page-head 风格) */}
      <div className="page-head">
        <div className="copy">
          <h2>{title}</h2>
          <p>{subtitle}{stats.total > 0 && !loading && !error ? ` · 共 ${stats.total} 条` : ''}</p>
        </div>
        <div className="sub-mode-segment">
          <button className={mode === 'all' ? 'active' : ''} onClick={() => setMode('all')}>全部</button>
          {user ? <button className={mode === 'mine' ? 'active' : ''} onClick={() => setMode('mine')}>我的</button> : null}
        </div>
      </div>

      {error ? <RequestFailure resource="提交记录" error={error} retry={refresh} /> : <>
      <div className="sub-stats-row">
        <div className="stat-card">
          <span className="stat-ico"><Send width={16} height={16} /></span>
          <div className="stat-b"><span className="stat-val">{loading && !submissions.length ? <SkeletonBar width={46} height={22} /> : stats.total}</span><span className="stat-lbl">总提交</span></div>
        </div>
        <div className="stat-card">
          <span className="stat-ico ac"><CheckCircle2 width={16} height={16} /></span>
          <div className="stat-b"><span className="stat-val">{loading && !submissions.length ? <SkeletonBar width={46} height={22} /> : stats.accepted}</span><span className="stat-lbl">通过 (AC)</span></div>
        </div>
        <div className="stat-card">
          <span className="stat-ico info"><Percent width={16} height={16} /></span>
          <div className="stat-b"><span className="stat-val">{loading && !submissions.length ? <SkeletonBar width={46} height={22} /> : `${stats.acceptanceRate}%`}</span><span className="stat-lbl">通过率</span></div>
        </div>
        <div className="stat-card">
          <span className="stat-ico tle"><Clock width={16} height={16} /></span>
          <div className="stat-b"><span className="stat-val">{loading && !submissions.length ? <SkeletonBar width={46} height={22} /> : stats.today}</span><span className="stat-lbl">今日</span></div>
        </div>
      </div>

      {/* 提交表格(服务端分页) */}
      <Card className="list-card">
        <CardHeader title="提交记录" icon={<Send style={{ color: 'var(--brand)' }} />} />
        <SubmissionTable
          submissions={submissions}
          problems={problems}
          showUser
          showFilters
          pageSize={20}
          loading={loading}
          currentUser={user}
          showRejudge={canRejudgeAny || user != null}
          onRowClick={setSelected}
          onRejudge={handleRejudge}
          showProblemFilter={false}
          hideEmptyState
          serverPage={{ pageNo, pageSize, total, onChange: setPageNo }}
          onFilterChange={(filters) => { setFilter(filters); setPageNo(1); }}
        />
        {(!loading && submissions.length === 0 && !error) ? (
          <EmptyState
            title={filter.verdict || filter.keyword ? '没有符合条件的提交' : '暂无提交记录'}
            detail={filter.verdict || filter.keyword ? '调整筛选条件或清空搜索。' : '还没有人在这里提交过代码。'}
            icon={filter.verdict || filter.keyword ? <SearchX /> : <Send />}
          />
        ) : null}
      </Card>
      </>}

      {/* 详情抽屉 */}
      <SubmissionDetailDrawer
        submission={selected}
        onClose={() => setSelected(null)}
        titlePrefix="提交"
        problem={selected ? problems.find((p) => sameProblem(p, selected.problemId)) ?? null : null}
        user={null}
        currentUser={user}
        onRejudge={handleRejudge}
      />

      {/* 重判确认弹窗 */}
      {rejudgeTarget ? (
        <div className="overlay" onClick={() => setRejudgeTarget(null)}>
          <div className="rejudge-modal" onClick={(e) => e.stopPropagation()}>
            <div className="rejudge-modal-hd">
              <h3>确认重判</h3>
              <Button className="btn-icon btn-sm btn-ghost" icon={<X />} onClick={() => setRejudgeTarget(null)} />
            </div>
            <div className="rejudge-modal-bd">
              <p>确认重判提交 <b>{rejudgeTarget.id}</b>？</p>
              <p className="muted t-sm">题目: {problems.find((p) => sameProblem(p, rejudgeTarget.problemId))?.title ?? rejudgeTarget.problemId}</p>
              <p className="muted t-sm">当前结果: <Badge tone={rejudgeTarget.verdict === 'AC' ? 'ac' : 'wa'}>{rejudgeTarget.verdict}</Badge></p>
              <div className="rejudge-modal-tip">
                重判将以优先级 3（最低）重新进入判题队列，不影响正常提交判题。
              </div>
            </div>
            {rejudgeError && <p role="alert">{rejudgeError}</p>}
            <div className="rejudge-modal-ft">
              <Button className="btn-ghost" onClick={() => setRejudgeTarget(null)}>取消</Button>
              <Button className="btn-primary" onClick={confirmRejudge}>确认重判</Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
