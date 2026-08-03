import type { Course } from '../../../../shared/types';
import type { CourseDraft } from '../types';

export function defaultCourseDraft(): CourseDraft {
  return {
    name: '',
    description: '',
    visibility: 'private',
  };
}

export function toDraft(course: Course): CourseDraft {
  return {
    name: course.name,
    description: course.description ?? '',
    visibility: course.visibility === 'public' ? 'public' : 'private',
  };
}

/** 将草稿转为后端 PATCH 载荷（仅提交有意义的字段） */
export function normalizeDraftPatch(draft: CourseDraft): Partial<CourseDraft> {
  return {
    name: draft.name.trim(),
    description: (draft.description ?? '').trim() || undefined,
    visibility: draft.visibility,
  };
}
