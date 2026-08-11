// mock 后端的"内存数据库" + 业务逻辑。只被 shared/mocks/handlers/*.ts 调用（在 MSW 拦截器里执行），
// 前端业务代码不直接引用本文件 —— 这样才能保证页面代码走的是真实的 fetch('/api/...') 请求。
import { announcements, auditLogs, contests, courses, homeworks, problems, submissions, users, type MockCourse } from './mockData';
import { canManageContest, canManageCourse, canManageHomework, canManageProblem, canViewSubmissionCode } from '../auth/policy';
import { normalizeProblemIdLike } from '../lib/problemIdentity';
import type { AuditLog, Contest, ContestPersistPayload, Course, Homework, Problem, ProblemBankProgress, ProblemListMeta, RunResult, Submission, User } from '../types';

export const guestUser: User = {
  id: '__guest__',
  username: 'guest',
  realName: '游客',
  avatarText: '游',
  email: '',
  role: 'user',
  roles: ['user'],
  status: 'active',
  rating: 0,
  solved: 0,
  submissions: 0,
};

export class DomainError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const notFound = (message: string) => new DomainError(404, 'NOT_FOUND', message);
export const forbidden = (message = '无权访问该资源') => new DomainError(403, 'FORBIDDEN', message);
export const unauthorized = (message = '登录状态已失效，请重新登录') => new DomainError(401, 'UNAUTHORIZED', message);

const TOKEN_PREFIX = 'mock-token-';

export function issueToken(user: User): string {
  return `${TOKEN_PREFIX}${user.id}`;
}

export function userFromToken(authorizationHeader: string | null): User {
  const token = authorizationHeader?.replace(/^Bearer\s+/i, '') ?? '';
  if (!token) throw unauthorized();

  // 旧的纯 mock token(mock-token-<id>)
  if (token.startsWith(TOKEN_PREFIX)) {
    const userId = token.slice(TOKEN_PREFIX.length);
    const user = db.users.find((item) => item.id === userId);
    if (!user) throw unauthorized();
    return user;
  }

  // 过渡期兼容:登录/认证已接入真实后端,拿到的是真实 JWT。
  // 其它模块尚未有后端接口、仍走 mock,这里解析 JWT payload 里的 roles,
  // 映射到 mock 数据里对应角色的用户,让 mock handler 能正常鉴权返回数据。
  // 待某模块后端就绪后,该模块的 handler 会从 MSW 移除、改走真实后端,与此逻辑无关。
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64)) as { roles?: string[] };
    const role = (payload.roles?.[0] ?? 'user').toLowerCase();
    const user = db.users.find((item) => item.role === role) ?? db.users[0];
    if (!user) throw unauthorized();
    return user;
  } catch {
    throw unauthorized();
  }
}

export function userFromOptionalToken(authorizationHeader: string | null): User {
  if (!authorizationHeader) return guestUser;
  try {
    return userFromToken(authorizationHeader);
  } catch {
    return guestUser;
  }
}

function normalizeProblemRecord(problem: Problem): Problem {
  const ownerId = problem.ownerId ?? problem.creatorId;
  const ownerType = problem.ownerType === 'platform'
    ? (String(problem.creatorId ?? '').includes('teacher') ? 'teacher' : 'admin')
    : problem.ownerType;
  const reviewStatus = problem.reviewStatus
    ?? (problem.status === 'pending_review' ? 'pending' : problem.status === 'rejected' ? 'rejected' : problem.assetScope === 'public' ? 'approved' : 'none');
  const status = problem.status === 'pending_review' || problem.status === 'rejected' ? 'published' : problem.status;
  return { ...problem, ownerId, ownerType, reviewStatus, status };
}

function withProblemOwnerDisplay(problem: Problem): Problem {
  const ownerId = problem.ownerId ?? problem.creatorId;
  const owner = db.users.find((user) => user.id === ownerId);
  return {
    ...problem,
    ownerUsername: owner?.username ?? problem.ownerUsername,
    ownerRealName: owner?.realName ?? problem.ownerRealName,
  };
}

function makeContestContextProblem(base: Problem, user: User, contestId: string, overrides: Partial<Problem> = {}): Problem {
  const idInt = Math.floor(Date.now() + Math.random() * 1000);
  return withProblemOwnerDisplay({
    ...base,
    ...overrides,
    id: `P${idInt}`,
    idInt,
    kind: 'context',
    ownerType: 'admin',
    ownerId: user.id,
    assetScope: null,
    status: 'draft',
    reviewStatus: 'none',
    visibility: 'contest',
    creatorId: user.id,
    sourceContextType: 'contest',
    sourceContextId: contestId,
    referenceCount: 0,
    versionNo: base.versionNo ?? 1,
  });
}

export let db = {
  users: structuredClone(users),
  courses: structuredClone(courses),
  problems: structuredClone(problems).map(normalizeProblemRecord),
  contests: structuredClone(contests),
  homeworks: structuredClone(homeworks),
  announcements: structuredClone(announcements),
  submissions: [] as Submission[],
  submissionCodes: {} as Record<string, string>,
  auditLogs: structuredClone(auditLogs),
};

export let systemConfig = {
  site: {
    siteName: 'EduOJ 在线评测平台',
    subtitle: '高校在线评测与教学一体化平台',
    siteUrl: 'http://localhost:5173',
    logoUrl: '',
    faviconUrl: '',
    maintenance: false,
    maintenanceNotice: '',
    icp: '粤ICP备XXXXXXXX号',
    copyright: '© 2026 EduOJ 在线评测平台',
  },
  account: {
    openRegister: false,
    registerDomainWhitelist: ['campus.edu.cn', 'mail.campus.edu.cn'],
    defaultRole: 'USER',
    maxSessions: 3,
    ssoEnabled: false,
    requireEmailActivation: false,
  },
  security: {
    submitLimitEnabled: true,
    submitLimitPerMinute: 30,
    cooldownBaseSeconds: 15,
    cooldownMaxSeconds: 300,
    loginFailLockEnabled: true,
    loginFailThreshold: 5,
    loginFailLockMinutes: 15,
    passwordMinStrength: 'medium',
  },
  mail: {
    enabled: false,
    host: '',
    port: 465,
    encryption: 'TLS',
    username: '',
    password: '',
    fromName: 'EduOJ 平台',
    timeoutSeconds: 10,
    hasPassword: false,
  },
};

export let backups = [
  { id: 'bk-127', name: '全量备份 #127', createdAt: '2026-06-29T19:00:00.000Z', mode: '自动', size: '2.40 GB', status: '可恢复' },
  { id: 'bk-126', name: '全量备份 #126', createdAt: '2026-06-28T19:00:00.000Z', mode: '自动', size: '2.38 GB', status: '可恢复' },
  { id: 'bk-125', name: '全量备份 #125', createdAt: '2026-06-27T19:00:00.000Z', mode: '手动', size: '2.35 GB', status: '可恢复' },
];

export function resetDb() {
  db = {
    users: structuredClone(users),
    courses: structuredClone(courses),
    problems: structuredClone(problems).map(normalizeProblemRecord),
    contests: structuredClone(contests),
    homeworks: structuredClone(homeworks),
    announcements: structuredClone(announcements),
    submissions: [] as Submission[],
    submissionCodes: {} as Record<string, string>,
    auditLogs: structuredClone(auditLogs),
  };
  seedSubmissions();
}

export function log(user: User, capability: AuditLog['capability'], targetType: string, targetId: string, action: string, detail: string) {
  db.auditLogs.unshift({
    id: `a${Date.now()}`,
    operatorId: user.id,
    operatorRole: user.role,
    capability,
    targetType,
    targetId,
    action,
    detail,
    result: 'allow',
    createdAt: new Date().toISOString(),
  });
}

