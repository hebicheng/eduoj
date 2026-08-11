import type { Course } from '../../../shared/types';

export type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 课程编辑页 Tab */
export type CourseEditTab = 'basic' | 'assignments' | 'members' | 'announcements';

/** 作业/考试编辑页 Tab（监考已移除：教师用户端考试台可见；提交规则已并入基本信息） */
export type AssignmentEditTab = 'basic' | 'problems' | 'scores';

/** 课程可编辑草稿（对齐比赛 ContestDraft 模式） */
export type CourseDraft = Pick<Course, 'name' | 'brief' | 'description' | 'visibility' | 'hidden' | 'coverUrl'>;

/** 作业/考试可编辑草稿 */
export type AssignmentDraft = {
  type: 'homework' | 'exam';
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  allowLate: boolean;
  maxSubmissions: number | null;
  /** 对学生隐藏 */
  hidden: boolean;
  /** 封榜强度：隐藏选手封榜后的判题结果（仅考试；手动封榜时生效） */
  freezeHideOwnResult: boolean;
  /** 创建即封榜：仅创建态使用（assignment 为 null 时记录勾选，随创建提交 freeze.active）；编辑态由 assignment.frozen 控制 */
  freezeActive: boolean;
};
