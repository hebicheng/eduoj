import type { Course } from '../../../../shared/types';
import type { CourseDraft } from '../types';

export function defaultCourseDraft(): CourseDraft {
  return {
    name: '',
    brief: '',
    description: '',
    visibility: 'private',
    hidden: false,
    coverUrl: null,
  };
}

export function toDraft(course: Course): CourseDraft {
  return {
    name: course.name,
    brief: course.brief ?? '',
    description: course.description ?? '',
    visibility: course.visibility === 'public' ? 'public' : 'private',
    hidden: course.hidden === true,
    coverUrl: course.coverUrl ?? null,
  };
}

/** 将草稿转为后端 PATCH 载荷（仅提交有意义的字段） */
export function normalizeDraftPatch(draft: CourseDraft): Partial<CourseDraft> {
  return {
    name: draft.name.trim(),
    brief: (draft.brief ?? '').trim() || undefined,
    description: (draft.description ?? '').trim() || undefined,
    visibility: draft.visibility,
    hidden: draft.hidden,
    // null 表示清除封面（后端 payload.containsKey("coverUrl") 且 null → 置空）
    coverUrl: draft.coverUrl ?? null,
  };
}

/** 表单 dirty 检测：课程 draft 全为表单字段（成员/作业/公告独立管理），直接深度比较 */
export function isDirty(draft: CourseDraft, saved: CourseDraft): boolean {
  return JSON.stringify(draft) !== JSON.stringify(saved);
}
