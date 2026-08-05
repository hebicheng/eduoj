import type { LucideIcon } from 'lucide-react';

export type Role = 'user' | 'teacher' | 'admin' | 'super';
export type Verdict = 'AC' | 'WA' | 'TLE' | 'MLE' | 'RE' | 'CE' | 'PE' | 'PA' | 'OLE' | 'SE' | 'PENDING' | 'SUBMITTED' | 'SKIPPED';
export type Difficulty = 'easy' | 'mid' | 'hard';
export type ProblemType = 'program' | 'function' | 'blank';
export type ProblemStatus = 'draft' | 'published' | 'retired' | 'archived' | 'pending_review' | 'rejected';
export type ProblemKind = 'asset' | 'context';
export type ProblemAssetScope = 'personal' | 'public';
export type ProblemReviewStatus = 'none' | 'pending' | 'approved' | 'rejected';
// v2: 移除 draft/upcoming,新增 waiting(未开始);4 态: waiting → running → ended → archived
export type ContestStatus = 'waiting' | 'running' | 'ended' | 'archived';
export type HomeworkStatus = 'draft' | 'published' | 'submitting' | 'closed' | 'graded' | 'archived';

export type Capability =
  | 'auth.login'
  | 'auth.logout'
  | 'profile.read.own'
  | 'profile.update.own'
  | 'notification.read'
  | 'search.global'
  | 'problem.list.public'
  | 'problem.read.public'
  | 'problem.submit'
  | 'problem.run'
  | 'problem.create.own'
  | 'problem.update.own'
  | 'problem.delete.own'
  | 'problem.publish.own'
  | 'problem.testcase.manage.own'
  | 'problem.course.create'
  | 'problem.course.update'
  | 'problem.review.public'
  | 'problem.manage.all'
  | 'contest.list.public'
  | 'contest.register'
  | 'contest.enter'
  | 'contest.submit'
  | 'contest.standing.read'
  | 'contest.virtual.join'
  | 'contest.create.own'
  | 'contest.update.own'
  | 'contest.delete.own'
  | 'contest.freeze.own'
  | 'contest.export.own'
  | 'contest.manage.all'
  | 'course.read.joined'
  | 'course.create.own'
  | 'course.update.own'
  | 'course.student.list.own'
  | 'course.student.import.own'
  | 'course.student.remove.own'
  | 'course.analytics.read.own'
  | 'homework.read.joined'
  | 'homework.submit'
  | 'homework.create.own'
  | 'homework.update.own'
  | 'homework.publish.own'
  | 'homework.grade.own'
  | 'homework.export.own'
  | 'exam.manage.own'
  | 'exam.take.joined'
  | 'exam.manage.all'
  | 'plagiarism.run.own'
  | 'plagiarism.resolve.own'
  | 'course.manage.all'
  | 'user.list.course'
  | 'user.create.course'
  | 'user.reset.course'
  | 'user.list.all'
  | 'user.create.all'
  | 'user.update.all'
  | 'user.disable.all'
  | 'role.assign'
  | 'system.config.manage'
  | 'judge.node.manage'
  | 'audit.read.all'
  | 'backup.manage';

export interface User {
  id: string;
  username: string;
  realName: string;
  avatarText: string;
  email: string;
  studentNo?: string;
  className?: string;
  department?: string;
  role: Role;
  roles: Role[];
  status: 'pending' | 'active' | 'locked' | 'disabled' | string;
  rating: number;
  solved: number;
  submissions: number;
  handle?: string;
  registeredAt?: string;
  lastLoginAt?: string;
  capabilities?: Capability[] | string[];
}

/** 用户管理列表响应（分页 + 角色计数 + 页头统计） */
export interface UserListResult {
  items: User[];
  pageNo: number;
  pageSize: number;
  total: number;
  roleCounts: Record<string, number>;
  stats: { todayNew: number; pending: number };
}

/** 批量导入失败项 */
export interface ImportFailure {
  line: number;
  name: string;
  reason: string;
}

/** 批量导入结果：逐行独立执行，成功与失败分别返回 */
export interface ImportResult {
  success: User[];
  failures: ImportFailure[];
}

