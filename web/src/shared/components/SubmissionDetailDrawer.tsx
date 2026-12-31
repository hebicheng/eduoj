import { SubmissionFailure } from './RequestFailure';
import { useSubmissionDetail } from '../hooks/useSubmissionDetail';
import { Skeleton } from '../ui/Skeleton';
import { RotateCcw } from 'lucide-react';
import { Drawer } from '../ui';
import type { Problem, Submission, User } from '../types';
import { SubmissionDetailPanel } from '../../features/problems/components/SubmissionDetailPanel';
import { hasCapability } from '../auth/policy';

/**
 * 提交详情半屏抽屉。
 * 复用解题页的 SubmissionDetailPanel，外层包半屏 Drawer。
 */
type DrawerProps = {
  submission: Submission | null;
  onClose: () => void;
  /** 题号标签（比赛场景 A/B/C，作业场景可不传） */
  problemNo?: string;
  /** 抽屉标题前缀 */
  titlePrefix?: string;
  problem?: Problem | null;
  user?: User | null;
  /** 当前登录用户（重判权限判断） */
  currentUser?: User | null;
  /** 重判回调 */
  onRejudge?: (submission: Submission) => void;
};

export function SubmissionDetailDrawer(props: DrawerProps) {
  if (!props.submission) return null;
  return <OpenSubmission key={props.submission.id} {...props} submission={props.submission} />;
}

function OpenSubmission(props: DrawerProps & { submission: Submission }) {
  const { submission, onClose, problemNo, titlePrefix, problem, user, currentUser, onRejudge } = props;
  const { detail, failed, error, retry, code, codeError, retryCode } = useSubmissionDetail(submission.id);
  const display = detail ?? submission;
  const resolvedProblemNo = problemNo ?? display?.problemId ?? '';
  const title = `${titlePrefix ?? '提交'}详情`;
  const panelTitle = problem?.title ?? title;

  // 重判权限：超管 或 题目拥有者
  const canRejudge = currentUser != null && display != null && (
    hasCapability(currentUser, 'problem.manage.all') ||
    (problem != null && (problem.ownerId ?? problem.creatorId) === currentUser.id)
  );

  return (
    <Drawer
      open
      onClose={onClose}
      title={title}
      half
      footer={!failed && detail && canRejudge && onRejudge ? (
        <div className="sub-drawer-footer">
          <button className="btn btn-ghost btn-sm" onClick={() => onRejudge(display)}>
            <RotateCcw width={14} height={14} /> 重判
          </button>
        </div>
      ) : undefined}
    >
      {failed ? (
        <SubmissionFailure error={error} retry={retry} />
      ) : !detail ? (
        <Skeleton layout="submission" label="正在加载提交详情" />
      ) : (
        <SubmissionDetailPanel
          submission={display}
          problemNo={resolvedProblemNo}
          title={panelTitle}
          code={code}
          codeError={codeError}
          onRetryCode={retryCode}
          problem={problem ?? undefined}
          user={user ?? undefined}
        />
      )}
    </Drawer>
  );
}
