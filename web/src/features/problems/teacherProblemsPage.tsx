import type { User } from '../../shared/types';
import { ManageProblems } from './manageProblems';
import { teacherConfig } from './manageProblemsConfig';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 教师管理页（/teacher/problems）。capability: problem.course.create */
export function TeacherProblemsPage({ user, toast }: { user: User; toast: ToastFn }) {
  return <ManageProblems config={teacherConfig} user={user} toast={toast} />;
}
