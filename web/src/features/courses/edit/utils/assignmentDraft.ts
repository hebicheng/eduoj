import type { Assignment } from '../../../../shared/types';
import type { AssignmentDraft } from '../types';

export function defaultAssignmentDraft(type: 'homework' | 'exam'): AssignmentDraft {
  const now = Date.now();
  return {
    type,
    title: '',
    description: '',
    startsAt: new Date(now + 24 * 3600 * 1000).toISOString(),
    endsAt: new Date(now + 7 * 24 * 3600 * 1000).toISOString(),
    allowLate: true,
    maxSubmissions: null,
    hidden: false,
    freezeHideOwnResult: false,
    freezeActive: false,
  };
}

export function toAssignmentDraft(a: Assignment): AssignmentDraft {
  return {
    type: a.type,
    title: a.title,
    description: a.description ?? '',
    startsAt: a.startsAt ?? '',
    endsAt: a.endsAt ?? '',
    allowLate: a.allowLate !== false,
    maxSubmissions: a.maxSubmissions ?? null,
    hidden: a.hidden === true,
    freezeHideOwnResult: a.freezeHideOwnResult === true,
    freezeActive: a.frozen === true,
  };
}

/** 将草稿转为后端 PATCH 载荷 */
export function normalizeAssignmentDraftPatch(draft: AssignmentDraft): Record<string, unknown> {
  return {
    type: draft.type,
    title: draft.title.trim(),
    description: draft.description.trim() || undefined,
    startsAt: draft.startsAt || undefined,
    endsAt: draft.endsAt || undefined,
    allowLate: draft.allowLate,
    maxSubmissions: draft.maxSubmissions ?? undefined,
    hidden: draft.hidden,
    freeze: {
      hideOwnResult: draft.freezeHideOwnResult,
      // 创建时随 freeze.active 提交；编辑态后端强制保留运行时封榜状态，不会误覆盖
      active: draft.freezeActive,
    },
  };
}

export function toDatetimeLocal(value: string) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (num: number) => String(num).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 表单 dirty 检测：作业/考试 draft 全为表单字段（题目/成绩独立管理；封榜状态来自 assignment.frozen 不在此列），直接深度比较 */
export function isDirty(draft: AssignmentDraft, saved: AssignmentDraft): boolean {
  // 时间字段归一化：fromDatetimeLocal 用 toISOString()（带 .000Z 毫秒），与后端原始 ISO 字符串不同
  // 会导致"没改时间却恒 dirty"。统一按瞬时值比较，消除格式差异。
  const norm = (s?: string) => {
    if (!s) return '';
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? s : d.toISOString();
  };
  const a = { ...draft, startsAt: norm(draft.startsAt), endsAt: norm(draft.endsAt) };
  const b = { ...saved, startsAt: norm(saved.startsAt), endsAt: norm(saved.endsAt) };
  return JSON.stringify(a) !== JSON.stringify(b);
}

export function fromDatetimeLocal(value: string) {
  return value ? new Date(value).toISOString() : '';
}
