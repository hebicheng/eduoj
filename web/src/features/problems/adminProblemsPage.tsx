import type { User } from '../../shared/types';
import { ManageProblems } from './manageProblems';
import { adminConfig } from './manageProblemsConfig';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 管理员管理页（/admin/problems）。capability: problem.create.own */
export function AdminProblemsPage({ user, toast }: { user: User; toast: ToastFn }) {
  return <ManageProblems config={adminConfig} user={user} toast={toast} />;
}
