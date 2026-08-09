import type { CompetitiveConfig, Contest } from '../../../shared/types';

export type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;
export type EditTab = 'basic' | 'rules' | 'problems' | 'announcements';

// v2: 移除 requireRegistration / allowLateJoin / registrationOpenAt
export type ContestDraft = Pick<Contest,
  'title' | 'description' | 'format' | 'visibility' | 'password' | 'startAt' | 'endAt'
  | 'allowVirtual' | 'rated' | 'examMode'
> & {
  competitive: CompetitiveConfig;
};
