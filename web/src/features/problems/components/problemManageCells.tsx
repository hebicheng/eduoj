/**
 * 题目管理页共用子组件 —— 教师页、管理员页、超管页、编辑 Modal 四方复用。
 *
 * 抽出前原本全在 managePages.tsx 一个文件里，按角色拆分后就近放 feature 内。
 */
import type { ReactNode } from 'react';
import { Badge, diffName } from '../../../shared/ui';
import type { Problem } from '../../../shared/types';
import { problemCanonicalId, problemPublicCode } from '../../../shared/lib/problemIdentity';

// ─────────────── 域逻辑函数（纯函数，无副作用） ───────────────

export function problemRoleTag(problem: Problem): string {
  if (problem.kind === 'context') return '活动题';
  if (problem.ownerType === 'teacher') return '教师题库';
  if (problem.ownerType === 'admin') return '管理员题库';
  if (problem.assetScope === 'public') return '公共题库';
  return '个人题库';
}

export function problemSceneTag(problem: Problem): string {
  if (problem.sourceContextType === 'contest') return '比赛';
  if (problem.sourceContextType === 'homework') return '作业';
  if (problem.sourceContextType === 'exam') return '考试';
  if (problem.sourceContextType === 'course') return '课程题单';
  if (problem.visibility === 'course') return '课程使用';
  if (problem.assetScope === 'public') return '全站可见';
  return '个人使用';
}

function isTeacherPortfolioProblem(problem: Problem): boolean {
  const ownerId = problem.ownerId ?? problem.creatorId ?? '';
  return problem.ownerType === 'teacher'
    || ownerId.includes('teacher')
    || problem.visibility === 'course'
    || Boolean(problem.courseId)
    || ['course', 'homework', 'exam'].includes(problem.sourceContextType ?? '');
}

function isAdminPortfolioProblem(problem: Problem): boolean {
  const ownerId = problem.ownerId ?? problem.creatorId ?? '';
  return problem.ownerType === 'admin' || ownerId.includes('admin');
}

export function problemDomainTag(problem: Problem): string {
  if (isTeacherPortfolioProblem(problem)) return '教师域';
  if (isAdminPortfolioProblem(problem)) return '管理员域';
  return '未归类';
}

export function problemStageBadge(problem: Problem): { tone: string; label: string } {
  if (problem.assetScope === 'public') return { tone: 'brand', label: '已入公共题库' };
  if (problem.reviewStatus === 'pending') return { tone: 'tle', label: '待公开审核' };
  if (problem.reviewStatus === 'rejected') return { tone: 'wa', label: '公开申请已驳回' };
  if (problem.status === 'published') return { tone: 'gray', label: '可申请公开' };
  if (problem.visibility === 'course') return { tone: 'gray', label: '课程私有题' };
  return { tone: 'gray', label: '个人题目' };
}

export function canSubmitPublicReview(problem: Problem): boolean {
  return problem.kind === 'asset'
    && problem.status === 'published'
    && problem.assetScope !== 'public'
    && problem.reviewStatus !== 'pending';
}

// ─────────────── UI 子组件 ───────────────

/** 题号 + 标题 + 角色/场景行 */
export function ProblemIdentityCell({ problem }: { problem: Problem }) {
  return (
    <div>
      <a className="title" href={`/problems/${problemCanonicalId(problem)}`}>{problem.title}</a>
      <div className="muted mono mt-4">{problemPublicCode(problem)}</div>
    </div>
  );
}

export function ProblemOwnerCell({ problem }: { problem: Problem }) {
  const primary = problem.ownerUsername ?? problem.ownerRealName ?? '-';
  const secondary = problem.ownerRealName && problem.ownerUsername && problem.ownerRealName !== problem.ownerUsername
    ? problem.ownerRealName
    : null;
  return (
    <div className="problem-owner-cell">
      <b>{primary}</b>
      {secondary ? <small>{secondary}</small> : null}
    </div>
  );
}

/** 提交 / 通过率 / 引用 */
export function ProblemMetrics({ problem }: { problem: Problem }) {
  return (
    <div className="muted">
      <div>{problem.submissions} 提交</div>
      <div>{problem.acceptance.toFixed(1)}% 通过率</div>
      <div>{problem.referenceCount ?? 0} 次引用</div>
    </div>
  );
}

/** 顶部 KPI 卡片 */
export function ProblemMetric({ icon, label, value, suffix = '' }: { icon: ReactNode; label: string; value: number; suffix?: string }) {
  return (
    <div className="metric">
      <div className="label">{icon}{label}</div>
      <div className="value">{value}{suffix}</div>
    </div>
  );
}

/** 状态 Badge（draft / published / pending_review / rejected / retired / archived） */
export function ProblemStatus({ problem }: { problem: Problem }) {
  const map = {
    draft: ['gray', '草稿'],
    published: ['ac', '已发布'],
    retired: ['gray', '已下架'],
    archived: ['gray', '已归档'],
  } as Record<string, [string, string]>;
  const [tone, label] = map[problem.status] ?? ['gray', problem.status];
  return <Badge tone={tone}>{label}</Badge>;
}

/** 编辑表单字段布局 */
export function FormField({ label, detail, children }: { label: string; detail?: string; children: ReactNode }) {
  return (
    <div className="form-field">
      <label>{label}</label>
      {detail ? <small className="muted">{detail}</small> : null}
      {children}
    </div>
  );
}