function nextContextProblemLabel(items: Array<{ label: string }>): string {
  const used = new Set(items.map((item) => item.label.toUpperCase()));
  for (let index = 0; index < 26; index += 1) {
    const label = String.fromCharCode(65 + index);
    if (!used.has(label)) return label;
  }
  return `P${items.length + 1}`;
}

function pickContextProblemLabel(requestedLabel: string | undefined, used: Set<string>, currentSize: number): string {
  const desired = requestedLabel?.trim().toUpperCase();
  if (desired && !used.has(desired)) {
    used.add(desired);
    return desired;
  }
  for (let index = 0; index < 26; index += 1) {
    const label = String.fromCharCode(65 + index);
    if (!used.has(label)) {
      used.add(label);
      return label;
    }
  }
  const fallback = `P${currentSize + 1}`;
  used.add(fallback);
  return fallback;
}

function normalizeContestProblems(items: unknown): Contest['problems'] {
  if (!Array.isArray(items)) return [];
  const usedLabels = new Set<string>();
  return items.flatMap((item, index) => {
    if (typeof item === 'string') {
      return [{ problemId: item, label: pickContextProblemLabel(undefined, usedLabels, index) }];
    }
    if (!item || typeof item !== 'object') return [];
    const candidate = item as Partial<Contest['problems'][number]> & { problemId?: string };
    if (!candidate.problemId) return [];
    return [{
      ...candidate,
      problemId: candidate.problemId,
      label: pickContextProblemLabel(candidate.label, usedLabels, index),
    }];
  });
}

// v2: 无 draft/upcoming,创建即 waiting
function deriveContestStatus(contest: Pick<Contest, 'status' | 'startAt' | 'endAt'>): Contest['status'] {
  if (contest.status === 'archived') return contest.status;
  const startMs = new Date(contest.startAt).getTime();
  const endMs = new Date(contest.endAt).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 'waiting';
  const now = Date.now();
  if (now < startMs) return 'waiting';
  if (now >= endMs) return 'ended';
  return 'running';
}

function withDerivedContestStatus(contest: Contest): Contest {
  return { ...contest, status: deriveContestStatus(contest) };
}

function normalizeHomeworkProblems(items: unknown, defaultScore = 100): Homework['problems'] {
  if (!Array.isArray(items)) return [];
  const usedLabels = new Set<string>();
  return items.flatMap((item, index) => {
    if (typeof item === 'string') {
      return [{ problemId: item, score: defaultScore, label: pickContextProblemLabel(undefined, usedLabels, index) }];
    }
    if (!item || typeof item !== 'object') return [];
    const candidate = item as Partial<Homework['problems'][number]> & { problemId?: string };
    if (!candidate.problemId) return [];
    return [{
      ...candidate,
      problemId: candidate.problemId,
      score: typeof candidate.score === 'number' ? candidate.score : defaultScore,
      label: pickContextProblemLabel(candidate.label, usedLabels, index),
    }];
  });
}

type ProblemPatch = Partial<Pick<Problem, 'title' | 'difficulty' | 'type' | 'tags' | 'statement' | 'status' | 'source' | 'inputDescription' | 'outputDescription' | 'sampleInput' | 'sampleOutput' | 'timeLimitMs' | 'memoryLimitMb' | 'visibility' | 'assetScope' | 'reviewStatus'>>;
type ProblemQuery = { owner?: 'mine' | 'all'; manageScope?: 'teacher' | 'admin'; status?: string; type?: string; search?: string; difficulty?: string; tag?: string; source?: string; pageNo?: string | number; pageSize?: string | number };

function isProblemPublic(problem: Problem): boolean {
  return problem.assetScope === 'public' || problem.visibility === 'public';
}

function isTeacherProblem(problem: Problem): boolean {
  return problem.ownerType === 'teacher' || problem.ownerId === 'u-teacher' || problem.creatorId === 'u-teacher';
}

function isAdminProblem(problem: Problem): boolean {
  return problem.ownerType === 'admin' || problem.ownerId === 'u-admin' || problem.creatorId === 'u-admin';
}

