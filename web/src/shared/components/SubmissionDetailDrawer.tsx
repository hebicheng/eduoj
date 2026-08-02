import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Drawer } from '../ui';
import type { Problem, Submission, User } from '../types';
import { api } from '../api';
import { SubmissionDetailPanel } from '../../features/problems/components/SubmissionDetailPanel';
import { hasCapability } from '../auth/policy';

/**
 * 提交详情半屏抽屉。
 * 复用解题页的 SubmissionDetailPanel，外层包半屏 Drawer。
 */
export function SubmissionDetailDrawer(props: {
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
}) {
  const { submission, onClose, problemNo, titlePrefix, problem, user, currentUser, onRejudge } = props;
  const [detail, setDetail] = useState<Submission | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!submission) { setDetail(null); setCode(null); return; }
    setDetail(submission);
    setCode(submission.code ?? null);
    setLoading(true);
    Promise.all([
      api.getSubmission(submission.id).catch(() => submission),
      api.getSubmissionCode(submission.id).catch(() => submission.code ?? null),
    ]).then(([d, c]) => { setDetail(d); setCode(c); }).finally(() => setLoading(false));
  }, [submission?.id]);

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
      open={!!submission}
      onClose={onClose}
      title={title}
      half
      footer={canRejudge && onRejudge ? (
        <div className="sub-drawer-footer">
          <button className="btn btn-ghost btn-sm" onClick={() => onRejudge(display!)}>
            <RotateCcw width={14} height={14} /> 重判
          </button>
        </div>
      ) : undefined}
    >
      {loading && !detail ? (
        <div className="sub-drawer-loading">
          <div className="skel-block skel-hd" />
          <div className="skel-row"><div className="skel-block skel-kpi" /><div className="skel-block skel-kpi" /><div className="skel-block skel-kpi" /></div>
          <div className="skel-block skel-io" />
        </div>
      ) : display ? (
        <SubmissionDetailPanel
          submission={display}
          problemNo={resolvedProblemNo}
          title={panelTitle}
          code={code}
          problem={problem ?? undefined}
          user={user ?? undefined}
        />
      ) : null}
    </Drawer>
  );
}