/** 批量导入条目（对齐后端 /api/users/import 的 users 数组） */
export interface UserImportItem {
  realName: string;
  studentNo?: string;
  role?: Role;
  email?: string;
  className?: string;
  department?: string;
  /** 初始密码；留空则后端随机生成 */
  password?: string;
}

export interface Problem {
  /** 题目业务 ID 字符串(带 "P" 前缀,用于展示). */
  id: string;
  /** 原始整数 ID(用于 URL 路径/请求参数,后端 Integer 类型). 过渡期 mock 数据可缺省。 */
  idInt?: number;
  displayIndex?: string;
  title: string;
  type: ProblemType;
  difficulty: Difficulty;
  kind?: ProblemKind;
  assetScope?: ProblemAssetScope | null;
  status: ProblemStatus;
  reviewStatus?: ProblemReviewStatus;
  visibility: 'public' | 'course' | 'contest' | 'private';
  ownerType?: 'admin' | 'teacher' | 'platform';
  ownerId?: string;
  ownerUsername?: string;
  ownerRealName?: string;
  creatorId?: string;
  courseId?: string;
  originProblemId?: number;
  sourceContextType?: 'contest' | 'homework' | 'exam' | 'course';
  sourceContextId?: string;
  referenceCount?: number;
  tags: string[];
  blankScore?: number;                          // 填空题满分（仅 type='blank' 使用，默认 100）
  source: string;
  acceptance: number;
  submissions: number;
  solved?: boolean;
  tried?: boolean;
  statement: string;
  inputDescription: string;
  outputDescription: string;
  sampleInput: string;
  sampleOutput: string;
  /** 多组样例 [{input, output, explanation?}]，优先于旧单字段 */
  samples?: { input: string; output: string; explanation?: string }[];
  timeLimitMs: number;
  memoryLimitMb: number;
  versionNo: number;
  testcaseVersion?: number;
  practiceMode?: 'acm' | 'oi';
  /** 数据范围 / 约束提示，如 "2 ≤ n ≤ 10⁴" */
  constraints?: string;
  /** 允许的编程语言列表（judgeConfig）；缺省全部 */
  allowedLanguages?: string[];
  /** 分级提示 [{title?, body}] — title 已废弃，仅用于兼容存量数据；新建时只填 body */
  hints?: { title?: string; body: string }[];
  /** judgeConfig 判题策略 */
  checkerType?: 'standard' | 'strict' | 'spj' | string;
  stopOnFirstFailure?: 'inherit' | 'always' | 'never';
  reportMode?: 'inherit' | 'realtime' | 'batch';
  spjCode?: string;
  /** SPJ 源码语言（如 "cpp17"），默认 cpp17 */
  spjLanguage?: string;
  /**
   * judgeConfig 函数题模板（三段式拼接）。
   * 评测时拼接顺序：wrapperPre + 用户代码 + wrapperPost。
   * wrapper 为旧字段（deprecated），有值时等价于 wrapperPost。
   */
  functionTemplates?: Record<string, {
    skeleton: string;
    wrapperPre: string;
    wrapperPost: string;
    wrapper?: string;
  }>;
  /** judgeConfig 填空题配置 */
  blankConfig?: { answer: string; caseSensitive: boolean; trimWhitespace: boolean };
  /** 绑定的 testcase 包 ID（管理端上传 ZIP 后由后端返回，编辑时回填）；null=未绑定 */
  testcaseId?: string;
  /** 填空题参考答案；仅 type='blank' 时使用，提交时后端字符串比对 */
  answer?: string;
}

export interface ProblemListSummary {
  total: number;
  solvedByMe: number;
  knowledgePointCount: number;
}

export interface ProblemTopicTagStat {
  key: string;
  label: string;
  count: number;
}

export interface ProblemListMeta {
  summary: ProblemListSummary;
  topicTags: ProblemTopicTagStat[];
  topicTagMoreCount: number;
  /** 管理端 KPI/tab 计数（docs/19 服务端分页：ownerType/assetScope/reviewStatus/status 分组） */
  counts?: Record<string, number>;
}

