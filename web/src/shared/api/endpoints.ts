import { http } from './http';
import type { AckView, AuditLog, Comment, Contest, ContestPersistPayload, Course, CourseAnnouncement, CourseStats, Discussion, Homework, Problem, ProblemBankProgress, ProblemListMeta, ProblemSolveEnvelope, Role, RunResult, Solution, Submission, SubmissionSummary, Testcase, TestcaseEntry, User, UserActivityPoint, ImportResult, UserImportItem, UserListResult, UserRecentProblem, UserRecommendedProblem, UserStats, UserSubmissionActivity, UserTopicMastery, Assignment, AssignmentProblem, CourseMember } from '../types';
import { normalizeProblemIdLike } from '../lib/problemIdentity';

/** 用户管理列表查询参数 */
type UserListQuery = { keyword?: string; role?: string; status?: string; pageNo?: number; pageSize?: number };

type ProblemPatch = Partial<Pick<Problem,
  'displayIndex' | 'title' | 'type' | 'difficulty' | 'tags' | 'statement' | 'source' | 'practiceMode'
  | 'inputDescription' | 'outputDescription' | 'constraints' | 'assetScope' | 'reviewStatus'
  | 'timeLimitMs' | 'memoryLimitMb' | 'testcaseId' | 'blankScore'
>> & {
  samples?: { input: string; output: string }[];
  allowedLanguages?: string[];
  checkerType?: string;
  stopOnFirstFailure?: string;
  reportMode?: string;
  spjCode?: string;
  spjLanguage?: string;
  functionTemplates?: Record<string, { skeleton: string; wrapperPre: string; wrapperPost: string }>;
  blankConfig?: { answer: string; caseSensitive: boolean; trimWhitespace: boolean };
  hints?: { title: string; body: string }[];
};
type ProblemQuery = { owner?: 'mine' | 'all'; manageScope?: 'teacher' | 'admin'; status?: string; type?: string; search?: string; difficulty?: string; tag?: string; source?: string; assetScope?: 'personal' | 'public'; practiceMode?: 'acm' | 'oi' };
type ProblemPageQuery = ProblemQuery & { pageNo?: number; pageSize?: number };
type ProblemCreatePayload = Partial<Problem> & { manageScope?: 'teacher' | 'admin' };
type SubmissionFilter = { contextType?: Submission['contextType']; contextId?: string; problemId?: string; verdict?: string; userId?: string; pageNo?: number; pageSize?: number };

/** 统一分页结果（docs/19：比赛/课程列表服务端分页，业界标准 items+total；
 *  counts/memberTotal 为课程/比赛列表附加的管理端统计字段） */
export interface PageResult<T> {
  items: T[];
  total: number;
  pageNo: number;
  pageSize: number;
  counts?: Record<string, number>;
  memberTotal?: number;
}

/** 课程列表查询（docs/19：分页 + 搜索 + 状态过滤） */
export interface CourseListQuery {
  manageScope?: string;
  status?: string;
  keyword?: string;
  pageNo?: number;
  pageSize?: number;
}

/** 课程搜索候选（实时下拉） */
export interface CourseSuggestion {
  id: string;
  name: string;
  brief?: string | null;
  status: string;
}

/** 比赛列表查询（docs/19：服务端分页 + status/participated 过滤 + 搜索） */
export interface ContestListQuery {
  owner?: 'mine';
  scope?: 'manage';
  status?: 'all' | 'running' | 'waiting' | 'ended' | 'archived';
  participated?: boolean;
  keyword?: string;
  pageNo?: number;
  pageSize?: number;
}
type DashboardData = { myCourses: Course[]; myHomeworks: Homework[]; mySubmissions: Submission[]; recommended: Problem[]; activeContest?: Contest };
type SystemData = { config: SystemConfig; auditLogs: AuditLog[]; judgeNodes: Array<{ id: string; name: string; status: string; load: number }>; backups: Array<{ id: string; name: string; createdAt: string; mode: string; size: string; status: string }> };
type SystemConfig = { siteName: string; subtitle: string; maintenance: boolean; openRegister: boolean; ssoEnabled: boolean; force2fa: boolean; submitLimitPerMinute: number; maxSessions: number };

