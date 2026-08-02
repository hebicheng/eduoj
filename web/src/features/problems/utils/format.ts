import type { Submission } from '../../../shared/types';

/** 题号：P0001 / P0042 等 → 去掉前导 0 的短号，非数字原样 */
export function displayProblemNo(id: string) {
  const raw = String(id ?? '').trim();
  if (!raw) return '';
  const match = /^p?(\d+)$/i.exec(raw);
  if (!match) return raw;
  return `P${Number(match[1])}`;
}

/** 提交次数"千"简写：>=1000 → 1.2k，< 1000 原值 */
export function formatSubmissionCount(value: number) {
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}

/** verdict → CSS 类名（用于行/头部着色） */
export function verdictClass(verdict?: string) {
  if (verdict === 'AC') return 'ok';
  if (verdict === 'PE') return 'pe';
  if (verdict === 'CE') return 'ce';
  if (verdict === 'PA') return 'pa';
  if (verdict === 'PENDING') return 'pending';
  if (verdict === 'SUBMITTED') return 'pe';
  return 'bad';
}

/** judgeStatus 枚举 → 中文标签 */
const judgeStatusLabels: Record<string, string> = {
  queued: '排队中',
  compiling: '编译中',
  running: '运行中',
  finished: '评测完成',
  failed: '评测失败',
};
export function judgeStatusName(status?: Submission['judgeStatus']) {
  return judgeStatusLabels[status || ''] ?? '状态未知';
}

/** 运行时间：undefined → '-'，否则 Nms */
export function formatRuntime(value?: number) {
  return value === undefined || value === null ? '-' : `${value}ms`;
}

/** 内存：KB → MB 字符串，空 → '-' */
export function formatMemory(value?: number) {
  return value ? `${(value / 1024).toFixed(1)}MB` : '-';
}

/** ISO 日期 → MM-DD HH:mm 本地时间 */
export function formatDate(value: string) {
  return new Date(value).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
