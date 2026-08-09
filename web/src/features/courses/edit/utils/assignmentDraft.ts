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
  return JSON.stringify(draft) !== JSON.stringify(saved);
}

export function fromDatetimeLocal(value: string) {
  return value ? new Date(value).toISOString() : '';
}
