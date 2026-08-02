import {
  Check,
  FileText,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge } from '../../shared/ui';
import type { Problem } from '../../shared/types';
import { problemDomainTag, problemStageBadge } from './components/problemManageCells';

/**
 * 题目管理页角色差异表 — 三角色的差异点全部收敛于此。
 * 页面本身（manageProblems.tsx）永远不变；新增角色/改能力只改此文件。
 */

export type RoleScope = 'teacher' | 'admin' | 'super';

export interface ProblemActionCapabilities {
  canCreate: boolean;
  canPublish: boolean;
  canSubmitForReview: boolean;
  canReview: boolean;
  canEdit: (problem: Problem) => boolean;
}

export interface ManageProblemsConfig {
  scope: RoleScope;
  routeOwner: 'mine' | 'all';
  manageScope?: 'teacher' | 'admin';
  title: string;
  subtitle: string;
  isSuperAdmin: boolean;
  capabilities: ProblemActionCapabilities;
  metrics: (c: DerivedCounts) => MetricDef[];
  /** 表格第 4 列标题 */
  domainColumnLabel: string;
  /** 渲染表格第 4 列 */
  renderDomainCell: (problem: Problem) => ReactNode;
}

export interface MetricDef {
  icon: ReactNode;
  label: string;
  value: number;
}

interface DerivedCounts {
  total: number;
  pendingCount: number;
  publishedCount: number;
  rejectedCount: number;
  draftCount: number;
  courseReady: number;
  readyForReviewCount: number;
  publicAssets: number;
  highRefCount: number;
}

// ─── 角色能力 ──────────────────────────────────────────────

export const teacherCapabilities: ProblemActionCapabilities = {
  canCreate: true,
  canPublish: true,
  canSubmitForReview: true,
  canReview: false,
  canEdit: () => true,
};

export const adminCapabilities: ProblemActionCapabilities = {
  canCreate: true,
  canPublish: true,
  canSubmitForReview: true,
  canReview: false,
  canEdit: () => true,
};

export const superCapabilities: ProblemActionCapabilities = {
  canCreate: false,
  canPublish: false,
  canSubmitForReview: false,
  canReview: true,
  canEdit: () => true,
};

// ─── 第 4 列渲染 ───────────────────────────────────────────

function TeacherDomainCell({ problem }: { problem: Problem }) {
  return (
    <div className="problem-pill-row">
      <Badge tone={problem.assetScope === 'public' ? 'brand' : 'gray'}>
        {problem.assetScope === 'public' ? '公共资产' : '个人资产'}
      </Badge>
      <Badge tone={problemStageBadge(problem).tone}>{problemStageBadge(problem).label}</Badge>
      {problem.tags.slice(0, 2).map((tag) => (
        <Badge key={tag} tone="gray">{tag}</Badge>
      ))}
    </div>
  );
}

function AdminDomainCell({ problem }: { problem: Problem }) {
  return (
    <div className="problem-pill-row">
      <Badge tone="gray">{problemDomainTag(problem)}</Badge>
      <Badge tone={problem.assetScope === 'public' ? 'brand' : 'gray'}>
        {problem.assetScope === 'public' ? '公共' : '个人'}
      </Badge>
    </div>
  );
}

// ─── KPI 定义 ──────────────────────────────────────────────

export function teacherMetrics(c: DerivedCounts): MetricDef[] {
  return [
    { icon: <FileText />, label: '课程可用题', value: c.courseReady },
    { icon: <ShieldCheck />, label: '待公开审核', value: c.pendingCount },
    { icon: <TriangleAlert />, label: '已驳回', value: c.rejectedCount },
    { icon: <Check />, label: '公共资产', value: c.publicAssets },
  ];
}

export function adminMetrics(c: DerivedCounts): MetricDef[] {
  return [
    { icon: <FileText />, label: '我的题目', value: c.total },
    { icon: <Check />, label: '已发布', value: c.publishedCount },
    { icon: <ShieldCheck />, label: '公共资产', value: c.publicAssets },
    { icon: <TriangleAlert />, label: '待公开审核', value: c.pendingCount },
  ];
}

export function superMetrics(c: DerivedCounts): MetricDef[] {
  return [
    { icon: <FileText />, label: '全站题目', value: c.total },
    { icon: <Check />, label: '已发布', value: c.publishedCount },
    { icon: <ShieldCheck />, label: '公共资产', value: c.publicAssets },
    { icon: <TriangleAlert />, label: '待公开审核', value: c.pendingCount },
  ];
}

// ─── Config 常量 ───────────────────────────────────────────

export const teacherConfig: ManageProblemsConfig = {
  scope: 'teacher',
  routeOwner: 'mine',
  manageScope: 'teacher',
  title: '我的题目',
  subtitle: '管理课程私有题，提交公共题库申请，或从公共题库导入课程。',
  isSuperAdmin: false,
  capabilities: teacherCapabilities,
  metrics: teacherMetrics,
  domainColumnLabel: '题库阶段',
  renderDomainCell: (p) => <TeacherDomainCell problem={p} />,
};

export const adminConfig: ManageProblemsConfig = {
  scope: 'admin',
  routeOwner: 'mine',
  manageScope: 'admin',
  title: '我的题目',
  subtitle: '管理员管理自己的题目，并维护可复用的出题资产。',
  isSuperAdmin: false,
  capabilities: adminCapabilities,
  metrics: adminMetrics,
  domainColumnLabel: '管理域',
  renderDomainCell: (p) => <AdminDomainCell problem={p} />,
};

export const superConfig: ManageProblemsConfig = {
  scope: 'super',
  routeOwner: 'all',
  title: '全站题目',
  subtitle: '超级管理员管理全站题目和公共题库审批。',
  isSuperAdmin: true,
  capabilities: superCapabilities,
  metrics: superMetrics,
  domainColumnLabel: '管理域',
  renderDomainCell: (p) => <AdminDomainCell problem={p} />,
};
