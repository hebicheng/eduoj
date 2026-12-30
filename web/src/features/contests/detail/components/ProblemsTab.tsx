import { AppLink } from '../../../../shared/ui/AppLink';
import { CheckCircle2, Circle, CircleDot, ListChecks, LockKeyhole, Send } from 'lucide-react';
import { Card, CardHeader, EmptyState } from '../../../../shared/ui';
import type { Contest, ContestProblemListItem, User } from '../../../../shared/types';
import { contestProblemHref } from '../../utils/contest';
import { ContestMineCard } from './ContestMineCard';
import { ProbSumRow } from './ProbSumRow';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

function formatSubmissionCount(value: number) {
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}

function statusIcon(problem: ContestProblemListItem) {
  const hiddenMarker = problem.myHasHiddenSubmission ? <span className="contest-problem-hidden-label"><LockKeyhole />封榜后已提交</span> : null;
  if (problem.myStatus === 'accepted') return <span className="contest-problem-status" title={problem.myHasHiddenSubmission ? '已通过；封榜后还有提交，结果暂不公开' : '已通过'}><CheckCircle2 className="st-ac" />{hiddenMarker}</span>;
  if (problem.myStatus === 'partial') return <span className="contest-problem-status" title={problem.myHasHiddenSubmission ? `部分得分 ${problem.myBestScore ?? 0}；封榜后还有提交，结果暂不公开` : `部分得分 ${problem.myBestScore ?? 0}`}><CircleDot className="st-try" />{hiddenMarker}</span>;
  if (problem.myStatus === 'submitted') return <span className="contest-problem-status" title="封榜后已提交，结果暂不公开"><Send className="st-submitted" /><span className="contest-problem-hidden-label">已提交</span></span>;
  if (problem.myStatus === 'tried') return <span className="contest-problem-status" title={problem.myHasHiddenSubmission ? '尝试过；封榜后还有提交，结果暂不公开' : '尝试过'}><CircleDot className="st-try" />{hiddenMarker}</span>;
  return <span className="contest-problem-status" title="未开始"><Circle className="st-none" /></span>;
}

export function ProblemsTab({
  contest, problems, myRank, mySolved, myPenalty, user, courseId, toast, onContestChange, effectiveAccess, onOpenProblem,
}: {
  contest: Contest;
  problems: ContestProblemListItem[];
  myRank: number | null;
  mySolved: number;
  myPenalty: number;
  user: User;
  courseId?: string;
  toast: ToastFn;
  onContestChange?: (contest: Contest) => void;
  effectiveAccess?: Contest['access'];
  onOpenProblem?: (problemId: string) => void;
}) {
  if (!effectiveAccess?.canViewProblems) {
    return <Card className="card-pad mt-16"><div className="muted">{effectiveAccess?.reason || '当前不可查看赛题'}</div></Card>;
  }
  const showScoreColumn = contest.format === 'OI';

  return (
    <div className="board-layout">
      <Card>
        <CardHeader title="比赛题目" icon={<ListChecks style={{ color: 'var(--brand)' }} />} />
        <div className="scroll-x">
          <table className="table problem-table">
          <thead>
            <tr>
              <th className="row-status" />
              <th style={{ width: 56 }} className="num">题号</th>
              <th>题目</th>
              {showScoreColumn ? <th style={{ width: 90 }} className="num">分值</th> : null}
              {!contest.examMode ? <th style={{ width: 150 }}>通过率</th> : null}
              {!contest.examMode ? <th style={{ width: 80 }} className="num">提交</th> : <th style={{ width: 96 }} />}
            </tr>
          </thead>
          <tbody>
            {problems.map((problem) => (
              <tr key={problem.problemId}>
                <td className="row-status">{statusIcon(problem)}</td>
                <td className="num tabnum muted">{problem.label}</td>
                <td>{onOpenProblem ? <button className="title link-btn" onClick={() => onOpenProblem(problem.problemId)}>{problem.aliasTitle || problem.title || problem.problemId}</button> : <AppLink className="title" href={contestProblemHref(contest.id, problem.problemId, courseId)}>{problem.aliasTitle || problem.title || problem.problemId}</AppLink>}</td>
                {showScoreColumn ? <td className="num tabnum">{problem.score ?? '—'}</td> : null}
                {!contest.examMode ? <td>
                  <span className="acc-mini">
                    <span className="progress"><i style={{ width: `${problem.acceptedRate}%` }} /></span>
                    <span className="muted t-xs tabnum">{problem.acceptedRate}%</span>
                  </span>
                </td> : null}
                {!contest.examMode ? <td className="num muted tabnum">{formatSubmissionCount(problem.submissionCount)}</td> : <td><button className="btn btn-sm btn-primary" onClick={() => onOpenProblem?.(problem.problemId)}>进入考试</button></td>}
              </tr>
            ))}
          </tbody>
          </table>
        </div>
        {!problems.length ? <EmptyState title="暂无可查看赛题" detail="赛题放出后会显示在这里。" /> : null}
      </Card>

      {!contest.examMode ? <div className="flex col gap-16">
        <Card className="card-pad">
          <div className="sec-h">题目通过情况</div>
          <div className="psum">
            {problems.map((problem) => (
              <ProbSumRow key={problem.label} label={problem.label} solved={problem.acceptedUserCount} total={problem.attemptedUserCount} pct={problem.acceptedRate} />
            ))}
          </div>
          <div className="divider" />
          <div className="flex items-center justify-between t-sm">
            <span className="muted-2">一血最快</span>
            <b className="muted">{problems.some((problem) => problem.firstAcceptedAt) ? '见排行榜 first blood 标记' : '暂无一血'}</b>
          </div>
        </Card>
        <ContestMineCard
          contest={contest}
          problemCount={problems.length}
          targetProblemId={problems.find((p) => p.myStatus !== 'accepted')?.problemId ?? problems[0]?.problemId}
          myRank={myRank}
          mySolved={mySolved}
          myPenalty={myPenalty}
          user={user}
          courseId={courseId}
          toast={toast}
          onContestChange={onContestChange}
          effectiveAccess={effectiveAccess}
        />
      </div> : null}
    </div>
  );
}