export const rules = {
  dashboard(user: User) {
    const myCourses = db.courses.filter((course) => course.studentIds.includes(user.id) || course.teacherIds.includes(user.id));
    const myHomeworks = db.homeworks.filter((homework) => myCourses.some((course) => course.id === homework.courseId));
    const mySubmissions = db.submissions.filter((submission) => submission.userId === user.id);
    return {
      myCourses,
      myHomeworks,
      mySubmissions,
      recommended: db.problems.filter((problem) => isProblemPublic(problem)).slice(0, 4),
      activeContest: db.contests.map(withDerivedContestStatus).find((contest) => contest.status === 'running'),
    };
  },

  /** 聚合题目的全局统计（提交数/通过率）+ 当前用户的个人状态（solved/tried） */
  attachProblemStats(problem: Problem, user: User | null): Problem {
    const subs = db.submissions.filter((s) => s.problemId === problem.id);
    const total = subs.length;
    const ac = subs.filter((s) => s.verdict === 'AC').length;
    const acceptance = total === 0 ? 0 : Math.round((ac * 1000) / total) / 10;
    const mySubs = user ? subs.filter((s) => s.userId === user.id) : [];
    const solved = mySubs.some((s) => s.verdict === 'AC');
    const tried = mySubs.length > 0;
    return withProblemOwnerDisplay({ ...problem, submissions: total, acceptance, solved, tried });
  },

  buildProblemListMeta(list: Problem[]): ProblemListMeta {
    const tags = new Map<string, number>();
    const solvedByMe = list.filter((problem) => problem.solved).length;
    for (const problem of list) {
      for (const tag of problem.tags) tags.set(tag, (tags.get(tag) ?? 0) + 1);
    }
    const topicTags = Array.from(tags.entries())
      .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0], 'zh-CN'))
      .slice(0, 7)
      .map(([key, count]) => ({ key, label: key, count }));
    return {
      summary: {
        total: list.length,
        solvedByMe,
        knowledgePointCount: tags.size,
      },
      topicTags,
      topicTagMoreCount: Math.max(0, tags.size - topicTags.length),
    };
  },

  paginate<T>(list: T[], pageNo: string | number | undefined = 1, pageSize: string | number | undefined = 12) {
    const safePageNo = Math.max(1, Number(pageNo) || 1);
    const safePageSize = Math.max(1, Number(pageSize) || 12);
    const from = (safePageNo - 1) * safePageSize;
    return {
      items: list.slice(from, from + safePageSize),
      page: { pageNo: safePageNo, pageSize: safePageSize, total: list.length },
    };
  },

  listProblems(user: User, query: ProblemQuery = {}) {
    let list = db.problems.slice();
    if (query.owner === 'mine') {
      list = list.filter((problem) => (problem.ownerId ?? problem.creatorId) === user.id && problem.kind === 'asset');
      if (query.manageScope) list = list.filter((problem) => problem.ownerType === query.manageScope);
    }
    if (query.owner === 'all' && query.manageScope) list = list.filter((problem) => problem.ownerType === query.manageScope);
    if (user.role === 'user') list = list.filter((problem) => isProblemPublic(problem) && problem.status === 'published');
    if (query.type && query.type !== 'all') list = list.filter((problem) => problem.type === query.type);
    if (query.difficulty && query.difficulty !== 'all') list = list.filter((problem) => problem.difficulty === query.difficulty);
    if (query.tag && query.tag !== 'all') list = list.filter((problem) => problem.tags.includes(query.tag!));
    if (query.source && query.source !== 'all') list = list.filter((problem) => problem.source.includes(query.source!));
    if (query.status && !['all', 'solved', 'tried', 'todo'].includes(query.status)) {
      list = list.filter((problem) => problem.status === query.status);
    }
    if (query.search) {
      const q = query.search!.toLowerCase();
      list = list.filter((problem) =>
        problem.title.toLowerCase().includes(q)
        || problem.id.toLowerCase().includes(q)
        || problem.tags.some((tag) => tag.toLowerCase().includes(q))
        || problem.source.toLowerCase().includes(q)
        || (problem.assetScope ?? '').toLowerCase().includes(q)
        || (problem.kind ?? '').toLowerCase().includes(q));
    }
    const withStats = list.map((problem) => rules.attachProblemStats(problem, user));
    const filtered = !query.status || query.status === 'all' ? withStats : withStats.filter((problem) => {
      if (query.status === 'solved') return Boolean(problem.solved);
      if (query.status === 'tried') return Boolean(problem.tried) && !problem.solved;
      if (query.status === 'todo') return !problem.solved && !problem.tried;
      return true;
    });
    const meta = rules.buildProblemListMeta(filtered);
    const pagingRequested = query.pageNo !== undefined || query.pageSize !== undefined;
    const paged = pagingRequested ? rules.paginate(filtered, query.pageNo, query.pageSize) : null;
    const page = paged?.page ?? { pageNo: 1, pageSize: filtered.length, total: filtered.length };
    const items = paged?.items ?? filtered;
    return { items, page, meta };
  },

  getProblemBankProgress(user: User | null): ProblemBankProgress {
    const visible = db.problems
      .filter((problem) => isProblemPublic(problem) && problem.status === 'published')
      .map((problem) => rules.attachProblemStats(problem, user));
    const solved = visible.filter((problem) => problem.solved).length;
    const total = visible.length;
    const counts = {
      easy: { solved: 0, total: 0 },
      mid: { solved: 0, total: 0 },
      hard: { solved: 0, total: 0 },
    };
    const byKnowledge = new Map<string, { solved: number; total: number }>();
    for (const problem of visible) {
      counts[problem.difficulty].total += 1;
      if (problem.solved) counts[problem.difficulty].solved += 1;
      for (const tag of problem.tags) {
        const row = byKnowledge.get(tag) ?? { solved: 0, total: 0 };
        row.total += 1;
        if (problem.solved) row.solved += 1;
        byKnowledge.set(tag, row);
      }
    }
    const dailyCounts = new Map<string, number>();
    if (user) {
      for (const submission of db.submissions.filter((item) => item.userId === user.id && item.contextType === 'public')) {
        const date = submission.submittedAt.slice(0, 10);
        dailyCounts.set(date, (dailyCounts.get(date) ?? 0) + 1);
      }
    }
    const today = new Date();
    const cells: number[] = [];
    let streakDays = 0;
    for (let offset = 13; offset >= 0; offset -= 1) {
      const date = new Date(today);
      date.setDate(today.getDate() - offset);
      const key = date.toISOString().slice(0, 10);
      const count = dailyCounts.get(key) ?? 0;
      cells.push(count <= 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4);
    }
    for (let offset = 0; ; offset += 1) {
      const date = new Date(today);
      date.setDate(today.getDate() - offset);
      const key = date.toISOString().slice(0, 10);
      if ((dailyCounts.get(key) ?? 0) <= 0) break;
      streakDays += 1;
    }
    return {
      percent: total === 0 ? 0 : solved / total,
      solved,
      total,
      byDifficulty: counts,
      streak: { days: streakDays, cells },
      byKnowledge: Array.from(byKnowledge.entries())
        .map(([tag, stat]) => ({ tag, solved: stat.solved, total: stat.total }))
        .sort((a, b) => (b.total - a.total) || a.tag.localeCompare(b.tag, 'zh-CN')),
    };
  },

  getProblem(id: string, user: User | null = null) {
    const problem = db.problems.find((item) => normalizeProblemIdLike(item.id) === normalizeProblemIdLike(id));
    if (!problem) throw notFound('题目不存在');
    return rules.attachProblemStats(problem, user);
  },

  createProblem(user: User, payload: Partial<Problem>) {
    if (!user.roles.includes('admin') && !user.roles.includes('teacher') && !user.roles.includes('super')) throw forbidden();
    const idInt = Math.floor(1700 + Math.random() * 800);
    const problem: Problem = {
      id: `P${idInt}`,
      idInt,
      title: payload.title || '新建题目',
      type: payload.type || 'program',
      difficulty: payload.difficulty || 'mid',
      kind: payload.kind || 'asset',
      ownerType: (payload as { manageScope?: 'teacher' | 'admin' }).manageScope || (user.roles.includes('admin') && !user.roles.includes('teacher') ? 'admin' : 'teacher'),
      ownerId: user.id,
      assetScope: payload.kind === 'context' ? null : (payload.assetScope || 'personal'),
      status: 'draft',
      reviewStatus: 'none',
      visibility: payload.visibility || ((payload.kind || 'asset') === 'context' ? 'private' : ((payload as { manageScope?: 'teacher' | 'admin' }).manageScope === 'admin' || (user.roles.includes('admin') && !user.roles.includes('teacher')) ? 'private' : 'course')),
      creatorId: user.id,
      courseId: payload.courseId,
      referenceCount: payload.referenceCount ?? Math.floor(Math.random() * 6),
      tags: payload.tags || ['模拟'],
      source: `${user.realName}原创`,
      acceptance: 0,
      submissions: 0,
      statement: payload.statement || '请补充题目描述。',
      inputDescription: '请补充输入说明。',
      outputDescription: '请补充输出说明。',
      sampleInput: '1 2',
      sampleOutput: '3',
      timeLimitMs: 1000,
      memoryLimitMb: 256,
      versionNo: 1,
    };
    db.problems.unshift(withProblemOwnerDisplay(problem));
    log(user, user.roles.includes('teacher') ? 'problem.course.create' : 'problem.create.own', 'problem', problem.id, '创建题目', problem.title);
    return withProblemOwnerDisplay(problem);
  },

  updateProblem(user: User, id: string, patch: ProblemPatch) {
    const problem = db.problems.find((item) => item.id === id);
    if (!problem) throw notFound('题目不存在');
    if (!canManageProblem(user, problem)) throw forbidden();
    Object.assign(problem, patch, { versionNo: problem.versionNo + 1 });
    log(user, 'problem.update.own', 'problem', id, '编辑题目', problem.title);
    return problem;
  },

  publishProblem(user: User, id: string) {
    const problem = db.problems.find((item) => item.id === id);
    if (!problem) throw notFound('题目不存在');
    if (!canManageProblem(user, problem)) throw forbidden();
    problem.status = 'published';
    if (problem.assetScope === 'public') problem.visibility = 'public';
    log(user, 'problem.publish.own', 'problem', id, '发布题目', problem.title);
    return problem;
  },

  submitProblemForReview(user: User, id: string) {
    const problem = db.problems.find((item) => item.id === id);
    if (!problem) throw notFound('题目不存在');
    if (!canManageProblem(user, problem)) throw forbidden();
    problem.reviewStatus = 'pending';
    log(user, 'problem.update.own', 'problem', id, '提交审核', problem.title);
    return problem;
  },

  retireProblem(user: User, id: string) {
    const problem = db.problems.find((item) => item.id === id);
    if (!problem) throw notFound('题目不存在');
    if (!canManageProblem(user, problem)) throw forbidden();
    problem.status = 'retired';
    log(user, 'problem.delete.own', 'problem', id, '下架题目', problem.title);
    return problem;
  },

  deleteProblem(user: User, id: string) {
    const problem = db.problems.find((item) => item.id === id);
    if (!problem) throw notFound('题目不存在');
    if (!canManageProblem(user, problem)) throw forbidden();
    db.problems = db.problems.filter((item) => item.id !== id);
    log(user, 'problem.delete.own', 'problem', id, '删除题目', problem.title);
    return true;
  },

  importProblems(user: User, payload: Array<Partial<Problem>>) {
    if (!user.roles.includes('admin') && !user.roles.includes('teacher') && !user.roles.includes('super')) throw forbidden();
    const created = payload.map((item) => rules.createProblem(user, item));
    log(user, user.roles.includes('teacher') ? 'problem.course.create' : 'problem.create.own', 'problem', 'batch', '批量导入题目', `导入 ${created.length} 道`);
    return created;
  },

  reviewProblem(user: User, id: string, pass: boolean) {
    if (!user.roles.includes('super')) throw forbidden();
    const problem = db.problems.find((item) => item.id === id);
    if (!problem) throw notFound('题目不存在');
    if (pass) {
      problem.assetScope = 'public';
      problem.reviewStatus = 'approved';
      problem.visibility = 'public';
    } else {
      problem.assetScope = 'personal';
      problem.reviewStatus = 'rejected';
    }
    log(user, 'problem.review.public', 'problem', id, pass ? '审核通过' : '审核驳回', problem.title);
    return problem;
  },

  setProblemPublicVisibility(user: User, id: string, publicVisible: boolean) {
    if (!user.roles.includes('super')) throw forbidden();
    const problem = db.problems.find((item) => item.id === id);
    if (!problem) throw notFound('题目不存在');
    problem.assetScope = publicVisible ? 'public' : 'personal';
    problem.reviewStatus = publicVisible ? 'approved' : 'none';
    problem.visibility = publicVisible ? 'public' : (problem.ownerType === 'admin' ? 'private' : 'course');
    log(user, 'problem.manage.all', 'problem', id, publicVisible ? '设为公共题库可见' : '移出公共题库', problem.title);
    return problem;
  },

  runCode(problemId: string, language: string, code: string): RunResult {
    const problem = db.problems.find((item) => item.id === problemId);
    if (!problem) throw notFound('题目不存在');
    const samples = problem.samples?.length
      ? problem.samples
      : [{ input: problem.sampleInput, output: problem.sampleOutput }];
    const compileFailed = !code.trim();
    const testcaseResults = samples.map((sample, index) => {
      const verdict = compileFailed ? 'CE' : 'AC';
      return {
        tcIndex: index + 1,
        verdict,
        timeMs: compileFailed ? 0 : Math.floor(20 + Math.random() * 40),
        memoryKb: compileFailed ? 0 : Math.floor(5200 + Math.random() * 1600),
        isSample: true,
        input: sample.input,
        expected: sample.output,
        output: compileFailed ? '' : sample.output,
      };
    });
    return {
      runId: `r${Date.now()}`,
      problemId,
      language,
      verdict: compileFailed ? 'CE' : 'AC',
      timeMs: testcaseResults.reduce((max, tc) => Math.max(max, tc.timeMs), 0),
      memoryKb: testcaseResults.reduce((max, tc) => Math.max(max, tc.memoryKb), 0),
      compileOutput: compileFailed ? 'empty source' : '',
      compileError: compileFailed ? 'compile failed' : undefined,
      testcaseResults,
    };
  },

  submit(user: User, problemId: string, contextType: Submission['contextType'] = 'public', contextId?: string, answer?: string, language?: string, code?: string) {
    const problem = db.problems.find((item) => item.id === problemId);
    // 填空题:走字符串比对分支,不进"判题机",无用时/内存;正确即 AC 100 分,否则 WA 0 分。
    // 规则与 §4.5 blankConfig 一致:默认 trim + 忽略大小写,便于教学侧宽容比对。
    if (problem?.type === 'blank') {
      const normalize = (value: string) => value.trim().toLowerCase();
      const submitted = normalize(answer ?? '');
      const expected = normalize(problem.answer ?? '');
      const passed = submitted.length > 0 && submitted === expected;
      const subId = `s${Date.now()}`;
      const submission: Submission = {
        id: subId,
        userId: user.id,
        problemId,
        contextType,
        contextId,
        language: 'blank',
        codeLength: (answer ?? '').length,
        verdict: passed ? 'AC' : 'WA',
        score: passed ? 100 : 0,
        judgeStatus: 'finished',
        problemVersionNo: problem?.versionNo ?? 1,
        testdataVersion: 1,
        ip: '127.0.0.1',
        submittedAt: new Date().toISOString(),
        judgedAt: new Date().toISOString(),
      };
      db.submissionCodes[subId] = answer ?? '';
      db.submissions.unshift(submission);
      return submission;
    }
    const roll = Math.random();
    const isCE = !code?.trim() || (language === 'c' && roll < 0.4);
    const isAC = !isCE && roll > 0.28;
    const subId = `s${Date.now()}`;
    const testcaseResults: Submission['testcaseResults'] = isCE ? [] : Array.from({ length: 5 }, (_, i) => {
      const tcAC = isAC || Math.random() > 0.3;
      return {
        tcIndex: i + 1,
        verdict: tcAC ? 'AC' : 'WA',
        score: tcAC ? 20 : 0,
        timeMs: Math.floor(2 + Math.random() * 30),
        memoryKb: Math.floor(3000 + Math.random() * 2000),
        isSample: i < 2,
        ...(i < 2 ? {
          input: `3 7\n1 2 3`,
          expected: `1 3`,
          output: tcAC ? `1 3` : `2 3`,
        } : {}),
      };
    });
    const sourceCode = code ?? '#include <bits/stdc++.h>\nusing namespace std;\nint main(){return 0;}';
    const submission: Submission = {
      id: subId,
      userId: user.id,
      problemId,
      contextType,
      contextId,
      language: language || 'cpp17',
      codeLength: sourceCode.length,
      verdict: isCE ? 'CE' : isAC ? 'AC' : 'WA',
      score: isCE ? 0 : isAC ? 100 : testcaseResults.reduce((s, tc) => s + (tc.score ?? 0), 0),
      timeMs: isCE ? 0 : Math.floor(20 + Math.random() * 120),
      memoryKb: isCE ? 0 : Math.floor(5000 + Math.random() * 4000),
      judgeStatus: 'finished',
      compileOutput: isCE ? 'main.cpp:3:1: error: expected \';\' before \'}\' token\n    3 | }\n      | ^\ncompilation terminated due to -Wfatal-errors.' : undefined,
      problemVersionNo: problem?.versionNo ?? 1,
      testdataVersion: 1,
      ip: '127.0.0.1',
      submittedAt: new Date().toISOString(),
      judgedAt: isCE ? undefined : new Date().toISOString(),
      testcaseResults,
    };
    db.submissionCodes[subId] = sourceCode;
    db.submissions.unshift(submission);
    return submission;
  },

  listSubmissions(user: User | null, filter: { contextType?: Submission['contextType']; contextId?: string; problemId?: string } = {}) {
    let list = db.submissions.slice();
    // 匿名/公开列表只暴露元信息；详情/代码仍在独立接口做权限控制。
    const isContestView = filter.contextType === 'contest';
    const isAnonymous = !user || user.id === guestUser.id;
    if (!isAnonymous && user.role === 'user' && !isContestView) list = list.filter((submission) => submission.userId === user.id);
    if (filter.contextType) list = list.filter((submission) => submission.contextType === filter.contextType);
    if (filter.contextId !== undefined) list = list.filter((submission) => submission.contextId === filter.contextId);
    if (filter.problemId) list = list.filter((submission) => submission.problemId === filter.problemId);
    return list;
  },

  getSubmission(user: User, id: string) {
    const submission = db.submissions.find((item) => item.id === id);
    if (!submission) throw notFound('提交不存在');
    if (user.role === 'user' && submission.userId !== user.id) throw forbidden();
    // 补全缺失字段：历史数据可能没有 testcaseResults / compileOutput
    if (!submission.testcaseResults) {
      const isCE = submission.verdict === 'CE';
      submission.testcaseResults = isCE ? [] : Array.from({ length: 5 }, (_, i) => {
        const tcAC = submission.verdict === 'AC' || Math.random() > 0.3;
        return {
          tcIndex: i + 1,
          verdict: tcAC ? 'AC' : 'WA',
          score: tcAC ? 20 : 0,
          timeMs: Math.floor(2 + Math.random() * 30),
          memoryKb: Math.floor(3000 + Math.random() * 2000),
          isSample: i < 2,
          ...(i < 2 ? { input: '3 7\n1 2 3', expected: '1 3', output: tcAC ? '1 3' : '2 3' } : {}),
        };
      });
    }
    if (submission.verdict === 'CE' && !submission.compileOutput) {
      submission.compileOutput = 'main.cpp:3:1: error: expected \';\' before \'}\' token\n    3 | }\n      | ^\ncompilation terminated due to -Wfatal-errors.';
      submission.compileError = 'compilation terminated';
    }
    return submission;
  },

  getSubmissionCode(user: User, id: string) {
    const submission = db.submissions.find((item) => item.id === id);
    if (!submission) throw notFound('提交不存在');
    if (!canViewSubmissionCode(user, submission, db.courses, db.homeworks, db.contests)) throw forbidden();
    log(user, 'homework.grade.own', 'submission', id, '查看代码', `${submission.problemId} / ${submission.userId}`);
    return db.submissionCodes[id] ?? '';
  },

  listContests(user: User | null, owner?: 'mine') {
    let list = db.contests.slice();
    if (owner === 'mine') {
      if (!user || user.id === guestUser.id) return [];
      list = list.filter((contest) => contest.creatorId === user.id);
    }
    return list.map(withDerivedContestStatus);
  },

  createContest(user: User, payload: ContestPersistPayload) {
    if (!user.roles.includes('admin') && !user.roles.includes('super')) throw forbidden();
    const contest: Contest = {
      id: `ct-${Date.now()}`,
      title: payload.title || '新建比赛',
      description: payload.description ?? '',
      creatorId: user.id,
      format: payload.format || 'ACM',
      visibility: payload.visibility || 'private',
      status: 'waiting', // v2: 创建即 waiting,无 draft
      startAt: payload.startAt || new Date().toISOString(),
      endAt: payload.endAt || new Date(Date.now() + 7200000).toISOString(),
      participants: 0,
      problems: [],
      allowVirtual: payload.allowVirtual ?? true,
      rated: payload.rated ?? false,
      examMode: payload.examMode ?? false,
      frozen: false,
      competitive: payload.competitive,
    };
    db.contests.unshift(contest);
    log(user, 'contest.create.own', 'contest', contest.id, '创建比赛', contest.title);
    return withDerivedContestStatus(contest);
  },

  updateContest(user: User, id: string, patch: ContestPersistPayload | (Partial<Contest> & { frozen?: boolean })) {
    const contest = db.contests.find((item) => item.id === id);
    if (!contest) throw notFound('比赛不存在');
    if (!canManageContest(user, contest)) throw forbidden();
    if ('frozen' in patch && Object.keys(patch).length === 1) {
      const active = Boolean(patch.frozen);
      contest.frozen = active;
      const competitive = { ...(contest.competitive || {}) } as any;
      competitive.freeze = {
        enabled: competitive.freeze?.enabled ?? false,
        freezeMinutes: competitive.freeze?.freezeMinutes ?? 60,
        hideOwnResult: competitive.freeze?.hideOwnResult ?? false,
        active,
      };
      contest.competitive = competitive;
    } else {
      const full = patch as ContestPersistPayload;
      contest.title = full.title;
      contest.description = full.description;
      // v2: format 不可切换(赛制锁定)
      contest.visibility = full.visibility;
      contest.password = full.password || undefined;
      contest.startAt = full.startAt;
      contest.endAt = full.endAt;
      contest.allowVirtual = full.allowVirtual ?? true;
      contest.rated = full.rated;
      contest.examMode = Boolean(full.examMode);
      contest.competitive = full.competitive;
    }
    log(user, 'contest.update.own', 'contest', contest.id, '编辑比赛', contest.title);
    return withDerivedContestStatus(contest);
  },

  deleteContest(user: User, id: string) {
    const contest = db.contests.find((item) => item.id === id);
    if (!contest) throw notFound('比赛不存在');
    if (!canManageContest(user, contest)) throw forbidden();
    db.contests = db.contests.filter((item) => item.id !== id);
    log(user, 'contest.delete.own', 'contest', id, '删除比赛', contest.title);
    return true;
  },

  addContestProblem(user: User, contestId: string, problemId: string, label?: string) {
    const contest = db.contests.find((item) => item.id === contestId);
    if (!contest) throw notFound('比赛不存在');
    if (!canManageContest(user, contest)) throw forbidden();
    const normalizedProblemId = normalizeProblemIdLike(problemId);
    const old = contest.problems.find((item) => normalizeProblemIdLike(item.problemId) === normalizedProblemId);
    if (!old) {
      contest.problems.push({
        problemId,
        label: (label || nextContextProblemLabel(contest.problems)).toUpperCase(),
      });
    }
    log(user, 'contest.update.own', 'contest', contest.id, '添加比赛题目', `${contest.title} / ${problemId}`);
    return contest;
  },

  getContest(contestId: string) {
    const contest = db.contests.find((item) => item.id === contestId);
    if (!contest) throw notFound('比赛不存在');
    return withDerivedContestStatus(contest);
  },

  // v2 移除 publishContest(创建即 waiting,无需发布)
  // publishContest 已删除

  archiveContest(user: User, contestId: string) {
    const contest = db.contests.find((item) => item.id === contestId);
    if (!contest) throw notFound('比赛不存在');
    if (!canManageContest(user, contest)) throw forbidden();
    contest.status = 'archived';
    log(user, 'contest.update.own', 'contest', contest.id, '归档比赛', contest.title);
    return withDerivedContestStatus(contest);
  },

  importContestProblemFromAsset(user: User, contestId: string, assetProblemId: string, patch: Partial<Contest['problems'][number]>) {
    const contest = db.contests.find((item) => item.id === contestId);
    if (!contest) throw notFound('比赛不存在');
    if (!canManageContest(user, contest)) throw forbidden();
    const asset = db.problems.find((problem) => normalizeProblemIdLike(problem.id) === normalizeProblemIdLike(assetProblemId));
    if (!asset) throw notFound('题库题不存在');
    const cloned = makeContestContextProblem(asset, user, contestId, {
      title: asset.title,
      difficulty: asset.difficulty,
      type: asset.type,
      originProblemId: asset.idInt ?? Number(normalizeProblemIdLike(asset.id)),
      source: asset.source || '比赛内复制',
      statement: asset.statement,
      inputDescription: asset.inputDescription,
      outputDescription: asset.outputDescription,
      sampleInput: asset.sampleInput,
      sampleOutput: asset.sampleOutput,
      samples: asset.samples ? structuredClone(asset.samples) : undefined,
      constraints: asset.constraints,
      timeLimitMs: asset.timeLimitMs,
      memoryLimitMb: asset.memoryLimitMb,
      allowedLanguages: asset.allowedLanguages ? [...asset.allowedLanguages] : undefined,
      checkerType: asset.checkerType,
      stopOnFirstFailure: asset.stopOnFirstFailure,
      reportMode: asset.reportMode,
      spjCode: asset.spjCode,
      spjLanguage: asset.spjLanguage,
      functionTemplates: asset.functionTemplates ? structuredClone(asset.functionTemplates) : undefined,
      blankConfig: asset.blankConfig ? structuredClone(asset.blankConfig) : undefined,
      blankScore: asset.blankScore,
      testcaseId: asset.testcaseId,
    });
    db.problems.unshift(cloned);
    contest.problems.push({
      label: (patch.label || nextContextProblemLabel(contest.problems)).toUpperCase(),
      problemId: cloned.id,
      score: patch.score ?? 100,
      weight: patch.weight ?? (contest.format === 'OI' ? 100 : 0),
      aliasTitle: patch.aliasTitle,
      problemTitle: cloned.title,
      problemDifficulty: cloned.difficulty,
      problemKind: 'context',
      problemAssetScope: undefined,
      problemOwnerType: 'admin',
      originProblemId: cloned.originProblemId,
      testcaseId: cloned.testcaseId,
    });
    log(user, 'contest.update.own', 'contest', contest.id, '复制题库题到比赛', `${contest.title} / ${asset.title}`);
    return withDerivedContestStatus(contest);
  },

  createContestProblemEntry(user: User, contestId: string, patch: Partial<Contest['problems'][number]> & { title: string; type?: Problem['type']; difficulty?: Problem['difficulty'] }) {
    const contest = db.contests.find((item) => item.id === contestId);
    if (!contest) throw notFound('比赛不存在');
    if (!canManageContest(user, contest)) throw forbidden();
    const created = makeContestContextProblem({
      id: 'P0',
      title: patch.title,
      type: patch.type ?? 'program',
      difficulty: patch.difficulty ?? 'mid',
      kind: 'context',
      assetScope: null,
      status: 'draft',
      reviewStatus: 'none',
      visibility: 'contest',
      tags: [],
      source: '比赛内创建',
      acceptance: 0,
      submissions: 0,
      statement: '请补充题目描述。',
      inputDescription: '请补充输入说明。',
      outputDescription: '请补充输出说明。',
      sampleInput: '',
      sampleOutput: '',
      timeLimitMs: 1000,
      memoryLimitMb: 256,
      versionNo: 1,
    }, user, contestId);
    db.problems.unshift(created);
    contest.problems.push({
      label: (patch.label || nextContextProblemLabel(contest.problems)).toUpperCase(),
      problemId: created.id,
      score: patch.score ?? 100,
      weight: patch.weight ?? (contest.format === 'OI' ? 100 : 0),
      aliasTitle: patch.aliasTitle,
      problemTitle: created.title,
      problemDifficulty: created.difficulty,
      problemKind: 'context',
      problemOwnerType: 'admin',
    });
    log(user, 'contest.update.own', 'contest', contest.id, '创建比赛题', `${contest.title} / ${patch.title}`);
    return withDerivedContestStatus(contest);
  },

  updateContestProblemEntry(user: User, contestId: string, problemId: string, patch: Partial<Contest['problems'][number]>) {
    const contest = db.contests.find((item) => item.id === contestId);
    if (!contest) throw notFound('比赛不存在');
    if (!canManageContest(user, contest)) throw forbidden();
    const item = contest.problems.find((problem) => normalizeProblemIdLike(problem.problemId) === normalizeProblemIdLike(problemId));
    if (!item) throw notFound('比赛题不存在');
    Object.assign(item, patch.label ? { ...patch, label: patch.label.toUpperCase() } : patch);
    log(user, 'contest.update.own', 'contest', contest.id, '更新比赛题', `${contest.title} / ${item.problemId}`);
    return withDerivedContestStatus(contest);
  },

  removeContestProblemEntry(user: User, contestId: string, problemId: string) {
    const contest = db.contests.find((item) => item.id === contestId);
    if (!contest) throw notFound('比赛不存在');
    if (!canManageContest(user, contest)) throw forbidden();
    contest.problems = contest.problems.filter((item) => normalizeProblemIdLike(item.problemId) !== normalizeProblemIdLike(problemId));
    db.problems = db.problems.filter((item) => !(item.kind === 'context' && item.sourceContextType === 'contest' && item.sourceContextId === contestId && normalizeProblemIdLike(item.id) === normalizeProblemIdLike(problemId)));
    log(user, 'contest.update.own', 'contest', contest.id, '移除比赛题', `${contest.title} / ${problemId}`);
    return withDerivedContestStatus(contest);
  },

  removeContestProblem(user: User, contestId: string, problemId: string) {
    const contest = db.contests.find((item) => item.id === contestId);
    if (!contest) throw notFound('比赛不存在');
    if (!canManageContest(user, contest)) throw forbidden();
    contest.problems = contest.problems.filter((item) => normalizeProblemIdLike(item.problemId) !== normalizeProblemIdLike(problemId));
    log(user, 'contest.update.own', 'contest', contest.id, '移除比赛题目', `${contest.title} / ${problemId}`);
    return withDerivedContestStatus(contest);
  },

  // v2 移除 registerContest / unregisterContest(无报名机制)
  // registerContest 已删除

  listCourses(user: User, scope: 'my' | 'all' = 'my') {
    let list = db.courses.slice();
    if (scope === 'my' && !user.roles.includes('super')) {
      list = list.filter((course) => course.studentIds.includes(user.id) || course.teacherIds.includes(user.id));
    }
    return list;
  },

  getCourse(courseId: string) {
    return db.courses.find((course) => course.id === courseId) ?? null;
  },

  /** 课程公告："" 表示全局公告，courseId 表示特定课程。返回 pinned 在前、时间倒序。 */
  listAnnouncements(courseId?: string) {
    return db.announcements
      .filter((item) => !courseId || item.courseId === courseId || item.courseId === '')
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      });
  },

  createCourse(user: User, payload: Partial<Course> & { code?: string; term?: string; teacherIds?: string[] }) {
    if (!user.roles.includes('teacher') && !user.roles.includes('super')) throw forbidden();
    const course: MockCourse = {
      id: `c-${Date.now()}`,
      name: payload.name || '新建课程',
      code: payload.code || 'CS-NEW',
      term: payload.term || '2026 秋',
      teacherIds: payload.teacherIds || [user.id],
      studentIds: [],
      status: 'active',
      progress: 0,
      score: 0,
      joinCode: `J${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      visibility: payload.visibility || 'private',
      ownerId: String(user.id),
      memberCount: 0,
    };
    db.courses.unshift(course);
    log(user, user.roles.includes('super') ? 'course.manage.all' : 'course.create.own', 'course', course.id, '创建课程', course.name);
    return course;
  },

  updateCourse(user: User, id: string, patch: Partial<Course>) {
    const course = db.courses.find((item) => item.id === id);
    if (!course) throw notFound('课程不存在');
    if (!canManageCourse(user, course)) throw forbidden();
    Object.assign(course, patch);
    log(user, user.roles.includes('super') ? 'course.manage.all' : 'course.update.own', 'course', course.id, '编辑课程', course.name);
    return course;
  },

  resetStudentPassword(user: User, courseId: string, studentId: string) {
    const course = db.courses.find((item) => item.id === courseId);
    if (!course || !canManageCourse(user, course)) throw forbidden();
    const target = db.users.find((item) => item.id === studentId);
    if (!target) throw notFound('学生不存在');
    log(user, 'user.reset.course', 'user', studentId, '重置密码', target.realName);
    return { tempPassword: 'EduOJ@2026' };
  },

  removeCourseStudent(user: User, courseId: string, studentId: string) {
    const course = db.courses.find((item) => item.id === courseId);
    if (!course || !canManageCourse(user, course)) throw forbidden();
    course.studentIds = course.studentIds.filter((id) => id !== studentId);
    log(user, 'course.student.remove.own', 'course', courseId, '移除学生', studentId);
    return course;
  },

  importStudents(user: User, courseId: string, names: string[]) {
    const course = db.courses.find((item) => item.id === courseId);
    if (!course) throw notFound('课程不存在');
    if (!canManageCourse(user, course)) throw forbidden();
    const created = names.map((name, index) => {
      const userItem: User = {
        id: `u-import-${Date.now()}-${index}`,
        username: `tmp${Date.now()}${index}`,
        realName: name.trim() || `导入学生${index + 1}`,
        avatarText: (name.trim() || '学').slice(0, 1),
        email: '',
        className: '计算机2301',
        role: 'user',
        roles: ['user'],
        status: 'pending',
        rating: 1500,
        solved: 0,
        submissions: 0,
      };
      db.users.push(userItem);
      course.studentIds.push(userItem.id);
      return userItem;
    });
    log(user, 'course.student.import.own', 'course', courseId, '导入学生', `导入 ${created.length} 人`);
    return created;
  },

  listHomeworks(user: User, scope: 'my' | 'teaching' = 'my') {
    // super / admin:返回全部作业(用于课程详情页展示)
    if (user.roles.includes('super') || user.roles.includes('admin')) return db.homeworks.slice();
    const courseList = scope === 'teaching'
      ? db.courses.filter((course) => course.teacherIds.includes(user.id))
      : db.courses.filter((course) => course.teacherIds.includes(user.id) || course.studentIds.includes(user.id));
    return db.homeworks.filter((homework) => courseList.some((course) => course.id === homework.courseId));
  },

  createHomework(user: User, payload: Partial<Homework>) {
    const course = db.courses.find((item) => item.id === payload.courseId);
    if (!course || !canManageCourse(user, course)) throw forbidden();
    const normalizedProblems = normalizeHomeworkProblems(payload.problems, 100);
    const homework: Homework = {
      id: `hw-${Date.now()}`,
      courseId: course.id,
      title: payload.title || '新建作业',
      status: 'draft',
      startAt: new Date().toISOString(),
      deadlineAt: new Date(Date.now() + 7 * 86400000).toISOString(),
      allowLate: true,
      latePenaltyPercent: 20,
      maxSubmissions: 50,
      creatorId: user.id,
      problems: normalizedProblems.length ? normalizedProblems : [{ problemId: 'P1001', score: 100, label: 'A' }],
      submittedCount: 0,
      totalStudents: course.studentIds.length,
    };
    db.homeworks.unshift(homework);
    log(user, 'homework.create.own', 'homework', homework.id, '创建作业', homework.title);
    return homework;
  },

  updateHomework(user: User, id: string, patch: Partial<Homework>) {
    const homework = db.homeworks.find((item) => item.id === id);
    if (!homework || !canManageHomework(user, homework, db.courses)) throw forbidden();
    Object.assign(homework, patch.problems ? { ...patch, problems: normalizeHomeworkProblems(patch.problems, 100) } : patch);
    log(user, 'homework.update.own', 'homework', id, '编辑作业', homework.title);
    return homework;
  },

  publishHomework(user: User, id: string) {
    const homework = db.homeworks.find((item) => item.id === id);
    if (!homework || !canManageHomework(user, homework, db.courses)) throw forbidden();
    homework.status = 'published';
    log(user, 'homework.publish.own', 'homework', id, '发布作业', homework.title);
    return homework;
  },

  addHomeworkProblem(user: User, id: string, problemId: string, score = 20, label?: string) {
    const homework = db.homeworks.find((item) => item.id === id);
    if (!homework || !canManageHomework(user, homework, db.courses)) throw forbidden();
    const normalizedProblemId = normalizeProblemIdLike(problemId);
    const old = homework.problems.find((item) => normalizeProblemIdLike(item.problemId) === normalizedProblemId);
    if (old) old.score = score;
    else homework.problems.push({ problemId, score, label: (label || nextContextProblemLabel(homework.problems)).toUpperCase() });
    log(user, 'homework.update.own', 'homework', id, '添加作业题目', `${problemId} / ${score}`);
    return homework;
  },

  removeHomeworkProblem(user: User, id: string, problemId: string) {
    const homework = db.homeworks.find((item) => item.id === id);
    if (!homework || !canManageHomework(user, homework, db.courses)) throw forbidden();
    homework.problems = homework.problems.filter((item) => normalizeProblemIdLike(item.problemId) !== normalizeProblemIdLike(problemId));
    log(user, 'homework.update.own', 'homework', id, '移除作业题目', problemId);
    return homework;
  },

  gradeStudent(user: User, homeworkId: string, studentId: string, scores: Record<string, number>) {
    const homework = db.homeworks.find((item) => item.id === homeworkId);
    if (!homework || !canManageHomework(user, homework, db.courses)) throw forbidden();
    log(user, 'homework.grade.own', 'homework', homeworkId, '保存批改分数', `${studentId}: ${Object.values(scores).reduce((sum, score) => sum + score, 0)} 分`);
    return { studentId, homeworkId, scores };
  },

  runPlagiarism(user: User, homeworkId: string) {
    const homework = db.homeworks.find((item) => item.id === homeworkId);
    if (!homework || !canManageHomework(user, homework, db.courses)) throw forbidden();
    log(user, 'plagiarism.run.own', 'homework', homeworkId, '重新查重', homework.title);
    return [
      { id: 'plg-1', a: '陈思远', b: '周启航', similarity: 92, status: '待处理' },
      { id: 'plg-2', a: '林可欣', b: '吴雨桐', similarity: 78, status: '观察' },
      { id: 'plg-3', a: '赵一鸣', b: '孙小萌', similarity: 66, status: '低风险' },
    ];
  },

  resolvePlagiarism(user: User, homeworkId: string, pairId: string, action: 'false_positive' | 'violation') {
    const homework = db.homeworks.find((item) => item.id === homeworkId);
    if (!homework || !canManageHomework(user, homework, db.courses)) throw forbidden();
    log(user, 'plagiarism.resolve.own', 'homework', homeworkId, action === 'false_positive' ? '标记查重误报' : '记录查重违规', pairId);
    return true;
  },

  listUsers(user: User, scope: 'all' | 'course' = 'all', courseId?: string) {
    if (scope === 'all') {
      if (!user.roles.includes('super')) throw forbidden();
      return db.users.slice();
    }
    const course = db.courses.find((item) => item.id === courseId);
    if (!course || !canManageCourse(user, course)) throw forbidden();
    return db.users.filter((item) => course.studentIds.includes(item.id));
  },

  createUser(user: User, payload: Partial<User>) {
    if (!user.roles.includes('super')) throw forbidden();
    const roles = payload.roles?.length ? [...payload.roles] : [payload.role || 'user'];
    const newUser: User = {
      id: `u-${Date.now()}`,
      username: payload.username || `user${Date.now()}`,
      realName: payload.realName || '新用户',
      avatarText: (payload.realName || '新').slice(0, 1),
      email: payload.email || '',
      studentNo: payload.studentNo || undefined,
      className: payload.className || undefined,
      department: payload.department || undefined,
      role: roles[0],
      roles,
      status: 'pending',
      rating: 1500,
      solved: 0,
      submissions: 0,
    };
    db.users.push(newUser);
    log(user, 'user.create.all', 'user', newUser.id, '创建用户', newUser.realName);
    return newUser;
  },

  updateUser(user: User, targetId: string, patch: Partial<User>) {
    if (!user.roles.includes('super')) throw forbidden();
    const target = db.users.find((item) => item.id === targetId);
    if (!target) throw notFound('用户不存在');
    Object.assign(target, patch);
    log(user, 'user.update.all', 'user', targetId, '编辑用户', target.realName);
    return target;
  },

  disableUser(user: User, targetId: string, disabled: boolean) {
    if (!user.roles.includes('super')) throw forbidden();
    const target = db.users.find((item) => item.id === targetId);
    if (!target) throw notFound('用户不存在');
    target.status = disabled ? 'disabled' : 'active';
    log(user, 'user.disable.all', 'user', targetId, disabled ? '禁用用户' : '启用用户', target.realName);
    return target;
  },

  resetPassword(user: User, targetId: string) {
    if (!user.roles.includes('super')) throw forbidden();
    const target = db.users.find((item) => item.id === targetId);
    if (!target) throw notFound('用户不存在');
    log(user, 'user.update.all', 'user', targetId, '重置密码', target.realName);
    return { tempPassword: 'EduOJ@2026' };
  },

  assignRole(user: User, targetId: string, role: User['role']) {
    if (!user.roles.includes('super')) throw forbidden();
    const target = db.users.find((item) => item.id === targetId);
    if (!target) throw notFound('用户不存在');
    target.role = role;
    target.roles = [role];
    log(user, 'role.assign', 'user', targetId, '修改角色', `${target.realName} -> ${role}`);
    return target;
  },

  systemData(user: User) {
    if (!user.roles.includes('super')) throw forbidden();
    return {
      config: structuredClone(systemConfig),
      auditLogs: db.auditLogs,
    };
  },

  saveSystemConfig(user: User, patch: Record<string, Record<string, unknown>> = {}) {
    if (!user.roles.includes('super')) throw forbidden();
    // 分组浅合并（与后端白名单语义一致，mock 简化）
    const next = structuredClone(systemConfig) as Record<string, Record<string, unknown>>;
    for (const [group, fields] of Object.entries(patch)) {
      if (next[group] && fields) next[group] = { ...next[group], ...fields };
    }
    systemConfig = next as typeof systemConfig;
    log(user, 'system.config.manage', 'system_config', 'site', '保存系统配置', '站点、安全和注册策略');
    return structuredClone(systemConfig);
  },

  judgeNodesData() {
    return {
      judgeNodes: [
        { id: 'judger', name: 'oj-judger', type: 'judger', endpoint: 'http://1.14.201.9:5090', healthy: true, checkedAt: Date.now(), lastHealthyAt: Date.now(), status: 'ok', version: '1.0.0', uptime: 86400 * 5, concurrency: 4, running: 2, queued: 1 },
      ],
      queueStats: { submitDepth: 3, runDepth: 0, dlqDepth: 0 },
      pendingSubmissions: 3,
    };
  },

  createBackup(user: User) {
    if (!user.roles.includes('super')) throw forbidden();
    const backup = { id: `bk-${Date.now()}`, name: `手动备份 #${backups.length + 128}`, createdAt: new Date().toISOString(), mode: '手动', size: '2.41 GB', status: '可恢复' };
    backups.unshift(backup);
    log(user, 'backup.manage', 'backup', backup.id, '创建备份', backup.name);
    return backup;
  },

  restoreBackup(user: User, backupId: string) {
    if (!user.roles.includes('super')) throw forbidden();
    const backup = backups.find((item) => item.id === backupId);
    if (!backup) throw notFound('备份不存在');
    log(user, 'backup.manage', 'backup', backupId, '恢复备份', backup.name);
    return true;
  },

  clearJudgeQueue(user: User) {
    if (!user.roles.includes('super')) throw forbidden();
    log(user, 'judge.node.manage', 'judge_queue', 'all', '清空评测队列', 'mock 环境仅记录操作');
    return true;
  },

  resetRatings(user: User) {
    if (!user.roles.includes('super')) throw forbidden();
    db.users = db.users.map((item) => item.role === 'user' ? { ...item, rating: 1500 } : item);
    log(user, 'system.config.manage', 'rating', 'all', '重置 Rating', '学生 Rating 已恢复为 1500');
    return true;
  },
};

