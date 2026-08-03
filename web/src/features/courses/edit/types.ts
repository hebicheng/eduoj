import type { Course } from '../../../shared/types';

export type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 课程编辑页 Tab */
export type CourseEditTab = 'basic' | 'assignments' | 'members';

/** 作业/考试编辑页 Tab */
export type AssignmentEditTab = 'basic' | 'problems' | 'config' | 'scores' | 'proctor';

/** 课程可编辑草稿（对齐比赛 ContestDraft 模式） */
export type CourseDraft = Pick<Course, 'name' | 'description' | 'visibility'>;

/** 作业/考试可编辑草稿 */
export type AssignmentDraft = {
  type: 'homework' | 'exam';
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  allowLate: boolean;
  maxSubmissions: number | null;
};
