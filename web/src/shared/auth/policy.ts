import type { Capability, Contest, Course, Homework, Problem, Role, Submission, User } from '../types';

const roleCapabilities: Record<Role, Capability[]> = {
  user: [
    'auth.login', 'auth.logout', 'profile.read.own', 'profile.update.own', 'notification.read', 'search.global',
    'problem.list.public', 'problem.read.public', 'problem.submit', 'problem.run',
    'contest.list.public', 'contest.register', 'contest.enter', 'contest.submit', 'contest.standing.read', 'contest.virtual.join',
    'course.read.joined', 'homework.read.joined', 'homework.submit',
    'activity.list.public',
    'practice.list.public', 'practice.enter', 'practice.submit',
  ],
  teacher: [
    'auth.login', 'auth.logout', 'profile.read.own', 'profile.update.own', 'notification.read', 'search.global',
    'problem.list.public', 'problem.read.public', 'problem.submit', 'problem.run',
    // 教师域题目入口收敛：无通用建题权（problem.*.own），仅教师域题目管理（/teacher/problems）；
    // 后端建题按角色判定，删除不影响建题能力。
    'problem.course.create', 'problem.course.update',
    'contest.list.public', 'contest.register', 'contest.enter', 'contest.submit', 'contest.standing.read', 'contest.virtual.join',
    'course.read.joined', 'course.create.own', 'course.update.own', 'course.student.list.own', 'course.student.import.own', 'course.student.remove.own', 'course.analytics.read.own',
    'homework.read.joined', 'homework.submit', 'homework.create.own', 'homework.update.own', 'homework.publish.own', 'homework.grade.own', 'homework.export.own',
    'plagiarism.run.own', 'plagiarism.resolve.own', 'user.list.course', 'user.create.course', 'user.reset.course',
    'activity.list.public',
    'practice.list.public', 'practice.enter', 'practice.submit',
  ],
  admin: [
    'auth.login', 'auth.logout', 'profile.read.own', 'profile.update.own', 'notification.read', 'search.global',
    'problem.list.public', 'problem.read.public', 'problem.submit', 'problem.run', 'problem.create.own', 'problem.update.own', 'problem.delete.own', 'problem.publish.own', 'problem.testcase.manage.own',
    'contest.list.public', 'contest.register', 'contest.enter', 'contest.submit', 'contest.standing.read', 'contest.virtual.join',
    'contest.create.own', 'contest.update.own', 'contest.delete.own', 'contest.freeze.own', 'contest.export.own',
    'activity.list.public', 'activity.manage.own',
    'practice.list.public', 'practice.enter', 'practice.submit', 'practice.create.own', 'practice.update.own', 'practice.delete.own',
  ],
  super: [
    'auth.login', 'auth.logout', 'profile.read.own', 'profile.update.own', 'notification.read', 'search.global',
    'problem.list.public', 'problem.read.public', 'problem.submit', 'problem.run', 'problem.create.own', 'problem.update.own', 'problem.delete.own', 'problem.publish.own', 'problem.testcase.manage.own', 'problem.course.create', 'problem.course.update', 'problem.review.public', 'problem.manage.all',
    'contest.list.public', 'contest.register', 'contest.enter', 'contest.submit', 'contest.standing.read', 'contest.virtual.join', 'contest.create.own', 'contest.update.own', 'contest.delete.own', 'contest.freeze.own', 'contest.export.own', 'contest.manage.all',
    'course.read.joined', 'course.create.own', 'course.update.own', 'course.student.list.own', 'course.student.import.own', 'course.student.remove.own', 'course.analytics.read.own', 'course.manage.all',
    'homework.read.joined', 'homework.submit', 'homework.create.own', 'homework.update.own', 'homework.publish.own', 'homework.grade.own', 'homework.export.own', 'plagiarism.run.own', 'plagiarism.resolve.own',
    'user.list.course', 'user.create.course', 'user.reset.course', 'user.list.all', 'user.create.all', 'user.update.all', 'user.disable.all', 'role.assign', 'system.config.manage', 'judge.node.manage', 'audit.read.all', 'backup.manage',
    'activity.list.public', 'activity.manage.own', 'activity.manage.all',
    'practice.list.public', 'practice.enter', 'practice.submit', 'practice.create.own', 'practice.update.own', 'practice.delete.own', 'practice.manage.all',
  ],
};

export function hasCapability(user: User | null, capability?: Capability): boolean {
  if (!capability) return Boolean(user);
  if (!user) return false;
  return user.roles.some((role) => roleCapabilities[role].includes(capability));
}

export function canAccessCourse(user: User | null, course: Course): boolean {
  if (!user) return false;
  if (user.roles.includes('super')) return true;
  // myRole = owner | teacher | student | null（未加入）；非 null 即课程成员
  return Boolean(course.myRole);
}

export function canManageCourse(user: User | null, course: Course): boolean {
  if (!user) return false;
  if (user.roles.includes('super')) return true;
  return course.myRole === 'owner' || course.myRole === 'teacher';
}

export function canManageProblem(user: User | null, problem: Problem): boolean {
  if (!user) return false;
  if (user.roles.includes('super')) return true;
  if ((problem.ownerId ?? problem.creatorId) !== user.id) return false;
  return user.roles.includes('admin') || user.roles.includes('teacher');
}

export function canManageContest(user: User | null, contest: Contest): boolean {
  if (!user) return false;
  if (user.roles.includes('super') || user.role === 'super') return true;
  if (contest.access?.canManage) return true;
  // 全站管理员
  if (user.roles.includes('admin') || user.role === 'admin') return true;
  // 创建者
  return contest.creatorId === user.id;
}

export function canManageHomework(user: User | null, homework: Homework, courses: Course[]): boolean {
  const course = courses.find((item) => item.id === homework.courseId);
  return Boolean(course && canManageCourse(user, course));
}

export function canViewSubmissionCode(user: User | null, submission: Submission, courses: Course[], homeworks: Homework[], contests: Contest[]): boolean {
  if (!user) return false;
  if (submission.userId === user.id) return true;
  if (user.roles.includes('super')) return true;
  if (user.roles.includes('teacher') && submission.contextType === 'homework') {
    const homework = homeworks.find((item) => item.id === submission.contextId);
    const course = homework ? courses.find((item) => item.id === homework.courseId) : undefined;
    return Boolean(course && (course.myRole === 'owner' || course.myRole === 'teacher'));
  }
  if (user.roles.includes('admin') && submission.contextType === 'contest') {
    const contest = contests.find((item) => item.id === submission.contextId);
    return Boolean(contest && contest.creatorId === user.id);
  }
  return false;
}