// ── 预填充提交数据（resetDb 时调用） ──

const nowMs = Date.now();
const ago = (min: number) => new Date(nowMs - min * 60000).toISOString();

function seedSubmissions() {
  const contestId = 'ct-week7';
  const contestProblems = ['P1001', 'P1208', 'P1427', 'P1502', 'P1601', 'P1703'];
  const contestUsers = [
    { id: 'u-stu', name: '陈思远' },
    { id: 'u-stu2', name: '林可欣' },
    { id: 'u-stu3', name: '周启航' },
  ];
  const verdictSet: Array<{ v: Submission['verdict']; score: number; time: number; mem: number }> = [
    { v: 'AC', score: 100, time: 42, mem: 6200 },
    { v: 'AC', score: 100, time: 88, mem: 9120 },
    { v: 'WA', score: 0, time: 120, mem: 8000 },
    { v: 'TLE', score: 0, time: 1000, mem: 7800 },
    { v: 'CE', score: 0, time: 0, mem: 0 },
    { v: 'AC', score: 100, time: 15, mem: 4200 },
    { v: 'RE', score: 0, time: 5, mem: 3100 },
    { v: 'PA', score: 60, time: 65, mem: 7200 },
  ];
  const languages = ['cpp17', 'python3', 'java21'];
  let seq = 0;
  const codeSnippets: Record<string, string> = {
    'cpp17': '#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    // solution\n    return 0;\n}',
    'python3': 'import sys\ninput = sys.stdin.readline\n\n# solution\n',
    'java21': 'import java.util.*;\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n    }\n}',
  };

  // 比赛提交：每个用户每题 1-3 条
  contestUsers.forEach((u, uIdx) => {
    contestProblems.forEach((pId, pIdx) => {
      const submitCount = 1 + ((uIdx + pIdx) % 3);
      for (let i = 0; i < submitCount; i++) {
        seq++;
        const { v, score, time, mem } = verdictSet[(uIdx * 7 + pIdx * 3 + i) % verdictSet.length];
        const lang = languages[(uIdx + i) % languages.length];
        const sub: Submission = {
          id: `sc-${seq}`, userId: u.id, problemId: pId,
          contextType: 'contest', contextId: contestId,
          language: lang, codeLength: codeSnippets[lang].length,
          verdict: v, score,
          timeMs: time || undefined, memoryKb: mem || undefined,
          judgeStatus: 'finished', problemVersionNo: 1, testdataVersion: 1,
          ip: '127.0.0.1', submittedAt: ago(120 - uIdx * 30 - pIdx * 10 - i * 5),
        };
        if (v === 'CE') {
          sub.compileOutput = 'main.cpp:5:1: error: expected \';\' before \'}\' token\ncompilation terminated.';
          sub.compileError = 'compile error'; // docs/19: compileError 类型为 string（错误信息），原布尔赋值编译失败
        }
        db.submissions.push(sub);
        db.submissionCodes[sub.id] = codeSnippets[lang];
      }
    });
  });

  // 作业提交
  const hwId = 'hw-tree';
  ['P1208', 'P1001', 'P1427'].forEach((pId, pIdx) => {
    contestUsers.forEach((u, uIdx) => {
      seq++;
      const v = pIdx === 0 || (pIdx === 1 && uIdx < 2) ? 'AC' : (uIdx === 2 ? 'WA' : 'TLE');
      const lang = languages[uIdx % languages.length];
      const sub: Submission = {
        id: `sh-${seq}`, userId: u.id, problemId: pId,
        contextType: 'homework', contextId: hwId,
        language: lang, codeLength: codeSnippets[lang].length,
        verdict: v, score: v === 'AC' ? 100 : (v === 'TLE' ? 30 : 0),
        timeMs: v === 'AC' ? 30 + uIdx * 10 : (v === 'TLE' ? 1000 : 80),
        memoryKb: 6000 + uIdx * 500,
        judgeStatus: 'finished', problemVersionNo: 1, testdataVersion: 1,
        ip: '127.0.0.1', submittedAt: ago(200 - uIdx * 40 - pIdx * 20),
      };
      db.submissions.push(sub);
      db.submissionCodes[sub.id] = codeSnippets[lang];
    });
  });

  // 公共题库提交
  ['P1001', 'P0002', 'P0003'].forEach((pId) => {
    seq++;
    const lang = 'cpp17';
    db.submissions.push({
      id: `sp-${seq}`, userId: 'u-stu', problemId: pId,
      contextType: 'public', language: lang,
      codeLength: codeSnippets[lang].length,
      verdict: 'AC', score: 100, timeMs: 42, memoryKb: 6200,
      judgeStatus: 'finished', problemVersionNo: 1, testdataVersion: 1,
      ip: '127.0.0.1', submittedAt: ago(60),
    });
    db.submissionCodes[`sp-${seq}`] = codeSnippets[lang];
  });
}

// 模块加载时立即填充初始数据
seedSubmissions();