// 每个方法对应规格书 4.2–4.8 的一条真实接口，鉴权通过 Authorization 头（见 shared/api/http.ts），
// 不再需要调用方传入 user —— 谁能看到什么、谁能操作什么，由后端根据 token 判断。
export const api = {
  dashboard: () => http.get<DashboardData>('/api/dashboard'),

  listProblems: (query: ProblemQuery = {}) => http.get<Problem[]>('/api/problems', query),
  listProblemsPage: (query: ProblemPageQuery = {}) =>
    http.getEnvelope<Problem[], ProblemListMeta>('/api/problems', query),
  getProblemBankProgress: () => http.get<ProblemBankProgress>('/api/problems/my-progress'),
  getRandomProblem: (mode?: 'unsolved') => http.get<Problem | null>('/api/problems/random', mode ? { mode } : undefined),
  getProblem: (id: string) => http.get<Problem>(`/api/problems/${normalizeProblemIdLike(id)}`),
  /** 做题页统一响应：题目快照 + 策略 + 状态 + 导航 */
  getProblemSolve: (id: string, contextType?: string, contextId?: string) =>
    http.get<ProblemSolveEnvelope>(`/api/problems/${normalizeProblemIdLike(id)}/solve`, contextType ? { contextType, contextId } : undefined),
  /** 草稿保存(FR-P0232): 防抖 2–3s 调用,按场景区分,不产生提交记录 */
  saveProblemDraft: (id: string, body: { contextType?: string; contextId?: string; language: string; code: string }) =>
    http.patch<void>(`/api/problems/${normalizeProblemIdLike(id)}/draft`, body),
  createProblem: (payload: ProblemCreatePayload) => http.post<Problem>('/api/problems', payload),
  updateProblem: (id: string, patch: ProblemPatch) => http.patch<Problem>(`/api/problems/${normalizeProblemIdLike(id)}`, patch),
  /**
   * 编译测试 SPJ 源码。
   * body 传入当前编辑器里的 source + language，后端直接编译（无需先保存）。
   * 返回 verdict：OK=编译成功、CE=编译失败（看 compileOutput）、SE=判题服务异常。
   * 题目必须先保存（有 id）才能调用。
   */
  testSpjCompile: (problemId: string, body: { source: string; language: string }) =>
    http.post<{
      verdict: 'OK' | 'CE' | 'SE';
      compileOutput: string;
    }>(`/api/problems/${normalizeProblemIdLike(problemId)}/test-spj`, body),
  deleteProblem: (id: string) => http.delete<boolean>(`/api/problems/${normalizeProblemIdLike(id)}`),
  publishProblem: (id: string) => http.post<Problem>(`/api/problems/${normalizeProblemIdLike(id)}/publish`),
  retireProblem: (id: string) => http.post<Problem>(`/api/problems/${normalizeProblemIdLike(id)}/retire`),
  submitProblemForReview: (id: string) => http.post<Problem>(`/api/problems/${normalizeProblemIdLike(id)}/submit-review`),
  setProblemPublicVisibility: (id: string, publicVisible: boolean) =>
    http.post<Problem>(`/api/problems/${normalizeProblemIdLike(id)}/public-visibility`, { publicVisible }),
  importProblems: (payload: Array<Partial<Problem>>) => http.post<Problem[]>('/api/problems/import', payload),
  reviewProblem: (id: string, pass: boolean) => http.post<Problem>(`/api/problems/${normalizeProblemIdLike(id)}/review/${pass ? 'pass' : 'reject'}`),

  // 版本管理

  // 题解(唯一官方,FR-P0221) & 讨论(社区,FR-P0222)
  getSolution: (id: string, contextType?: string, contextId?: string) =>
    http.get<Solution | null>(`/api/problems/${normalizeProblemIdLike(id)}/solution`, contextType ? { contextType, contextId } : undefined),
  saveSolution: (id: string, body: { contentMarkdown: string; language?: string; contextType?: string; contextId?: string }) =>
    http.patch<Solution>(`/api/problems/${normalizeProblemIdLike(id)}/solution`, body),
  deleteSolution: (id: string) => http.delete<boolean>(`/api/problems/${normalizeProblemIdLike(id)}/solution`),
  adoptDiscussion: (problemId: string, discussionId: string) =>
    http.post<boolean>(`/api/problems/${normalizeProblemIdLike(problemId)}/solution/adopt`, { discussionId }),
  listDiscussions: (id: string, contextType?: string, contextId?: string) =>
    http.get<Discussion[]>(`/api/problems/${normalizeProblemIdLike(id)}/discussions`, contextType ? { contextType, contextId } : undefined),
  createDiscussion: (id: string, body: { title: string; contentMarkdown: string; contextType?: string; contextId?: string }) =>
    http.post<Discussion>(`/api/problems/${normalizeProblemIdLike(id)}/discussions`, body),
  voteDiscussion: (discussionId: string) => http.post<{ upvoteCount: number; myUpvoted: boolean }>(`/api/discussions/${discussionId}/upvote`),
  updateDiscussion: (discussionId: string, body: { title?: string; contentMarkdown: string }) =>
    http.patch<Discussion>(`/api/discussions/${discussionId}`, body),
  deleteDiscussion: (discussionId: string) => http.delete<boolean>(`/api/discussions/${discussionId}`),
  listComments: (parentType: 'solutions' | 'discussions', parentId: string) =>
    http.get<Comment[]>(`/api/${parentType}/${parentId}/comments`),
  createComment: (parentType: 'solutions' | 'discussions', parentContainerId: string, contentMarkdown: string, replyToCommentId?: string) =>
    http.post<Comment>(`/api/${parentType}/${parentContainerId}/comments`, { contentMarkdown, parentId: replyToCommentId }),
  deleteComment: (commentId: string) => http.delete<boolean>(`/api/discussions/comments/${commentId}`),

  /**
   * 上传测试数据 ZIP，返回 testcase 元数据（含 id）。
   * 拿到 id 后，PATCH /api/problems/{id} 传 testcaseId 完成绑定（两步走，见 01 §4.3）。
   */
  uploadTestcase: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return http.postForm<Testcase>('/api/testcases', fd);
  },
  getTestcase: (id: string) => http.get<Testcase>(`/api/testcases/${id}`),
  deleteTestcase: (id: string) => http.delete<boolean>(`/api/testcases/${id}`),
  /** 更新测试点配置（isSample/score/checker） */
  updateTestcaseConfig: (id: string, config: { entries?: Partial<TestcaseEntry>[]; checker?: Record<string, unknown> }) =>
    http.patch<Testcase>(`/api/testcases/${id}`, config),

  // 202 + AckView(streamToken) when eduoj.judge.async=true; 200 + RunResult otherwise
  runCode: (problemId: string, language: string, code: string, contextType?: string, contextId?: string) =>
    http.post<AckView | RunResult>('/api/submissions/run', { problemId: normalizeProblemIdLike(problemId), language, code, contextType, contextId }),
  // 填空题走同一入口,以 `answer` 字段承载用户填的答案;后端按题目 type 走字符串比对分支
  // 202 + AckView(streamToken) when eduoj.judge.async=true and program/function; otherwise SubmissionView
  submit: (problemId: string, contextType: Submission['contextType'] = 'public', contextId?: string, language?: string, code?: string, answer?: string) =>
    http.post<AckView | Submission>('/api/submissions', { problemId: normalizeProblemIdLike(problemId), contextType, contextId, language, code, answer }),
  listSubmissions: (filter: SubmissionFilter = {}) =>
    http.getEnvelope<Submission[]>('/api/submissions', filter),
  getSubmissionSummary: (scope: 'all' | 'public' | 'contest' | 'homework' = 'public', userId?: string) =>
    http.get<SubmissionSummary>('/api/submissions/summary', { scope, userId }),
  getSubmission: (id: string) => http.get<Submission>(`/api/submissions/${id}`),
  getSubmissionCode: (id: string) => http.get<string>(`/api/submissions/${id}/code`),
  // 重判
  previewRejudge: (id: string) => http.get<import('../types').RejudgePreview>(`/api/submissions/${id}/rejudge/preview`),
  rejudgeSubmission: (id: string) => http.post<{ newSubmissionId: string }>(`/api/submissions/${id}/rejudge`),
  rejudgeProblem: (problemId: string) => http.post<{ rejudgedCount: number }>(`/api/submissions/rejudge/problem/${normalizeProblemIdLike(problemId)}`),

  // SSE stream：后端异步队列 + 实时判题进度（被 submit / run 返回的 streamToken / streamEndpoint 激活）
  issueSubmissionStreamToken: (id: string) => http.post<string>(`/api/submissions/${id}/stream-token`),
  issueRunStreamToken: (runId: string) => http.post<string>(`/api/run/${runId}/stream-token`),

  listContests: (query: ContestListQuery = {}) => http.get<PageResult<Contest>>('/api/contests', query),
  getContest: (id: string) => http.get<Contest>(`/api/contests/${id}`),
  createContest: (payload: ContestPersistPayload) => http.post<Contest>('/api/contests', payload),
  updateContest: (id: string, payload: ContestPersistPayload) => http.patch<Contest>(`/api/contests/${id}`, payload),
  deleteContest: (id: string) => http.delete<boolean>(`/api/contests/${id}`),
  // v2 移除 publishContest(创建即 waiting,无需发布)
  archiveContest: (id: string) => http.post<Contest>(`/api/contests/${id}/archive`),
  freezeContest: (id: string, options?: { hideOwnResult?: boolean; freezeAt?: string }) => http.post<Contest>(`/api/contests/${id}/freeze`, options),
  unfreezeContest: (id: string) => http.post<Contest>(`/api/contests/${id}/unfreeze`),
  // 终榜确认（解封并触发 Rating 结算，不可逆）
  finalizeContest: (id: string) => http.post<Contest>(`/api/contests/${id}/finalize`),
  listContestProblems: (contestId: string) => http.get<import('../types').ContestProblemListItem[]>(`/api/contests/${contestId}/problems`),
  importContestProblemFromAsset: (contestId: string, assetProblemId: string, body: { label?: string; aliasTitle?: string; weight?: number } = {}) =>
    http.post<Contest>(`/api/contests/${contestId}/problems/import-from-asset`, { assetProblemId: normalizeProblemIdLike(assetProblemId), ...body }),
  createContestProblem: (contestId: string, body: { title: string; type?: Problem['type']; difficulty?: Problem['difficulty']; label?: string; aliasTitle?: string; weight?: number }) =>
    http.post<Contest>(`/api/contests/${contestId}/problems`, body),
  updateContestProblem: (contestId: string, problemId: string, patch: Partial<Pick<import('../types').ContextProblemRef, 'label' | 'aliasTitle' | 'released' | 'weight'>>) =>
    http.patch<Contest>(`/api/contests/${contestId}/problems/${normalizeProblemIdLike(problemId)}`, patch),
  removeContestProblem: (contestId: string, problemId: string) => http.delete<Contest>(`/api/contests/${contestId}/problems/${normalizeProblemIdLike(problemId)}`),
  // v2 移除 registerContest / unregisterContest(无报名机制)
  enterContest: (id: string, body: { password?: string } = {}) => http.post<Contest>(`/api/contests/${id}/enter`, body),
  enterContestExam: (id: string, body: { clientInstanceId: string; timezone?: string; language?: string; screen?: { width?: number; height?: number } }) =>
    http.post<{ sessionId: string; status: 'active' | 'ended'; enteredAt?: string; lastSeenAt?: string; currentProblemId?: string | null; reentered?: boolean }>(`/api/contests/${id}/exam-sessions/enter`, body),
  getContestExamSession: (id: string) => http.get<{ sessionId?: string; status: 'not_started' | 'active' | 'ended'; enteredAt?: string; lastSeenAt?: string; currentProblemId?: string | null }>(`/api/contests/${id}/exam-sessions/me`),
  heartbeatContestExam: (id: string, body: { clientInstanceId: string; currentProblemId?: string; timezone?: string; language?: string; screen?: { width?: number; height?: number } }) =>
    http.post<{ sessionId: string; status: 'active' | 'ended'; lastSeenAt?: string }>(`/api/contests/${id}/exam-sessions/heartbeat`, body),
  recordContestExamEvents: (id: string, body: { clientInstanceId: string; events: Array<{ eventId: string; type: string; problemId?: string; detail?: Record<string, unknown> }> }) =>
    http.post<{ accepted: number }>(`/api/contests/${id}/exam-sessions/events`, body),
  handInContestExam: (id: string, body: { clientInstanceId: string; currentProblemId?: string; timezone?: string; language?: string; screen?: { width?: number; height?: number } }) =>
    http.post<{ sessionId: string; status: 'active' | 'ended'; enteredAt?: string; lastSeenAt?: string; endedAt?: string; currentProblemId?: string | null }>(`/api/contests/${id}/exam-sessions/hand-in`, body),
  getContestExamProctor: (id: string) => http.get<{ rows: Array<Record<string, unknown>>; summary?: Record<string, number>; updatedAt: string; contestPhase?: string; offlineAfterSeconds?: number }>(`/api/contests/${id}/exam-proctor`),
  getContestExamProctorEvents: (id: string, userId: string) => http.get<Array<{ id: string; type: string; problemId?: string | null; problemLabel?: string | null; receivedAt?: string; detail?: Record<string, unknown> }>>(`/api/contests/${id}/exam-proctor/sessions/${userId}/events`),
  joinVirtualContest: (id: string, body: { password?: string } = {}) => http.post<Contest>(`/api/contests/${id}/virtual`, body),
  getContestStandings: (id: string, query: { includeVirtual?: boolean } = {}) => http.get<import('../types').ContestStandingBoard>(`/api/contests/${id}/standings`, query),
  // v2 移除 getContestStandingsStreamToken / contestStandingsStreamUrl(榜单改为 30s 轮询,不再 SSE)
  recomputeContestStandings: (id: string) => http.post<import('../types').ContestStandingBoard>(`/api/contests/${id}/standings/recompute`),
  exportContestStandingsUrl: (id: string, includeVirtual = false) => `/api/contests/${id}/export?includeVirtual=${includeVirtual ? 'true' : 'false'}`,
  copyContest: (id: string) => http.post<Contest>(`/api/contests/${id}/copy`),
  listContestAudits: (id: string, query: { limit?: number } = {}) => http.get<import('../types').ContestAuditLog[]>(`/api/contests/${id}/audits`, query),
  listContestAnnouncements: (id: string) => http.get<import('../types').ContestAnnouncement[]>(`/api/contests/${id}/announcements`),
  listContestSubmissions: (id: string, query: { pageNo?: number; pageSize?: number; verdict?: string; problemId?: string; keyword?: string; scope?: 'official' | 'admin_test' } = {}) =>
    http.get<{ items: import('../types').Submission[]; total: number; pageNo: number; pageSize: number }>(`/api/contests/${id}/submissions`, query),
  createContestAnnouncement: (id: string, body: { title: string; contentMd: string; pinned?: boolean }) => http.post<import('../types').ContestAnnouncement>(`/api/contests/${id}/announcements`, body),
  updateContestAnnouncement: (id: string, announcementId: string, body: Partial<{ title: string; contentMd: string; pinned: boolean; hidden: boolean }>) => http.patch<import('../types').ContestAnnouncement>(`/api/contests/${id}/announcements/${announcementId}`, body),
  deleteContestAnnouncement: (id: string, announcementId: string) => http.delete<boolean>(`/api/contests/${id}/announcements/${announcementId}`),
  listContestClarifications: (id: string) => http.get<import('../types').ContestClarification[]>(`/api/contests/${id}/clarifications`),
  createContestClarification: (id: string, body: { title: string; contentMd: string; problemLabel?: string }) => http.post<import('../types').ContestClarification>(`/api/contests/${id}/clarifications`, body),
  replyContestClarification: (id: string, clarificationId: string, body: { replyMd: string }) => http.post<import('../types').ContestClarification>(`/api/contests/${id}/clarifications/${clarificationId}/reply`, body),
  closeContestClarification: (id: string, clarificationId: string) => http.post<boolean>(`/api/contests/${id}/clarifications/${clarificationId}/close`),
  updateContestClarification: (id: string, clarificationId: string, body: { hidden: boolean }) => http.patch<import('../types').ContestClarification>(`/api/contests/${id}/clarifications/${clarificationId}`, body),
  deleteContestClarification: (id: string, clarificationId: string) => http.delete<boolean>(`/api/contests/${id}/clarifications/${clarificationId}`),
  promoteContestClarification: (id: string, clarificationId: string) => http.post<import('../types').ContestClarification>(`/api/contests/${id}/clarifications/${clarificationId}/promote`),

  // ── 课程域（后端已实现，docs/16） ──
  listCourses: (query: CourseListQuery = {}) => http.get<PageResult<Course>>('/api/courses', query),
  /** 学生浏览目录：所有已发布课程（公开课一键加入，加课码课需输入加课码） */
  listBrowseCourses: (query: CourseListQuery = {}) => http.get<PageResult<Course>>('/api/courses', { ...query, manageScope: 'browse' }),
  listAllCourses: (query: CourseListQuery = {}) => http.get<PageResult<Course>>('/api/courses', { ...query, manageScope: 'super' }),
  /** 课程搜索候选（docs/19：实时下拉建议，Top 8） */
  suggestCourses: (manageScope: string | undefined, keyword: string) =>
    http.get<CourseSuggestion[]>('/api/courses/suggest', { manageScope, keyword }),
  getCourse: (id: string) => http.get<Course>(`/api/courses/${id}`),
  createCourse: (payload: Partial<Course>) => http.post<Course>('/api/courses', payload),
  updateCourse: (id: string, patch: Partial<Course>) => http.patch<Course>(`/api/courses/${id}`, patch),
  publishCourse: (id: string) => http.post<Course>(`/api/courses/${id}/publish`),
  archiveCourse: (id: string) => http.post<Course>(`/api/courses/${id}/archive`),
  joinCourse: (id: string, code?: string) => http.post<Course>(`/api/courses/${id}/join`, code ? { code } : {}),
  joinCourseByCode: (code: string) => http.post<Course>('/api/courses/join', { code }),
  /** 校验加课码并预览课程（只读，不加入），供确认加入前展示课程信息 */
  previewCourseJoin: (code: string) => http.post<Course>('/api/courses/join/preview', { code }),
  listCourseMembers: (courseId: string) => http.get<CourseMember[]>(`/api/courses/${courseId}/members`),
  removeCourseMember: (courseId: string, userId: string) => http.delete<boolean>(`/api/courses/${courseId}/members/${userId}`),
  getCourseStats: (id: string) => http.get<CourseStats>(`/api/courses/${id}/stats`),
  // 课程公告
  listCourseAnnouncements: (courseId: string) => http.get<CourseAnnouncement[]>(`/api/courses/${courseId}/announcements`),
  createCourseAnnouncement: (courseId: string, payload: Partial<CourseAnnouncement>) => http.post<CourseAnnouncement>(`/api/courses/${courseId}/announcements`, payload),
  updateCourseAnnouncement: (courseId: string, announcementId: string, patch: Partial<CourseAnnouncement>) => http.patch<CourseAnnouncement>(`/api/courses/${courseId}/announcements/${announcementId}`, patch),
  deleteCourseAnnouncement: (courseId: string, announcementId: string) => http.delete<boolean>(`/api/courses/${courseId}/announcements/${announcementId}`),
  // 作业/考试
  listAssignments: (courseId: string) => http.get<Assignment[]>(`/api/courses/${courseId}/assignments`),
  getAssignment: (id: string) => http.get<Assignment>(`/api/assignments/${id}`),
  createAssignment: (courseId: string, payload: Partial<Assignment>) => http.post<Assignment>(`/api/courses/${courseId}/assignments`, payload),
  updateAssignment: (id: string, patch: Partial<Assignment>) => http.patch<Assignment>(`/api/assignments/${id}`, patch),
  publishAssignment: (id: string) => http.post<Assignment>(`/api/assignments/${id}/publish`),
  closeAssignment: (id: string) => http.post<Assignment>(`/api/assignments/${id}/close`),
  archiveAssignment: (id: string) => http.post<Assignment>(`/api/assignments/${id}/archive`),
  gradeAssignment: (id: string) => http.post<Assignment>(`/api/assignments/${id}/grade`),
  listAssignmentProblems: (id: string) => http.get<AssignmentProblem[]>(`/api/assignments/${id}/problems`),
  addAssignmentProblem: (id: string, assetProblemId: number, label?: string) => http.post<Assignment>(`/api/assignments/${id}/problems/asset`, { assetProblemId, label }),
  /** 作业/考试内新建题目（对齐比赛 createContestProblem，返回新题 id） */
  createAssignmentProblem: (id: string, payload: Record<string, unknown>) => http.post<string>(`/api/assignments/${id}/problems`, payload),
  removeAssignmentProblem: (id: string, problemId: string) => http.delete<Assignment>(`/api/assignments/${id}/problems/${problemId}`),
  getAssignmentStatistics: (id: string) => http.get<unknown>(`/api/assignments/${id}/statistics`),
  getAssignmentStandings: (id: string) => http.get<import('../types').ContestStandingBoard>(`/api/assignments/${id}/standings`),
  exportAssignmentCsv: (id: string) => http.get<string>(`/api/assignments/${id}/export`),
  examEnter: (id: string) => http.post<unknown>(`/api/assignments/${id}/exam/enter`),
  examHeartbeat: (id: string, body: Record<string, unknown>) => http.post<unknown>(`/api/assignments/${id}/exam/heartbeat`, body),
  examHandIn: (id: string) => http.post<unknown>(`/api/assignments/${id}/exam/hand-in`),
  examProctor: (id: string) => http.get<unknown>(`/api/assignments/${id}/exam/proctor`),
  // ── 旧 mock 接口（遗留，待页面迁移后清理） ──
  listCoursesMock: (scope: 'my' | 'all' = 'my') => (scope === 'my' ? http.get<Course[]>('/api/courses/my') : http.get<Course[]>('/api/courses', { scope })),
  listAnnouncements: (courseId?: string) => http.get<Array<{ id: string; courseId: string; title: string; detail?: string; authorName: string; authorAvatar: string; kind: string; createdAt: string; pinned?: boolean }>>('/api/announcements', courseId ? { courseId } : undefined),
  removeCourseStudent: (courseId: string, studentId: string) => http.delete<Course>(`/api/courses/${courseId}/students/${studentId}`),
  importStudents: (courseId: string, names: string[]) => http.post<User[]>(`/api/courses/${courseId}/students/import`, { names }),
  resetStudentPassword: (courseId: string, studentId: string) => http.post<{ tempPassword: string }>(`/api/courses/${courseId}/students/${studentId}/reset-password`),

  listHomeworks: (scope: 'my' | 'teaching' = 'my') => (scope === 'my' ? http.get<Homework[]>('/api/homeworks/my') : http.get<Homework[]>('/api/homeworks', { scope })),
  createHomework: (payload: Partial<Homework> & { courseId: string }) => http.post<Homework>(`/api/courses/${payload.courseId}/homeworks`, payload),
  updateHomework: (id: string, patch: Partial<Homework>) => http.patch<Homework>(`/api/homeworks/${id}`, patch),
  publishHomework: (id: string) => http.post<Homework>(`/api/homeworks/${id}/publish`),
  addHomeworkProblem: (id: string, problemId: string, score = 20) => http.post<Homework>(`/api/homeworks/${id}/problems`, { problemId, score }),
  removeHomeworkProblem: (id: string, problemId: string) => http.delete<Homework>(`/api/homeworks/${id}/problems/${problemId}`),
  gradeStudent: (homeworkId: string, studentId: string, scores: Record<string, number>) =>
    http.patch<{ studentId: string; homeworkId: string; scores: Record<string, number> }>(`/api/homeworks/${homeworkId}/grades/${studentId}`, { scores }),
  runPlagiarism: (homeworkId: string) => http.post<Array<{ id: string; a: string; b: string; similarity: number; status: string }>>(`/api/homeworks/${homeworkId}/plagiarism/run`),
  resolvePlagiarism: (homeworkId: string, pairId: string, action: 'false_positive' | 'violation') =>
    http.post<boolean>(`/api/plagiarism/${homeworkId}/resolve`, { pairId, action }),

  listUsers: (query: UserListQuery = {}) => http.get<UserListResult>('/api/users', query),
  /** 课程学生列表（保留，供课程模块使用） */
  listCourseStudents: (courseId: string) => http.get<User[]>(`/api/courses/${courseId}/students`),
  getMyStats: () => http.get<UserStats>('/api/users/me/stats'),
  getMyActivityHeatmap: () => http.get<UserActivityPoint[]>('/api/users/me/activity-heatmap'),
  getMyTopicMastery: () => http.get<UserTopicMastery[]>('/api/users/me/topic-mastery'),
  getMyRecentProblems: async (limit = 5) => {
    const data = await http.get<UserRecentProblem[]>('/api/users/me/recent-problems', { limit });
    return Array.isArray(data) ? data : [];
  },
  getMyRecommendedProblems: async (limit = 4) => {
    const data = await http.get<UserRecommendedProblem[]>('/api/users/me/recommended-problems', { limit });
    return Array.isArray(data) ? data : [];
  },
  getMySubmissionActivity: async (days = 7) => {
    const data = await http.get<UserSubmissionActivity[]>('/api/users/me/submission-activity', { days });
    return Array.isArray(data) ? data : [];
  },
  createUser: (payload: Partial<User>) => http.post<User>('/api/users', payload),
  updateUser: (targetId: string, patch: Partial<User>) => http.patch<User>(`/api/users/${targetId}`, patch),
  disableUser: (targetId: string, disabled: boolean) => http.post<User>(`/api/users/${targetId}/disable`, { disabled }),
  assignRole: (targetId: string, role: Role) => http.post<User>(`/api/users/${targetId}/roles`, { role }),
  resetUserPassword: (targetId: string) => http.post<{ id: string; username: string; password: string }>(`/api/users/${targetId}/reset-password`),
  importUsers: (payload: { users: UserImportItem[] } | { names: string[] }) =>
    http.post<ImportResult>('/api/users/import', payload),

  systemData: () => http.get<SystemData>('/api/system/config'),
  saveSystemConfig: (patch: Partial<SystemConfig> = {}) => http.patch<SystemConfig>('/api/system/config', patch),
  createBackup: () => http.post<{ id: string; name: string; createdAt: string; mode: string; size: string; status: string }>('/api/backups'),
  restoreBackup: (backupId: string) => http.post<boolean>(`/api/backups/${backupId}/restore`),
  clearJudgeQueue: () => http.post<boolean>('/api/judge/queue/clear'),
  resetRatings: () => http.post<boolean>('/api/ratings/reset'),
  getRanking: (query: { scope?: string; period?: string; sort?: string; courseId?: string; limit?: number } = {}) =>
    http.get<import('../types').RankingBoard>('/api/ranking', query),
  getUserRatingRecords: (userId: string) => http.get<import('../types').RatingRecord[]>(`/api/users/${userId}/rating-records`),
};
