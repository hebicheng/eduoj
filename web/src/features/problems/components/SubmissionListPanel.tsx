import { Award, Circle, CircleCheck, CircleDot, Clock, Code2, Copy, Eye, HardDrive, History, Loader, Send, Timer } from 'lucide-react';
import type { Submission, UserProblemState } from '../../../shared/types';
import { Badge, Button, EmptyState, verdictTone } from '../../../shared/ui';
import { formatDate, formatMemory, formatRuntime, judgeStatusName, verdictClass } from '../utils/format';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 提交记录 tab */
export function SubmissionListPanel(props: {
  problemNo: string;
  solved: boolean;
  contextStatus?: UserProblemState['contextStatus'];
  hasHiddenSubmission?: boolean;
  latestSubmission?: Submission;
  bestScore: number | null;
  submissions: Submission[];
  onRowClick: (submission: Submission) => void;
  onReuse: (submission: Submission) => void;
  toast: ToastFn;
}) {
  const { problemNo, solved, contextStatus, hasHiddenSubmission = false, latestSubmission, bestScore, submissions, onRowClick, onReuse, toast } = props;
  const primaryStatus = contextStatus === 'partial'
    ? { label: '部分得分', tone: 'tle' }
    : solved || contextStatus === 'ac'
      ? { label: '已通过', tone: 'ac' }
      : contextStatus === 'submitted'
        ? { label: '已提交', tone: 'pe' }
        : contextStatus === 'tried'
          ? { label: '尝试过', tone: 'gray' }
          : { label: '未通过', tone: 'gray' };
  const onlyHiddenSubmission = contextStatus === 'submitted';
  const latestResultHidden = onlyHiddenSubmission || latestSubmission?.verdict === 'SUBMITTED';
  return (
    <div className="prob-section lc-section">
      <div className="lc-titlebar">
        <div>
          <h1><span className="pid">{problemNo}.</span>提交记录</h1>
          <p className="muted">按最近提交排序，可复用代码到编辑器。</p>
        </div>
        <div className="submission-title-statuses">
          <Badge tone={primaryStatus.tone}>{primaryStatus.label}</Badge>
          {hasHiddenSubmission && !onlyHiddenSubmission ? (
            <Badge tone="pe"><Send />封榜后已提交</Badge>
          ) : null}
        </div>
      </div>
      <div className="submission-summary">
        <div className="submission-stat">
          <span><CircleDot />最近结果</span>
          <b className={`verdict-text ${latestResultHidden ? 'pe' : verdictClass(latestSubmission?.verdict)}`}>{latestResultHidden ? '已提交' : latestSubmission?.verdict || '-'}</b>
          <small>{latestResultHidden ? '封榜后结果暂不公开' : latestSubmission ? formatDate(latestSubmission.submittedAt) : '暂无提交'}</small>
        </div>
        <div className="submission-stat">
          <span><Award />最好得分</span>
          <b>{bestScore ?? '-'}</b>
          <small>{solved ? '已达到通过线' : '继续优化答案'}</small>
        </div>
        <div className="submission-stat">
          <span><History />提交次数</span>
          <b>{submissions.length}</b>
          <small>{submissions.length ? `${submissions.filter((item) => item.verdict === 'AC').length} 次通过` : '尚未提交'}</small>
        </div>
      </div>
      <div className="submission-list" role="list">
        {submissions.map((submission) => {
          const isActiveJudge = submission.judgeStatus === 'queued' || submission.judgeStatus === 'compiling' || submission.judgeStatus === 'running';
          return (
          <article
            className={`submission-row ${verdictClass(submission.verdict)}`}
            key={submission.id}
            role="button"
            tabIndex={0}
            onClick={() => onRowClick(submission)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onRowClick(submission);
              }
            }}
          >
            <div className="submission-status-mark">
              {submission.verdict === 'AC' ? <CircleCheck /> : isActiveJudge ? <Loader /> : <Circle />}
            </div>
            <div className="submission-content">
              <div className="submission-verdict-line">
                <div className="submission-verdict-left">
                  <Badge tone={isActiveJudge ? 'pe' : verdictTone(submission.verdict)}>
                    {isActiveJudge ? judgeStatusName(submission.judgeStatus) : submission.verdict}
                  </Badge>
                  <b>{submission.verdict === 'PENDING' || submission.verdict === 'SUBMITTED' ? '—' : (submission.score ?? '—') + ' 分'}</b>
                  <span className="submission-id">#{submission.id}</span>
                </div>
                <div className="submission-time">
                  <Clock />{formatDate(submission.submittedAt)}
                  <span>{judgeStatusName(submission.judgeStatus)}</span>
                </div>
              </div>
              <div className="submission-bottom-row">
                <div className="submission-metrics">
                  <span><Timer />用时 <b>{formatRuntime(submission.timeMs)}</b></span>
                  <span><HardDrive />内存 <b>{formatMemory(submission.memoryKb)}</b></span>
                  <span><Code2 />语言 <b>{submission.language}</b></span>
                </div>
                <div className="submission-actions">
                  <Button className="btn-sm btn-ghost" icon={<Eye />} onClick={(event) => { event.stopPropagation(); onRowClick(submission); }}>详情</Button>
                  <Button className="btn-sm btn-soft" icon={<Copy />} onClick={(event) => { event.stopPropagation(); onReuse(submission); }}>复用</Button>
                </div>
              </div>
            </div>
          </article>
          );
        })}
      </div>
      {!submissions.length ? <EmptyState title="暂无提交" detail="运行或提交代码后会出现在这里。" icon={<Send />} /> : null}
    </div>
  );
}