export interface ProblemBankProgress {
  percent: number;
  solved: number;
  total: number;
  byDifficulty: {
    easy: { solved: number; total: number };
    mid: { solved: number; total: number };
    hard: { solved: number; total: number };
  };
  streak: {
    days: number;
    cells: number[];
  };
  byKnowledge: Array<{
    tag: string;
    solved: number;
    total: number;
  }>;
}

// ── 做题页统一响应 (ProblemSolveEnvelope) ──

/** 做题页统一响应：GET /api/problems/{id}/solve?contextType=&contextId= */
export interface ProblemSolveEnvelope {
  problem: Problem;
  context: ProblemSolveContext | null;
  policy: SolvePolicy;
  myState: UserProblemState;
  myDraft: CodeDraft | null;
  navigation: ProblemNavigation;
  discussionPolicy: DiscussionPolicy;
  solutionPolicy: SolutionPolicy;
}

export interface ProblemSolveContext {
  contextType: 'public' | 'course' | 'homework' | 'contest' | 'exam';
  contextId: string;
  /** 活动 id（作业/考试 = 比赛引擎活动 id，题目列表/统计按活动查询用） */
  activityId?: string;
  contextTitle?: string;  // 比赛/作业标题
  examMode?: boolean;
  virtual?: boolean;      // 虚拟参赛上下文
  label: string;          // A/B/C 编号
  aliasTitle?: string;    // 上下文内别名
  score?: number;         // 该上下文下的分值
  timeWindowStart?: string;
  timeWindowEnd?: string;
}

export interface SolvePolicy {
  canSubmit: boolean;
  rejectReason?: string;
  resultVisibility: 'full' | 'cases' | 'summary' | 'submitted';
  maxSubmissions?: number | null;
  usedSubmissions: number;
  contestRunKind?: 'official' | 'virtual' | 'admin_test';
  contestScoreEligible?: boolean;
}

export interface UserProblemState {
  practiceStatus: 'none' | 'tried' | 'ac' | 'partial';
  contextStatus: 'none' | 'tried' | 'ac' | 'partial' | 'submitted' | 'locked' | 'expired' | 'not_started' | 'hidden';
  hasHiddenContextSubmission?: boolean;
  bestScore?: number;
  latestSubmissionId?: string;
}

export interface CodeDraft {
  language: string;
  code: string;
  savedAt: string;
}

export interface ProblemNavigation {
  prevProblemId?: string;
  nextProblemId?: string;
  listHref: string;
  total: number;
  currentIndex: number;
}

/** 唯一官方题解(每题 1 条),FR-P0221 方案调整后 */
export interface Solution {
  id: string;
  problemId: number;
  authorId: string;
  authorName: string;
  authorAvatarText: string;
  contentMarkdown: string;
  language?: string;
  createdAt: string;
  updatedAt: string;
}

/** 社区讨论,FR-P0222 */
export interface Discussion {
  id: string;
  problemId: number;
  authorId: string;
  authorName: string;
  authorAvatarText: string;
  title: string;
  contentMarkdown: string;
  upvoteCount: number;
  myUpvoted: boolean;
  replyCount: number;
  /** 'active' | 'adopted' */
  status: 'active' | 'adopted';
  createdAt: string;
}

/** 题解/讨论共用评论 */
export interface Comment {
  id: string;
  parentId: string;
  authorId: string;
  authorName: string;
  authorAvatarText: string;
  contentMarkdown: string;
  createdAt: string;
}

export interface DiscussionPolicy {
  canDiscuss: boolean;
  canCreate: boolean;
}

export interface SolutionPolicy {
  canView: boolean;
  officialOnly: boolean;
}

// ── 重判预览 ──

export interface RejudgePreview {
  totalSubmissions: number;
  affectedContexts: number;
  groups: RejudgeGroup[];
  verdictDistribution: RejudgeVerdictDist;
}

export interface RejudgeGroup {
  contextType?: string;
  contextId?: string;
  contextName?: string;
  submissionCount: number;
}

export interface RejudgeVerdictDist {
  ac: number;
  wa: number;
  tle: number;
  mle: number;
  re: number;
  ce: number;
  pa: number;
  pending: number;
  other: number;
}

