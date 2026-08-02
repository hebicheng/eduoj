import type { User } from '../../shared/types';
import { ManageContests } from './manageContests';
import { adminContestConfig, superContestConfig } from './manageContestsConfig';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

export function AdminContestsPage({ user, toast, superMode = false }: { user: User; toast: ToastFn; superMode?: boolean }) {
  return <ManageContests config={superMode ? superContestConfig : adminContestConfig} user={user} toast={toast} />;
}
