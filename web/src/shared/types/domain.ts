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
  | 'backup.manage'
  | 'activity.list.public'
  | 'activity.manage.own'
  | 'activity.manage.all'
  | 'practice.list.public'
  | 'practice.enter'
  | 'practice.submit'
  | 'practice.create.own'
  | 'practice.update.own'
  | 'practice.delete.own'
  | 'practice.manage.all';

export interface User {
  id: string;
  username: string;
  realName: string;
  avatarText: string;
  /** 头像图片 URL（COS avatar 目录；无则回退文字头像 avatarText） */
  avatarUrl?: string | null;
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
  /** 用户名：必填，导入的唯一登录标识 */
  username: string;
  realName: string;
  /** 学号/工号：选填 */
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
  sourceContextType?: 'contest' | 'homework' | 'exam' | 'course' | 'practice';
  sourceContextId?: string;
  /** context 题来源展示：原比赛/课程活动标题；课程题附带跳转所需 courseId/assignmentId */
  sourceTitle?: string;
  sourceCourseId?: string;
  sourceAssignmentId?: string;
  referenceCount?: number;
  tags: string[];
  blankScore?: number;                          // 填空题满分（仅 type='blank' 使用，默认 100）
  source: string;
  acceptance: number;
  submissions: number;
  solved?: boolean;
  tried?: boolean;
  /** 当前用户是否已收藏 */
  favorited?: boolean;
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
  contextType: 'public' | 'course' | 'homework' | 'contest' | 'exam' | 'practice';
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
  /** 作者头像图片 URL（后端联查用户表填充；无则回退文字头像） */
  authorAvatarUrl?: string;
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
  /** 作者头像图片 URL（后端联查用户表填充；无则回退文字头像） */
  authorAvatarUrl?: string;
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
  /** 作者头像图片 URL（后端联查用户表填充；无则回退文字头像） */
  authorAvatarUrl?: string;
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
  label: string; problemId: string; title?: string | null; aliasTitle?: string | null;
  released: boolean; score?: number | null; weight?: number | null;
  submissionCount: number; attemptedUserCount: number; acceptedUserCount: number; acceptedRate: number;
  firstAcceptedAt?: string | null;
  myStatus: 'not_started' | 'submitted' | 'tried' | 'partial' | 'accepted'; mySubmissionCount: number; myBestScore?: number | null; myLastVerdict?: Verdict | string | null; mySolvedAt?: string | null; myHasHiddenSubmission?: boolean;
}

