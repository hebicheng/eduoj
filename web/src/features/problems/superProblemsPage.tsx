import type { User } from '../../shared/types';
import { ManageProblems } from './manageProblems';
import { superConfig } from './manageProblemsConfig';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 超管管理页（/super/problems）。capability: problem.manage.all；全站题目 */
export function SuperProblemsPage({ user, toast }: { user: User; toast: ToastFn }) {
  return <ManageProblems config={superConfig} user={user} toast={toast} />;
}