/** 测试数据包元数据（管理端编辑页显示"当前已上传/几个测试点"用） */
export interface Testcase {
  id: string;
  uploadedBy: string | null;
  caseCount: number;
  totalBytes: number;
  boundProblemId: number | null;
  uploadedAt: string;
  /** mate.json → testcases[] 解析后的条目列表 */
  entries: TestcaseEntry[];
  /** mate.json → checker 配置 */
  checker?: { type: 'standard' | 'strict' | 'spj' };
}

export interface TestcaseEntry {
  index: number;
  inputFile: string;
  outputFile: string;
  /** 是否公开样例（!hidden） */
  isSample: boolean;
  score?: number;
  subtaskIndex?: number;
}

export interface ContextProblemRef {
  label: string;
  problemId: string;
  released?: boolean;
  score?: number;
  aliasTitle?: string;
  weight?: number;
  problemTitle?: string;
  problemDifficulty?: Difficulty;
  problemKind?: ProblemKind;
  problemAssetScope?: ProblemAssetScope | null;
  problemOwnerType?: 'admin' | 'teacher';
  originProblemId?: number;
  testcaseId?: string;
}

export interface ContestProblemListItem {
  label: string; problemId: string; title?: string | null; aliasTitle?: string | null; difficulty?: Difficulty | string | null;
  released: boolean; score?: number | null; weight?: number | null;
  submissionCount: number; attemptedUserCount: number; acceptedUserCount: number; acceptedRate: number;
  firstAcceptedAt?: string | null; firstAcceptedUserId?: string | null;
  myStatus: 'not_started' | 'submitted' | 'tried' | 'partial' | 'accepted'; mySubmissionCount: number; myBestScore?: number | null; myLastVerdict?: Verdict | string | null; mySolvedAt?: string | null; myHasHiddenSubmission?: boolean;
}

export interface CompetitiveConfig {
  penaltyMinutes: number;
  ceCountsPenalty: boolean;
  oiScoring: 'best_total' | 'last_submission';
  judgeReportMode?: 'realtime' | 'batch';
  resultVisibility: 'full' | 'cases' | 'summary' | 'submitted';
  freeze: {
    /** 是否启用赛末自动封榜策略 */
    enabled: boolean;
    freezeMinutes: number;
    hideOwnResult: boolean;
    /** 当前是否已封榜（手动/自动统一写这里；contest.frozen 为其镜像） */
    active?: boolean;
    /** 自动封榜实际触发时间；存在时表示本次自动策略已执行 */
    autoTriggeredAt?: string | null;
  };
  interaction: {
    /** 比赛详情页的答疑区 */
    clarificationEnabled: boolean;
    /** 比赛做题页的题解和讨论 tab */
    problemDiscussionEnabled: boolean;
    /** 比赛结束后是否可互看代码 */
    showOthersCodeAfterEnd: boolean;
  };
}

// v2: 无报名机制,myRegistration 移除;虚拟参赛状态由后端单独接口返回
export interface ContestMyParticipation {
  participated: boolean;       // 是否提交过(进入即参赛,提交后计入)
  virtual: boolean;            // 是否当前处于虚拟场
  virtualStartAt?: string | null;
  virtualEndAt?: string | null;
}

export interface ContestAccessFlags {
  /** 由服务端裁决的比赛内部资源访问权；前端仅用于展示。 */
  canViewContent: boolean;
  canViewProblems: boolean;
  canSubmit: boolean;
  // v2 移除 canRegister(无报名)
  canEnter: boolean;
  canJoinVirtual: boolean;
  canManage?: boolean;
  hasEntered?: boolean;
  reason?: string | null;
}