export interface CompetitiveConfig {
  penaltyMinutes: number;
  ceCountsPenalty: boolean;
  oiScoring: 'best_total' | 'last_submission';
  judgeReportMode?: 'realtime' | 'batch';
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
  /** 是否已完成 Rating 终榜结算（结算后不再展示终榜确认入口） */
  ratingSettled?: boolean;
  /** 终榜确认但未结算（如参赛人数不足 2 人），记录原因供管理端提示 */
  ratingSkipped?: boolean;
  ratingSkippedReason?: string;
  /** ACM 发气球配置：题目颜色映射 + 榜单题头是否显示气球 */
  balloon?: {
    colors?: Record<string, string>;
    showOnBoard?: boolean;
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
  /** 当前用户是否已发起虚拟参赛（虚拟会话进行中/已结束均 true） */
  virtualParticipant?: boolean;
  /** 当前虚拟会话窗口起点（ISO；未发起虚拟为 null） */
  virtualStartAt?: string | null;
  /** 当前虚拟会话窗口终点（ISO；未发起虚拟为 null） */
  virtualEndAt?: string | null;
  reason?: string | null;
}

export interface ContestListItem {
  id: string;
  slug?: string;
  title: string;
  /** 完整介绍仅详情接口返回，列表不下发 */
  description?: string;
  tagline?: string;
  difficultyHint?: { level: 1 | 2 | 3; text: string };
  format: 'ACM' | 'OI';
  visibility: 'public' | 'password' | 'private';
  passwordRequired?: boolean;
  status: ContestStatus;
  startAt: string;
  endAt: string;
  participants: number;
  problemCount?: number;
  allowVirtual: boolean;
  rated?: boolean;
  examMode?: boolean;
  frozen: boolean;
  /** 置顶到列表 Hero（管理端手动设置） */
  pinned?: boolean;
  /** 是否已完成 Rating 终榜结算（结算后不展示终榜确认入口） */
  ratingSettled?: boolean;
  /** 当前用户是否已收藏 */
  favorited?: boolean;
  /** 创建者信息（管理端列表展示作者） */
  creatorId?: string;
  creatorName?: string;
  access?: ContestAccessFlags;
  createdAt?: string;
  updatedAt?: string;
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
  passwordRequired?: boolean;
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
  /** 置顶到列表 Hero（管理端手动设置） */
  pinned?: boolean;
  /** 当前用户是否已收藏 */
  favorited?: boolean;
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

// ───────── 活动报名(独立业务,与比赛参赛解耦) ─────────
export type ActivityStatus = 'draft' | 'published' | 'closed';
/** 用户端派生阶段:报名中 | 即将开始 | 已结束 */
export type ActivityPhase = 'open' | 'upcoming' | 'ended';
export type ActivityRegistrationMode = 'individual' | 'team';
export type ActivityVisibility = 'public' | 'password' | 'private';
/** 报名记录状态 */
export type ActivityRegStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

/** 报名表单字段定义(form_schema):兼容性关键,未来加字段零迁移 */
export interface ActivityFormField {
  key: string;
  label: string;
  type: 'text' | 'tel' | 'email' | 'number' | 'select';
  required?: boolean;
  options?: string[];
  placeholder?: string;
}

export interface ActivityListItem {
  id: string;
  slug?: string;
  title: string;
  tagline?: string;
  coverKey?: string | null;
  category?: string;
  visibility: ActivityVisibility;
  registrationMode: ActivityRegistrationMode;
  /** 原始状态(管理端) */
  status: ActivityStatus;
  /** 用户端派生阶段 */
  phase: ActivityPhase;
  startAt: string;
  endAt: string;
  eventStartAt?: string | null;
  eventEndAt?: string | null;
  location?: string;
  capacity?: number | null;
  registrationCount?: number;
  bannerWeight?: number;
  bannerEnabled?: boolean;
  createdAt?: string;
  /** 创建者 id(管理端归属展示) */
  createdBy?: string;
  /** 创建者姓名(管理端归属展示) */
  createdByName?: string;
}

export interface ActivityMember {
  id: string;
  idx: number;
  name: string;
  studentNo?: string | null;
  phone?: string | null;
  school?: string | null;
  email?: string | null;
  extra?: Record<string, unknown>;
}

export interface ActivityRegistration {
  id: string;
  activityId: string;
  userId: number;
  teamName?: string | null;
  status: ActivityRegStatus;
  formData: Record<string, unknown>;
  /** 队伍信息答案(组队模式整队填一次) */
  teamFormData?: Record<string, unknown>;
  memberCount: number;
  members: ActivityMember[];
  createdAt?: string;
}

export interface Activity {
  id: string;
  slug?: string;
  title: string;
  description: string;
  tagline?: string;
  coverKey?: string | null;
  posterKey?: string | null;
  category?: string;
  visibility: ActivityVisibility;
  hasPassword?: boolean;
  passwordRequired?: boolean;
  password?: string;
  registrationMode: ActivityRegistrationMode;
  teamMin?: number;
  teamMax?: number;
  capacity?: number | null;
  requireApproval?: boolean;
  formSchema: ActivityFormField[];
  /** 队伍信息字段定义(组队模式整队填一次) */
  teamFormSchema?: ActivityFormField[];
  bannerEnabled?: boolean;
  bannerWeight?: number;
  status: ActivityStatus;
  phase: ActivityPhase;
  startAt: string;
  endAt: string;
  eventStartAt?: string | null;
  eventEndAt?: string | null;
  location?: string;
  organizer?: string;
  createdBy?: number | null;
  registrationCount?: number;
  /** 当前用户报名状态(未报名为 null) */
  myRegistrationStatus?: ActivityRegStatus | null;
  createdAt?: string;
  updatedAt?: string;
}

export type ActivityListQuery = {
  phase?: ActivityPhase | 'all';
  keyword?: string;
  mine?: boolean;
  pageNo?: number;
  pageSize?: number;
};

export interface ActivityPersistPayload {
  title: string;
  tagline?: string;
  description?: string;
  coverKey?: string | null;
  category?: string;
  visibility?: ActivityVisibility;
  password?: string;
  registrationMode?: ActivityRegistrationMode;
  teamMin?: number;
  teamMax?: number;
  capacity?: number | null;
  requireApproval?: boolean;
  formSchema?: ActivityFormField[];
  /** 队伍信息字段定义(组队模式整队填一次) */
  teamFormSchema?: ActivityFormField[];
  bannerEnabled?: boolean;
  bannerWeight?: number;
  startAt: string;
  endAt: string;
  eventStartAt?: string | null;
  eventEndAt?: string | null;
  location?: string;
  organizer?: string;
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
  /** 提问者头像图片 URL（无则回退文字头像） */
  authorAvatarUrl?: string;
  problemLabel?: string | null;
  title: string;
  contentMd: string;
  replyMd?: string | null;
  replyAuthorId?: string | null;
  replyAuthorName?: string | null;
  /** 官方回复者头像图片 URL（无则回退文字头像） */
  replyAuthorAvatarUrl?: string | null;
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
  /** 头像图片 URL；存在时前端优先显示图片头像 */
  avatarUrl?: string;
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

/** 比赛气球配置（独立接口 GET/PATCH /api/contests/{id}/balloon-config） */
export interface ContestBalloonConfig {
  /** 每题气球颜色（problemId -> hex，稳定标识；未配置的题不包含） */
  colors: Record<string, string>;
  /** 榜单题头是否显示气球 */
  showOnBoard: boolean;
}

/** 发气球列表条目（ACM 赛制管理工具：每用户每题的首次 AC） */
export interface ContestBalloon {
  id?: string | null;            // contest_balloon_deliveries 主键；确认/撤回时定位
  userId: string;
  username?: string | null;
  realName?: string | null;
  /** 头像图片 URL；无头像为 undefined（前端回退文字头像） */
  avatarUrl?: string | null;
  problemId?: string | null;
  problemLabel: string;
  color?: string | null;
  firstBlood: boolean;
  confirmed: boolean;
  confirmedBy?: string | null;
  confirmedAt?: string | null;
  submittedAt: string;
}

/** ACM 赛后滚榜数据：封榜时刻榜单 + 封榜后提交聚合（选手 × 题目，按提交时间升序） */
export interface ContestRollboard {
  freezeAt?: string | null;
  startAt?: string | null;
  format?: 'ACM' | 'OI' | string;
  penaltyMinutes?: number;
  /** CE 是否计入罚时（前端揭示计数需保持一致） */
  ceCountsPenalty?: boolean;
  rows: ContestStandingRow[];
  reveals: Array<{
    userId: string;
    username?: string | null;
    realName?: string | null;
    handle?: string | null;
    problemLabel: string;
    /** 封榜前该题的错误提交次数（该题最终 AC 时计入罚时） */
    frozenWrong?: number;
    /** 该题在封榜前无人 AC 时，本组中最早 AC 的提交即一血（揭示时用于标记 first） */
    firstBlood?: boolean;
    submissions: Array<{
      submissionId: string;
      verdict?: string | null;
      /** 相对比赛开始时间的分钟数 */
      submitMinutes?: number;
      submitTimeMs?: number;
    }>;
  }>;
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

// ───────── 练习（docs/23：无时间约束刷题场地，复用比赛引擎）─────────
export type PracticeStatus = 'open' | 'waiting' | 'ended' | 'archived';

export interface PracticeListItem {
  id: string;
  title: string;
  tagline?: string | null;
  difficultyHint?: { level: 1 | 2 | 3; text?: string | null } | null;
  visibility: 'public' | 'password' | 'private';
  passwordRequired?: boolean;
  status: PracticeStatus;
  startAt?: string | null;
  endAt?: string | null;
  participants: number;
  problemCount?: number;
  favorited?: boolean;
  /** 我的进度：已通过/总数；匿名或未参与为 null */
  solved?: number | null;
  total?: number | null;
  /** 当前登录用户是否已参加（游客为 null） */
  joined?: boolean | null;
  /** 当前登录用户是否该练习管理者（创建者/超管；管理员不加入，走验题） */
  canManage?: boolean | null;
  creatorName?: string | null;
  createdAt?: string;
}

export interface PracticeProblemItem {
  label: string;
  problemId: string;
  title?: string | null;
  aliasTitle?: string | null;
  released: boolean;
  score?: number | null;
  originProblemId?: number | null;
  submissionCount: number;
  attemptedUserCount: number;
  acceptedUserCount: number;
  acceptedRate: number;
  myStatus: 'not_started' | 'tried' | 'partial' | 'accepted';
  mySubmissionCount: number;
  mySolvedAt?: string | null;
}

export interface Practice {
  id: string;
  title: string;
  description?: string | null;
  tagline?: string | null;
  difficultyHint?: { level: 1 | 2 | 3; text?: string | null } | null;
  creatorId?: string;
  visibility: 'public' | 'password' | 'private';
  hasPassword?: boolean;
  passwordRequired?: boolean;
  status: PracticeStatus;
  startAt?: string | null;
  endAt?: string | null;
  participants: number;
  problemCount?: number;
  problems?: PracticeProblemItem[];
  favorited?: boolean;
  joined?: boolean | null;
  showLeaderboard?: boolean;
  showSubmissions?: boolean;
  clarificationEnabled?: boolean;
  problemDiscussionEnabled?: boolean;
  competitive?: Record<string, unknown>;
  access?: {
    canViewContent: boolean;
    canViewProblems: boolean;
    canSubmit: boolean;
    canManage?: boolean;
    reason?: string | null;
  };
  solved?: number | null;
  total?: number | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface PracticeProgress {
  practiceId: string;
  total: number;
  solved: number;
  percent: number;
  problems: Array<{
    label: string;
    problemId: string;
    title?: string | null;
    myStatus: 'not_started' | 'tried' | 'partial' | 'accepted';
    mySubmissionCount: number;
    mySolvedAt?: string | null;
  }>;
}

export interface PracticeStanding {
  practiceId: string;
  /** 题目题号列（与 rows[].cells 对齐） */
  labels?: string[];
  rows: Array<{
    userId: string;
    username?: string | null;
    realName?: string | null;
    avatarText?: string | null;
    avatarUrl?: string | null;
    className?: string | null;
    rank: number;
    solved: number;
    lastAcAt?: string | null;
    /** 每题格（与 labels 对齐）：accepted / tried / not_started */
    cells?: string[];
    me: boolean;
  }>;
  problemStats?: Array<{ label: string; solvedCount: number; attemptCount: number }>;
  me?: PracticeStanding['rows'][number] | null;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

// ───────── 练习合集（docs/24：练习的引用容器"壳"，统计口径复用练习，不新增判题上下文）─────────
export interface PracticeCollectionListItem {
  id: string;
  name: string;
  brief?: string | null;
  coverUrl?: string | null;
  /** 合集壳可见性（只决定合集本身对谁可见，不改变其中练习的可见性） */
  visibility: 'public' | 'private';
  status: 'published' | 'archived';
  /** 合集内当前用户可见的有效练习数（已删除练习不计入） */
  practiceCount: number;
  /** 题目数 = Σ 各练习题目数（只统计当前用户可见练习） */
  problemCount: number;
  /** 参与人次 = Σ 各练习 participants */
  participants: number;
  /** 我的进度：已解/总题 */
  solved?: number | null;
  total?: number | null;
  canManage?: boolean;
  favorited?: boolean;
  ownerName?: string | null;
  createdAt?: string;
}

export interface PracticeCollection extends PracticeCollectionListItem {
  description?: string | null;
  /** 合集内当前用户可见的练习（卡片口径与练习列表一致） */
  practices: PracticeListItem[];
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
  /** 流式提交/运行目标 id（SSE 订阅 targetId） */
  targetId?: string;
  runId?: string;
  judgeStatus?: string;
  streamToken?: string;
  streamEndpoint?: string;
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
  /** 提交者头像图片 URL（后端 JOIN 用户表填充；无则回退文字头像） */
  avatarUrl?: string;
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
  /** 判题节点 id（后端 SubmissionEntity 透传） */
  judgeNodeId?: string;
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
}

export interface RunResult {
  verdict?: Verdict | string;
  status?: string | boolean;
  problemId?: string;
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
  /** 课程封面图 URL（COS course-cover 目录；无封面为 undefined） */
  coverUrl?: string | null;
  /** 对学生隐藏（管理端配置；学生端不返回隐藏课） */
  hidden?: boolean;
  ownerId: string;
  ownerName?: string;
  myRole?: 'owner' | 'teacher' | 'student' | null;
  memberCount: number;
  /** 当前用户是否已收藏 */
  favorited?: boolean;
  createdAt?: string;
}

/** 课程成员 */
export interface CourseMember {
  userId: string;
  role: 'owner' | 'teacher' | 'student' | string;
  realName?: string;
  /** 用户名（realName 空时姓名展示兜底） */
  username?: string;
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
  /** 我的平均得分率×100（graded 考试的得分率均值；无 graded 考试为 null） */
  myScore: number | null;
  mySolved: number;
  classAvgScore: number | null;
  memberCount: number;
  /** 逐作业/考试得分明细（学生端列表展示） */
  assignmentScores: Array<{ assignmentId: string; type?: 'homework' | 'exam'; score: number; solved: number }>;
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
  /** 对学生隐藏（管理端配置；学生端不返回隐藏作业） */
  hidden?: boolean;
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
  /** 当前是否已手动封榜（编辑页"当前封榜"开关回显） */
  frozen?: boolean;
  /** 封榜强度：隐藏选手封榜后的判题结果（提交只见"已提交"） */
  freezeHideOwnResult?: boolean;
}

/** 作业/考试题单条目 */
export interface AssignmentProblem {
  label: string;
  problemId: string;
  title?: string;
  score?: number | null;
  /** 计分模式：acm（全对满分/否则0）| oi（按测试点部分分） */
  practiceMode?: 'acm' | 'oi';
  /** 别名（教师自定义题名，未设置时回退原题标题） */
  aliasTitle?: string | null;
  /** 对学生可见（false = 该题暂不对学生展示） */
  released?: boolean;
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

// ── 系统设置（06 系统管理，/super/system） ──

export interface SiteConfig {
  siteName: string;
  subtitle: string;
  /** 站点访问地址（baseurl）：服务端生成邮件外链（重置密码/激活/分享）必需 */
  siteUrl: string;
  logoUrl: string;
  faviconUrl: string;
  maintenance: boolean;
  maintenanceNotice: string;
  icp: string;
  copyright: string;
}

/** 站点公开信息（匿名 GET /api/system/public）：登录页/菜单栏品牌、备案版权、维护模式、开放注册开关 */
export interface PublicSiteInfo {
  siteName: string;
  subtitle: string;
  logoUrl: string;
  faviconUrl: string;
  maintenance: boolean;
  maintenanceNotice: string;
  icp: string;
  copyright: string;
  /** 开放注册开关（后端 register 仍强制校验，此处仅用于前端隐藏注册入口） */
  openRegister: boolean;
  /** 密码最小强度（匿名下发，供注册/重置/改密表单本地校验与提示；旧后端可能缺失） */
  passwordMinStrength?: PasswordStrength;
}

/**
 * 支持的编程语言（匿名 GET /api/languages）。
 * 后端 LanguageCatalog.java 下发，最终对齐判题机 registry.go；
 * 判题链路只认 key，其余字段仅供界面展示与编辑器配置。
 */
export interface LanguageOption {
  /** 判题链路唯一标识，提交/题目白名单都用它 */
  key: string;
  /** 界面展示名，如 "C++17" */
  displayName: string;
  /** Monaco 编辑器 language id */
  monaco: string;
  /** 源文件后缀，如 ".cpp" */
  fileExtension: string;
  /** 编译器/解释器说明，如 "g++ -O2 -std=c++17" */
  compilerLabel: string;
}

export interface AccountConfig {
  openRegister: boolean;
  /** 邮箱域名白名单：精确域名 或 *. 前缀子域通配；空 = 不限制 */
  registerDomainWhitelist: string[];
  /** 开放注册默认角色（Role 枚举：学生=USER / 教师=TEACHER） */
  defaultRole: 'USER' | 'TEACHER';
  /** 单账号最大活跃会话（0 = 不限；默认 3，超出按最早会话踢出） */
  maxSessions: number;
  /** SSO 前端占位，待接入 */
  ssoEnabled: boolean;
  /** 注册需邮箱激活（P1 开放注册时生效） */
  requireEmailActivation: boolean;
}

export type PasswordStrength = 'medium' | 'strong';

export interface SecurityConfig {
  submitLimitEnabled: boolean;
  /** 每分钟最大提交次数（固定窗口） */
  submitLimitPerMinute: number;
  /** 超限后指数退避冷却基数（秒）：base × 2^n，上限 cooldownMaxSeconds */
  cooldownBaseSeconds: number;
  cooldownMaxSeconds: number;
  loginFailLockEnabled: boolean;
  /** 连续登录失败次数阈值 */
  loginFailThreshold: number;
  /** 锁定分钟数 */
  loginFailLockMinutes: number;
  passwordMinStrength: PasswordStrength;
}

export interface MailConfig {
  enabled: boolean;
  host: string;
  port: number;
  encryption: 'TLS' | 'STARTTLS' | 'NONE';
  username: string;
  /** 授权码：不回显，留空 = 保持不变 */
  password: string;
  fromName: string;
  timeoutSeconds: number;
  /** 是否已配置授权码（服务端只返回布尔，不返回明文） */
  hasPassword?: boolean;
}

export interface SystemConfigGroup {
  site: SiteConfig;
  account: AccountConfig;
  security: SecurityConfig;
  mail: MailConfig;
  judge: JudgeConfig;
}

/** 评测配置（docs/02 §4.4 三层裁决兜底层） */
export interface JudgeConfig {
  /** 系统默认判题返回粒度：realtime=逐点实时 / batch=全部评完一次性；题目 reportMode=inherit 且活动未配置时使用 */
  judgeReportModeDefault: 'realtime' | 'batch';
}

export interface JudgeNode {
  id: string;
  name: string;
  type: string;
  endpoint: string;
  healthy: boolean;
  checkedAt: number;
  lastHealthyAt: number;
  status?: string;
  version?: string;
  uptime?: number;
  concurrency?: number;
  running?: number;
  queued?: number;
}

export interface QueueStats {
  submitDepth: number;
  runDepth: number;
  dlqDepth: number;
}

export interface JudgeNodesData {
  judgeNodes: JudgeNode[];
  queueStats: QueueStats;
  pendingSubmissions: number;
}

export interface SystemData {
  config: SystemConfigGroup;
  /** 最近审计记录（后端 auditView 结构） */
  auditLogs: AuditRecord[];
}

/** 通用审计日志（后端 audit_logs 表结构） */
export interface AuditRecord {
  id: string;
  actorId: number | null;
  actorRole: string | null;
  action: string;
  objectType: string | null;
  objectId: string | null;
  detail: Record<string, unknown> | null;
  ipHash: string | null;
  createdAt: string;
}

export interface AuditLogPage {
  list: AuditRecord[];
  total: number;
  pageNo: number;
  pageSize: number;
}

export interface UserStats {
  solvedCount: number;
  /** 提交总数（公开口径：不含课程作业/私有比赛） */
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
  judgeStatus?: string;
  done?: number;
  total?: number;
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
  avatarUrl?: string | null;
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
    /** 课程排行时的课程名 */
    courseName?: string | null;
    memberCount?: number;
    /** 上榜总人数（分页用） */
    total?: number;
    updatedAt?: string;
  };
  rows: RankingRow[];
  podium?: RankingRow[];
  myPosition?: RankingRow & { gapToPrev?: number; hint?: string } | null;
  weeklyMovers?: RankingRow[];
}

/** 收藏目标类型 */
export type FavoriteTargetType = 'problem' | 'course' | 'contest' | 'practice' | 'practice_collection';

/** 我的收藏分页结果（items 为目标对象视图，按收藏时间倒序） */
export interface FavoritePageResult {
  items: Problem[] | Contest[] | Course[] | PracticeListItem[] | PracticeCollectionListItem[];
  total: number;
  pageNo: number;
  pageSize: number;
}
