import type { Problem } from '../types';

/**
 * 统一题目标识语义：
 * - canonicalProblemId: 后端真实主键（整数，序列化为字符串）
 * - publicCode: 公共展示题号（如 P1001）
 *
 * 过渡期兼容：
 * - 旧前端仍可能只持有 "P1001"
 * - 新后端 Problem 会返回 { id: "P1001", idInt: 1001 }
 */

export function normalizeProblemIdLike(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.trunc(value));
  const raw = String(value).trim();
  if (!raw) return '';
  const pMatch = /^p?(\d+)$/i.exec(raw);
  if (pMatch) return String(Number(pMatch[1]));
  return raw;
}

export function problemPublicCode(problem: Pick<Problem, 'id' | 'idInt'>): string {
  if (problem.id && /^P\d+$/i.test(problem.id)) return problem.id.toUpperCase();
  return typeof problem.idInt === 'number' && problem.idInt > 0 ? `P${problem.idInt}` : problem.id;
}

export function problemCanonicalId(problem: Pick<Problem, 'id' | 'idInt'>): string {
  if (typeof problem.idInt === 'number' && Number.isFinite(problem.idInt) && problem.idInt > 0) {
    return String(problem.idInt);
  }
  return normalizeProblemIdLike(problem.id);
}

export function sameProblem(problem: Pick<Problem, 'id' | 'idInt'>, value: string | number | null | undefined): boolean {
  const left = problemCanonicalId(problem);
  const right = normalizeProblemIdLike(value);
  return !!left && !!right && left === right;
}
