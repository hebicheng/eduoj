import type { ButtonHTMLAttributes, ReactNode } from 'react';

/**
 * 分类标签组件 —— 统一题目管理三页 + 做题页题面 的零散标签写法。
 *
 * 语义分层：
 *   variant  视觉形态   · muted(灰底，默认) · brand(蓝底高亮) · outline(边框)
 *   tone     语义着色   · 同 badge tone（ac/wa/tle/ce/pe/info/brand/gray）
 *   difficulty 难度维度  · easy/mid/hard，复用 .diff 色板（与 variant 互斥）
 *
 * 底层复用现有的 .tag / .diff / badge 色板 token，不引入新颜色。
 * 状态类标签（已发布/待审核/已驳回）仍用 Badge，不由此组件承担。
 */

export type TagVariant = 'muted' | 'brand' | 'outline';
export type TagTone =
  | 'ac' | 'wa' | 'tle' | 'ce' | 'pe' | 'info' | 'brand'
  | 'gray' | 'pending' | 'easy' | 'mid' | 'hard';

export function Tag({
  children,
  variant = 'muted',
  tone,
  difficulty,
  className = '',
  ...props
}: {
  variant?: TagVariant;
  tone?: TagTone;
  difficulty?: 'easy' | 'mid' | 'hard';
  className?: string;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  const cls = difficulty
    ? `diff ${difficulty}`.trim()
    : tone
      ? `tag ${variant} tone-${tone}`.trim()
      : `tag ${variant}`.trim();
  return (
    <button type="button" className={`${cls} ${className}`.trim()} {...props}>
      {children}
    </button>
  );
}

/** 静态标签（不可点）—— 用于表格内纯展示场景 */
export function TagLabel({
  children,
  variant = 'muted',
  tone,
  difficulty,
  className = '',
  ...props
}: {
  variant?: TagVariant;
  tone?: TagTone;
  difficulty?: 'easy' | 'mid' | 'hard';
  className?: string;
} & ButtonHTMLAttributes<HTMLSpanElement>) {
  const cls = difficulty
    ? `diff ${difficulty}`.trim()
    : tone
      ? `tag ${variant} tone-${tone}`.trim()
      : `tag ${variant}`.trim();
  return (
    <span className={`${cls} ${className}`.trim()} {...props}>
      {children}
    </span>
  );
}
