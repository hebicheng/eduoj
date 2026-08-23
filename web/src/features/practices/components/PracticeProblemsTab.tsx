import { CheckCircle2, Circle, CircleDot, ListChecks } from 'lucide-react';
import { useState } from 'react';
import { Card, CardHeader, EmptyState } from '../../../shared/ui';
import type { Practice, PracticeProblemItem } from '../../../shared/types';

function formatSubmissionCount(value: number) {
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}

function formatSolvedAt(value?: string | null) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function statusIcon(problem: PracticeProblemItem) {
  if (problem.myStatus === 'accepted') return <span className="contest-problem-status" title="已通过"><CheckCircle2 className="st-ac" /></span>;
  if (problem.myStatus === 'partial') return <span className="contest-problem-status" title="部分得分"><CircleDot className="st-try" /></span>;
  if (problem.myStatus === 'tried') return <span className="contest-problem-status" title="尝试过"><CircleDot className="st-try" /></span>;
  return <span className="contest-problem-status" title="未开始"><Circle className="st-none" /></span>;
}

type StatusFilter = 'all' | 'accepted' | 'not_accepted';

/** 练习题单（docs/23 §6.3）：全部/已通过/未通过筛选 + 每题状态（含我的提交次数与最近通过时间）。 */
export function PracticeProblemsTab({
  practice, problems, effectiveAccess, onOpenProblem,
}: {
  practice: Practice;
  problems: PracticeProblemItem[];
  effectiveAccess?: Practice['access'];
  onOpenProblem?: (problemId: string) => void;
}) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  if (!effectiveAccess?.canViewProblems) {
    return <Card className="card-pad mt-16"><div className="muted">{effectiveAccess?.reason || '当前不可查看题目'}</div></Card>;
  }

  const visible = statusFilter === 'all' ? problems : problems.filter((p) =>
    statusFilter === 'accepted' ? p.myStatus === 'accepted' : p.myStatus !== 'accepted');

  return (
    <div>
      <Card className="mt-16">
        <CardHeader
          title="练习题目"
          icon={<ListChecks style={{ color: 'var(--brand)' }} />}
          action={(
            <div className="segmented">
              <button type="button" className={statusFilter === 'all' ? 'active' : ''} onClick={() => setStatusFilter('all')}>全部</button>
              <button type="button" className={statusFilter === 'accepted' ? 'active' : ''} onClick={() => setStatusFilter('accepted')}>已通过</button>
              <button type="button" className={statusFilter === 'not_accepted' ? 'active' : ''} onClick={() => setStatusFilter('not_accepted')}>未通过</button>
            </div>
          )}
        />
        <div className="practice-tbl">
          <table className="table problem-table">
            <thead>
              <tr>
                <th className="row-status" />
                <th style={{ width: 56 }} className="num">题号</th>
                <th>题目</th>
                <th style={{ width: 130 }}>我的提交</th>
                <th style={{ width: 150 }}>通过率</th>
                <th style={{ width: 80 }} className="num">提交</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((problem) => {
                const solvedAt = formatSolvedAt(problem.mySolvedAt);
                return (
                  <tr key={problem.problemId}>
                    <td className="row-status">{statusIcon(problem)}</td>
                    <td className="num tabnum muted">{problem.label}</td>
                    <td>
                      {onOpenProblem ? (
                        <button className="title link-btn" onClick={() => onOpenProblem(problem.problemId)}>
                          {problem.aliasTitle || problem.title || problem.problemId}
                        </button>
                      ) : (
                        <span className="title">{problem.aliasTitle || problem.title || problem.problemId}</span>
                      )}
                    </td>
                    <td>
                      {problem.mySubmissionCount > 0 ? (
                        <span className="muted t-sm">{problem.mySubmissionCount} 次{solvedAt ? <span className="tabnum"> · {solvedAt} 通过</span> : null}</span>
                      ) : <span className="muted t-sm">—</span>}
                    </td>
                    <td>
                      <span className="acc-mini">
                        <span className="progress"><i style={{ width: `${problem.acceptedRate}%` }} /></span>
                        <span className="muted t-xs tabnum">{problem.acceptedRate}%</span>
                      </span>
                    </td>
                    <td className="num muted tabnum">{formatSubmissionCount(problem.submissionCount)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!visible.length ? <EmptyState title="暂无可练习的题目" detail="题目放出后会显示在这里。" /> : null}
      </Card>
    </div>
  );
}