export interface Contest {
  id: string;
  slug?: string;
  title: string;
  description: string;
  tagline?: string;
  difficultyHint?: { level: 1 | 2 | 3; text: string };
  creatorId: string;
  format: 'ACM' | 'OI';
  visibility: 'public' | 'password' | 'private';
  /** 管理端：是否已设置口令；学生端不返回明文 */
  hasPassword?: boolean;
  password?: string;
  status: ContestStatus;                 // v2: 'waiting' | 'running' | 'ended' | 'archived'
  startAt: string;
  endAt: string;
  // v2 移除: requireRegistration / registrationOpenAt / allowLateJoin / registeredUserIds
  participants: number;                  // 派生:有提交的独立用户数
  /** 题目总数（题单引用数；未开始/无查看权限时也返回，仅数量不泄露内容） */
  problemCount?: number;
  problems: ContextProblemRef[];
  allowVirtual: boolean;
  rated?: boolean;                       // 是否计入 Rating 结算,默认 false
  examMode?: boolean;
  frozen: boolean;                       // 封榜状态(功能开关,非生命周期)
  competitive?: CompetitiveConfig;
  access?: ContestAccessFlags;           // v2 移除 myRegistration(无报名)
  createdAt?: string;
  updatedAt?: string;
}

export interface ContestPersistPayload {
  title: string;
  description: string;
  format: 'ACM' | 'OI';
  visibility: 'public' | 'password' | 'private';
  password?: string;
  startAt: string;
  endAt: string;
  // v2 移除: requireRegistration / registrationOpenAt / allowLateJoin
  allowVirtual?: boolean;
  rated?: boolean;
  examMode?: boolean;
  competitive?: CompetitiveConfig;
}

export interface ContestAnnouncement {
  id: string;
  contestId: string;
  authorId?: string;
  authorName?: string;
  authorAvatar?: string;
  title: string;
  contentMd: string;
  pinned?: boolean;
  hidden?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ContestClarification {
  id: string;
  contestId: string;
  authorId?: string;
  authorName?: string;
  authorAvatar?: string;
  problemLabel?: string | null;
  title: string;
  contentMd: string;
  replyMd?: string | null;
  replyAuthorId?: string | null;
  replyAuthorName?: string | null;
  repliedAt?: string | null;
  status: 'open' | 'answered' | 'closed' | string;
  hidden?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ContestStandingCell {
  state?: string;
  time?: number;
  wrong?: number;
  tries?: number;
  score?: number;
  fullScore?: number;
  pendingCount?: number;
  hiddenCount?: number;
  [key: string]: unknown;
}

export interface ContestStandingRow {
  userId: string;
  username?: string;
  realName?: string;
  handle?: string;
  avatarText?: string;
  className?: string;
  virtual?: boolean;
  rank?: number;
  solved?: number;
  penalty?: number;
  totalScore?: number;
  scoreTimeMs?: number;
  cells?: Record<string, ContestStandingCell | Record<string, unknown>>;
  me?: boolean;
}

export interface ContestStandingBoard {
  frozen: boolean;
  freezeAt?: string | null;
  updatedAt?: string;
  format?: 'ACM' | 'OI' | string;
  rows: ContestStandingRow[];
  problemStats?: Array<{
    label: string;
    problemId?: string;
    solvedCount?: number;
    attemptCount?: number;
    firstBlood?: { userId?: string; userName?: string; timeMinutes?: number } | null;
  }>;
  me?: ContestStandingRow | null;
}

export interface ContestAuditLog {
  id: string;
  contestId: string;
  action: string;
  detail?: Record<string, unknown>;
  createdAt?: string | null;
  actorId?: string | null;
  actorUsername?: string | null;
  actorRealName?: string | null;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiEnvelope<T = unknown, M = Record<string, unknown>> {
  data: T;
  meta?: M;
  page?: { pageNo: number; pageSize: number; total: number };
  error?: ApiErrorBody;
}

export interface Toast {
  id: string | number;
  type: 'success' | 'error' | 'info';
  message: string;
}

export interface NavItem {
  label: string;
  path: string;
  icon: import('lucide-react').LucideIcon;
  capability?: Capability;
  roles?: Role[];
  badge?: string | number;
}

export interface AckView {
  submissionId?: string;
  streamToken?: string;
  accepted?: boolean;
  message?: string;
  [key: string]: unknown;
}

export interface TestcaseResult {
  tcIndex: number;
  index?: number;
  verdict: Verdict | string;
  timeMs?: number;
  memoryKb?: number;
  score?: number;
  isSample?: boolean;
  input?: string;
  expected?: string;
  output?: string;
  error?: string;
  inputPreview?: string;
  outputPreview?: string;
  expectedPreview?: string;
  message?: string;
  /** 兼容旧字段（控制台按实际/期望/错误输出消费） */
  actualOutput?: string;
  expectedOutput?: string;
  stderr?: string;
}

export interface Submission {
  id: string;
  userId: string;
  userName?: string;
  userAvatar?: string;
  problemId: string;
  problemLabel?: string;
  problemTitle?: string;
  problemDifficulty?: Difficulty | string;
  contextType: 'public' | 'contest' | 'homework' | 'exam' | string;
  contextId?: string;
  language: string;
  code?: string;
  codeLength?: number;
  answer?: string;
  verdict: Verdict | string;
  score?: number;
  timeMs?: number;
  memoryKb?: number;
  judgeStatus?: string;
  problemVersionNo?: number;
  testdataVersion?: number;
  ip?: string;
  submittedAt: string;
  judgedAt?: string;
  compileError?: string;
  compileOutput?: string;
  testcaseResults?: TestcaseResult[];
  shared?: boolean | string;
  /** 作业逾期提交标记（截止后提交=true） */
  late?: boolean;
}

export interface SubmissionSummary {
  total: number;
  accepted: number;
  acceptanceRate: number;
  today: number;
  thisMonth: number;
  pending: number;
}

export interface RunResult {
  verdict?: Verdict | string;
  status?: string | boolean;
  timeMs?: number;
  memoryKb?: number;
  score?: number;
  compileError?: string;
  compileOutput?: string;
  stdout?: string;
  stderr?: string;
  testcaseResults?: TestcaseResult[];
  message?: string;
  shared?: boolean | string;
  /** 兼容旧字段（控制台按 language/error/runId 消费） */
  language?: string;
  error?: string;
  runId?: string;
}

export interface Course {
  id: string;
  name: string;
  /** 课程简介（简短，卡片/侧边信息展示） */
  brief?: string;
  /** 课程详情（完整介绍，详情弹窗查看） */
  description?: string;
  joinCode: string;
  visibility: 'public' | 'private' | string;
  status: 'draft' | 'published' | 'archived' | string;
  ownerId: string;
  ownerName?: string;
  myRole?: 'owner' | 'teacher' | 'student' | null;
  memberCount: number;
  createdAt?: string;
}

/** 课程成员 */
export interface CourseMember {
  userId: string;
  role: 'owner' | 'teacher' | 'student' | string;
  realName?: string;
  joinedAt?: string;
}

/** 课程统计（GET /api/courses/{id}/stats：作业考试计数 + 榜单得分聚合） */
export interface CourseStats {
  homeworkCount: number;
  examCount: number;
  pendingCount: number;
  closedCount: number;
  gradedCount: number;
  problemCount: number;
  myScore: number;
  mySolved: number;
  classAvgScore: number | null;
  memberCount: number;
  /** 逐作业/考试得分明细（学生端列表展示） */
  assignmentScores: Array<{ assignmentId: string; score: number; solved: number }>;
}

/** 课程公告 */
export interface CourseAnnouncement {
  id: string;
  courseId: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  title: string;
  contentMd: string;
  pinned: boolean;
  hidden: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 作业/考试活动 */
export interface Assignment {
  id: string;
  courseId: string;
  type: 'homework' | 'exam';
  title: string;
  description?: string;
  status: 'draft' | 'published' | 'closed' | 'graded' | string;
  startsAt?: string;
  endsAt?: string;
  activityId: string;
  problemCount: number;
  /** 截止后允许提交（逾期标记） */
  allowLate?: boolean;
  /** 提交次数上限（空 = 不限） */
  maxSubmissions?: number;
  /** 考试模式：固定时间窗 + 入场计时 */
  examMode?: boolean;
}

/** 作业/考试题单条目 */
export interface AssignmentProblem {
  label: string;
  problemId: string;
  title?: string;
  score?: number | null;
  /** 计分模式：acm（全对满分/否则0）| oi（按测试点部分分） */
  practiceMode?: 'acm' | 'oi';
}

export interface Homework {
  id: string;
  courseId: string;
  title: string;
  status: HomeworkStatus | string;
  startAt?: string;
  deadlineAt?: string;
  allowLate?: boolean;
  latePenaltyPercent?: number;
  maxSubmissions?: number;
  creatorId?: string;
  problems: Array<{ label: string; problemId: string; score?: number }>;
  submittedCount?: number;
  totalStudents?: number;
  description?: string;
}

export interface AuditLog {
  id: string;
  operatorId: string;
  operatorRole?: Role | string;
  action: string;
  capability?: string;
  targetType?: string;
  targetId?: string;
  result?: string;
  detail?: string;
  createdAt: string;
}

export interface UserStats {
  solvedCount: number;
  triedCount: number;
  totalSubmissions: number;
  acceptanceRate: number;
  currentStreak: number;
  longestStreak: number;
  contestCount: number;
  rating: number;
  rank: number;
  solvedByDiff: { easy: number; mid: number; hard: number };
  monthlySubmissions: number;
  yearlySubmissions: number;
  activeDaysPastYear: number;
  peakDailySubmissionsPastYear: number;
  accepted?: number;
  avgProgress?: number;
  avgScore?: number;
  count?: number;
  pendingHomeworks?: number;
  today?: number;
  total?: number;
}

export interface UserActivityPoint {
  date: string;
  count: number;
}

export interface UserTopicMastery {
  tag: string;
  mastery: number;
  solved?: number;
  total?: number;
}

export interface UserRecentProblem {
  problemId: string;
  title?: string;
  difficulty?: Difficulty;
  verdict?: Verdict | string;
  submittedAt?: string;
}

export interface UserRecommendedProblem {
  problemId: string;
  title?: string;
  difficulty?: Difficulty;
  tags?: string[];
  reason?: string;
  acceptance?: number;
  /** 兼容旧字段（部分页面按 id/tag 消费） */
  id?: string;
  tag?: string;
}

export interface UserSubmissionActivity {
  date?: string;
  day?: string;
  /** 兼容旧字段（部分页面按 dayLabel 消费） */
  dayLabel?: string;
  count: number;
  accepted?: number;
  /** 兼容旧字段（柱状图高度占比） */
  percent?: number;
}


export interface StatusEvent {
  type?: string;
  status?: string;
  message?: string;
  [key: string]: unknown;
}

export interface TestcaseEvent {
  type?: string;
  tcIndex?: number;
  index?: number;
  verdict?: Verdict | string;
  timeMs?: number;
  memoryKb?: number;
  score?: number;
  [key: string]: unknown;
}

export interface FinalEvent {
  type?: string;
  verdict?: Verdict | string;
  score?: number;
  timeMs?: number;
  memoryKb?: number;
  message?: string;
  /** 判题终态扩展字段（SSE final 事件，docs/19 类型补齐） */
  totalTimeMs?: number;
  maxMemoryKb?: number;
  compileOutput?: string;
  judgeNodeId?: string;
  finishedAt?: string;
  judgeStatus?: string;
  testcases?: TestcaseResult[];
  [key: string]: unknown;
}

export interface SummaryLike {
  total?: number;
  accepted?: number;
  score?: number;
  [key: string]: unknown;
}


export interface RatingRecord {
  id: string;
  userId: string;
  contestId: string;
  before: number;
  after: number;
  delta: number;
  rankInContest?: number;
  settledAt?: string;
}

export interface RankingRow {
  rank: number;
  userId: string;
  username?: string;
  realName?: string;
  avatarText?: string;
  className?: string;
  department?: string;
  rating: number;
  solved: number;
  delta?: number;
  score?: number;
  tier?: string;
}

export interface RankingBoard {
  meta: {
    scope: string;
    period: string;
    sort: string;
    scopeLabel?: string;
    memberCount?: number;
    updatedAt?: string;
  };
  rows: RankingRow[];
  podium?: RankingRow[];
  myPosition?: RankingRow & { gapToPrev?: number; hint?: string } | null;
  weeklyMovers?: RankingRow[];
}
