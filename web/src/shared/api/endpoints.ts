import { http, BASE_URL } from './http';
import { getToken } from '../auth/token';
import type { AckView, AuditLog, AuditLogPage, Comment, Contest, ContestListItem, ContestPersistPayload, Course, CourseAnnouncement, CourseStats, Discussion, Homework, JudgeNodesData, LanguageOption, Practice, PracticeCollection, PracticeCollectionListItem, PracticeListItem, PracticeProgress, PracticeProblemItem, PracticeStanding, Problem, ProblemBankProgress, ProblemListMeta, ProblemSolveEnvelope, PublicSiteInfo, Role, RunResult, Solution, Submission, SubmissionSummary, SystemConfigGroup, SystemData, Testcase, TestcaseEntry, User, UserActivityPoint, ImportResult, UserImportItem, UserListResult, UserRecentProblem, UserRecommendedProblem, UserStats, UserSubmissionActivity, UserTopicMastery, Assignment, AssignmentProblem, CourseMember } from '../types';
import { normalizeProblemIdLike } from '../lib/problemIdentity';

/** 用户管理列表查询参数 */
type UserListQuery = { keyword?: string; role?: string; status?: string; pageNo?: number; pageSize?: number };

/** 未使用（未绑定或孤儿）的测试样例（系统设置「样例精简」用） */
export type UnusedTestcase = {
  id: string;
  caseCount: number;
  totalBytes: number;
  uploadedAt: string;
  syncedAt: string | null;
  boundProblemId: number | null; // 非空 = 原绑定题目已删除的孤儿
};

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
type ProblemQuery = { owner?: 'mine' | 'all'; manageScope?: 'teacher' | 'admin'; status?: string; type?: string; search?: string; difficulty?: string; tag?: string; source?: string; assetScope?: 'personal' | 'public'; practiceMode?: 'acm' | 'oi'; contextType?: 'contest' | 'course' };
type ProblemPageQuery = ProblemQuery & { pageNo?: number; pageSize?: number };
type ProblemCreatePayload = Partial<Problem> & { manageScope?: 'teacher' | 'admin' };
type SubmissionFilter = { ids?: string; contextType?: Submission['contextType']; contextId?: string; problemId?: string; verdict?: string; userId?: string; pageNo?: number; pageSize?: number };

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

/** 课程作业/考试分页查询（管理端课程编辑页） */
export type AssignmentPageQuery = { type?: 'all' | 'homework' | 'exam'; pageNo?: number; pageSize?: number };

/** 课程列表查询（docs/19：分页 + 搜索 + 状态过滤） */
/** 课程列表查询（type 而非 interface，避免 Record index signature 不兼容，见 ContestListQuery 注释） */
export type CourseListQuery = {
  manageScope?: string;
  status?: string;
  keyword?: string;
  pageNo?: number;
  pageSize?: number;
};

/** 我的课程聚合统计（GET /api/courses/stats/my：跨课程聚合，学生端主页 KPI 口径） */
export interface MyCourseStats {
  courseCount: number;
  pendingCount: number;
  homeworkCount: number;
  examCount: number;
  problemCount: number;
  solvedCount: number;
  /** 已发布成绩（graded）课程的平均得分；无成绩为 null */
  avgScore: number | null;
}

/** 课程搜索候选（实时下拉） */
export interface CourseSuggestion {
  id: string;
  name: string;
  brief?: string | null;
  status: string;
}

/** 标签库条目（pending=待审核 / approved=已通过 / rejected=已驳回） */
export interface TagItem {
  id: number;
  name: string;
  status: 'pending' | 'approved' | 'rejected' | string;
  createdBy: number;
  createdByName?: string;
  createdAt?: string;
  reviewedBy?: number | null;
  reviewedAt?: string | null;
}

/** 全量标签名→状态 map（GET /api/tags/statuses，编辑页回显区分 pending/rejected） */
export type TagStatusMap = Record<string, 'pending' | 'approved' | 'rejected' | string>;

/** 站内通知（readAt=null 未读） */
export interface AppNotification {
  id: number;
  type: string;
  title: string;
  content?: string | null;
  link?: string | null;
  bizId?: string | null;
  readAt?: string | null;
  createdAt?: string;
}

/** 全局搜索分组结果（/api/search） */
export interface GlobalSearchResult {
  problems: Array<{ id: string; title: string; difficulty?: string }>;
  contests: Array<{ id: string; title: string; format?: string; startAt?: string | null; endAt?: string | null }>;
  practices: Array<{ id: string; title: string }>;
  collections: Array<{ id: string; name: string; brief?: string | null; coverUrl?: string | null; practiceCount: number; problemCount: number }>;
  courses: Array<{ id: string; name: string; ownerId?: number | null }>;
  users: Array<{ id: number; realName?: string | null; username: string; avatarText?: string | null; className?: string | null; role: string; rating?: number | null; solved?: number | null }>;
  announcements: Array<{ id: number; scope: string; targetId?: string | null; title: string; createdAt?: string | null }>;
  tags: Array<{ id: number; name: string }>;
}

/** 用户公开资料（查看他人个人中心） */
export interface UserPublicProfile {
  id: number;
  username: string;
  realName?: string | null;
  avatarText?: string | null;
  avatarUrl?: string | null;
  className?: string | null;
  role: string;
  rating?: number | null;
  solved?: number | null;
  submissions?: number | null;
  /** 全校 Rating 排名（并列同分同名次） */
  rank?: number | null;
}

/** 通知分页结果 */
export interface NotificationPageResult {
  items: AppNotification[];
  pageNo: number;
  pageSize: number;
  total: number;
  unreadCount: number;
}

/** 统一公告 */
export interface AnnouncementItem {
  id: number;
  scope: string;
  targetId?: string | number | null;
  /** 来源名称（课程名/比赛名；系统公告为 null），工作台标记"来自哪个课程/比赛" */
  targetName?: string | null;
  title: string;
  contentMd?: string | null;
  pinned: boolean;
  hidden?: boolean;
  authorId?: number | null;
  /** 作者名（详情接口返回：realName 优先，否则 username） */
  authorName?: string | null;
  createdAt?: string | null;
}

/** 比赛列表查询（docs/19：服务端分页 + status/participated 过滤 + 搜索 + format 赛制过滤） */
// 注意：用 type 而非 interface——interface 无 implicit index signature，
// 赋给 http 的 Query（Record<string, primitive>）会触发 TS 不兼容。
export type ContestListQuery = {
  owner?: 'mine';
  scope?: 'manage';
  status?: 'all' | 'running' | 'waiting' | 'ended' | 'archived';
  participated?: boolean;
  keyword?: string;
  format?: 'ACM' | 'OI';
  pageNo?: number;
  pageSize?: number;
};
// 每个方法对应规格书 4.2–4.8 的一条真实接口，鉴权通过 Authorization 头（见 shared/api/http.ts），
// 不再需要调用方传入 user —— 谁能看到什么、谁能操作什么，由后端根据 token 判断。
export const api = {
  listProblems: (query: ProblemQuery = {}) => http.get<Problem[]>('/api/problems', query),
  listProblemsPage: (query: ProblemPageQuery = {}, signal?: AbortSignal) =>
    http.getEnvelope<Problem[], ProblemListMeta>('/api/problems', query, signal),
  getProblemBankProgress: (signal?: AbortSignal) => http.get<ProblemBankProgress>('/api/problems/my-progress', undefined, signal),
  getRandomProblem: (mode?: 'unsolved') => http.get<Problem | null>('/api/problems/random', mode ? { mode } : undefined),
  getProblem: (id: string) => http.get<Problem>(`/api/problems/${normalizeProblemIdLike(id)}`),
  /** 做题页统一响应：题目快照 + 策略 + 状态 + 导航 */
  getProblemSolve: (id: string, contextType?: string, contextId?: string) =>
    http.get<ProblemSolveEnvelope>(`/api/problems/${normalizeProblemIdLike(id)}/solve`, contextType ? { contextType, contextId } : undefined),
  /** 草稿保存(FR-P0232): 防抖 2–3s 调用,按场景区分,不产生提交记录 */
  saveProblemDraft: (id: string, body: { expectedUserId: string; contextType?: string; contextId?: string; language: string; code: string }, leaving = false) =>
    http.patch<void>(`/api/problems/${normalizeProblemIdLike(id)}/draft`, body,
      leaving && new Blob([JSON.stringify(body)]).size < 65536),
  createProblem: (payload: ProblemCreatePayload) => http.post<Problem>('/api/problems', payload),
  updateProblem: (id: string, patch: ProblemPatch) => http.patch<Problem>(`/api/problems/${normalizeProblemIdLike(id)}`, patch),
  /** 比赛/课程题复制到我的题库（context → asset）；manageScope 决定归属域 */
  copyProblemToAsset: (id: string, manageScope?: string) => http.post<Problem>(`/api/problems/${normalizeProblemIdLike(id)}/copy-to-asset`, manageScope ? { manageScope } : {}),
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
  /** 下载测试样例包（全部 .in/.out + mate.json）并触发浏览器保存 */
  downloadTestcase: async (id: string) => {
    const res = await fetch(`${BASE_URL}/api/testcases/${id}/download`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try {
        const body = await res.json();
        message = body?.message ?? body?.data?.message ?? message;
      } catch { /* 非 JSON 错误体，保留状态码信息 */ }
      throw new Error(message);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${id}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  /** 未使用（未绑定或绑定题目已删除）的样例列表。仅超管。 */
  listUnusedTestcases: () => http.get<UnusedTestcase[]>('/api/testcases/unused'),
  /** 批量清理未使用样例。仅超管。 */
  cleanupTestcases: (ids: string[]) =>
    http.post<{ deleted: number; skipped: string[] }>('/api/testcases/cleanup', { ids }),
  /** 更新测试点配置（isSample/score/checker） */
  updateTestcaseConfig: (id: string, config: { entries?: Partial<TestcaseEntry>[]; checker?: Record<string, unknown> }) =>
    http.patch<Testcase>(`/api/testcases/${id}`, config),

  // 202 + AckView(streamToken) when eduoj.judge.async=true; 200 + RunResult otherwise
  runCode: (problemId: string, language: string, code: string, contextType?: string, contextId?: string) =>
    http.post<AckView | RunResult>('/api/submissions/run', { problemId: normalizeProblemIdLike(problemId), language, code, contextType, contextId }),
  // 填空题走同一入口,以 `answer` 字段承载用户填的答案;后端按题目 type 走字符串比对分支
  // 202 + AckView(streamToken) when eduoj.judge.async=true and program/function; otherwise SubmissionView
  submit: (problemId: string, contextType: Submission['contextType'] = 'public', contextId?: string, language?: string, code?: string, answer?: string, requestId?: string) =>
    http.post<AckView | Submission>('/api/submissions', { problemId: normalizeProblemIdLike(problemId), contextType, contextId, language, code, answer, requestId }),
  listSubmissions: (filter: SubmissionFilter = {}, signal?: AbortSignal) =>
    http.getEnvelope<Submission[]>('/api/submissions', filter, signal),
  getSubmissionSummary: (scope: 'all' | 'public' | 'contest' | 'homework' | 'exam' | 'practice' = 'public', userId?: string) =>
    http.get<SubmissionSummary>('/api/submissions/summary', { scope, userId }),
  getSubmission: (id: string, signal?: AbortSignal) => http.get<Submission>(`/api/submissions/${id}`, undefined, signal),
  getSubmissionCode: (id: string) => http.get<string>(`/api/submissions/${id}/code`),
  // 重判
  previewRejudge: (id: string) => http.get<import('../types').RejudgePreview>(`/api/submissions/${id}/rejudge/preview`),
  rejudgeSubmission: (id: string) => http.post<{ newSubmissionId: string }>(`/api/submissions/${id}/rejudge`),
  rejudgeProblem: (problemId: string) => http.post<{ rejudgedCount: number }>(`/api/submissions/rejudge/problem/${normalizeProblemIdLike(problemId)}`),

  // SSE stream：后端异步队列 + 实时判题进度（被 submit / run 返回的 streamToken / streamEndpoint 激活）
  issueSubmissionStreamToken: (id: string) => http.post<string>(`/api/submissions/${id}/stream-token`),
  issueRunStreamToken: (runId: string) => http.post<string>(`/api/run/${runId}/stream-token`),

  listContests: (query: ContestListQuery = {}) => http.get<PageResult<ContestListItem>>('/api/contests', query),
  getContest: (id: string) => http.get<Contest>(`/api/contests/${id}`),
  getContestManage: (id: string) => http.get<Contest>(`/api/contests/${id}/manage`),
  createContest: (payload: ContestPersistPayload) => http.post<Contest>('/api/contests', payload),
  /** PATCH 局部更新：仅提交需要变更的字段（编辑页提交完整 payload，配置页提交 competitive 片段） */
  updateContest: (id: string, payload: Partial<ContestPersistPayload>) => http.patch<Contest>(`/api/contests/${id}`, payload),
  deleteContest: (id: string) => http.delete<boolean>(`/api/contests/${id}`),
  // v2 移除 publishContest(创建即 waiting,无需发布)
  archiveContest: (id: string) => http.post<Contest>(`/api/contests/${id}/archive`),
  /** 置顶/取消置顶到列表 Hero（任意状态可置顶） */
  pinContest: (id: string, pinned: boolean) => http.post<Contest>(`/api/contests/${id}/pin`, { pinned }),
  freezeContest: (id: string, options?: { hideOwnResult?: boolean; freezeAt?: string }) => http.post<Contest>(`/api/contests/${id}/freeze`, options),
  unfreezeContest: (id: string) => http.post<Contest>(`/api/contests/${id}/unfreeze`),
  // 终榜确认（解封并触发 Rating 结算，不可逆）
  finalizeContest: (id: string) => http.post<Contest>(`/api/contests/${id}/finalize`),
  listContestProblems: (contestId: string) => http.get<import('../types').ContestProblemListItem[]>(`/api/contests/${contestId}/problems`),
  importContestProblemFromAsset: (contestId: string, assetProblemId: string, body: { label?: string; aliasTitle?: string; weight?: number } = {}) =>
    http.post<Contest>(`/api/contests/${contestId}/problems/import-from-asset`, { assetProblemId: normalizeProblemIdLike(assetProblemId), ...body }),
  createContestProblem: (contestId: string, body: { title: string; type?: Problem['type']; difficulty?: Problem['difficulty']; label?: string; aliasTitle?: string; weight?: number }) =>
    http.post<Contest & { createdProblemId: string }>(`/api/contests/${contestId}/problems`, body),
  updateContestProblem: (contestId: string, problemId: string, patch: Partial<Pick<import('../types').ContextProblemRef, 'label' | 'aliasTitle' | 'released' | 'weight'>> & { content?: ProblemPatch }) =>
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
  /** 页面卸载场景的离开事件上报：keepalive 尽力送达，后端按 clientEventId 幂等去重 */
  recordContestExamEventsKeepalive: (id: string, body: { clientInstanceId: string; events: Array<{ eventId: string; type: string; problemId?: string; detail?: Record<string, unknown> }> }) =>
    http.postKeepalive(`/api/contests/${id}/exam-sessions/events`, body),
  handInContestExam: (id: string, body: { clientInstanceId: string; currentProblemId?: string; timezone?: string; language?: string; screen?: { width?: number; height?: number } }) =>
    http.post<{ sessionId: string; status: 'active' | 'ended'; enteredAt?: string; lastSeenAt?: string; endedAt?: string; currentProblemId?: string | null }>(`/api/contests/${id}/exam-sessions/hand-in`, body),
  getContestExamProctor: (id: string) => http.get<{ rows: Array<Record<string, unknown>>; summary?: Record<string, number>; updatedAt: string; contestPhase?: string; offlineAfterSeconds?: number }>(`/api/contests/${id}/exam-proctor`),
  getContestExamProctorEvents: (id: string, userId: string) => http.get<Array<{ id: string; type: string; problemId?: string | null; problemLabel?: string | null; receivedAt?: string; detail?: Record<string, unknown> }>>(`/api/contests/${id}/exam-proctor/sessions/${userId}/events`),
  joinVirtualContest: (id: string, body: { password?: string } = {}) => http.post<Contest>(`/api/contests/${id}/virtual`, body),
  getContestStandings: (id: string, query: { includeVirtual?: boolean } = {}) => http.get<import('../types').ContestStandingBoard>(`/api/contests/${id}/standings`, query),
  // v2 移除 getContestStandingsStreamToken / contestStandingsStreamUrl(榜单改为 30s 轮询,不再 SSE)
  getContestRollboard: (id: string) => http.get<import('../types').ContestRollboard>(`/api/contests/${id}/rollboard`),
  recomputeContestStandings: (id: string) => http.post<import('../types').ContestStandingBoard>(`/api/contests/${id}/standings/recompute`),
  exportContestStandingsUrl: (id: string, includeVirtual = false) => `${BASE_URL}/api/contests/${id}/export?includeVirtual=${includeVirtual ? 'true' : 'false'}`,
  copyContest: (id: string) => http.post<Contest>(`/api/contests/${id}/copy`),
  listContestAudits: (id: string, query: { limit?: number } = {}) => http.get<import('../types').ContestAuditLog[]>(`/api/contests/${id}/audits`, query),
  listContestAnnouncements: (id: string) => http.get<import('../types').ContestAnnouncement[]>(`/api/contests/${id}/announcements`),
  listContestSubmissions: (id: string, query: { pageNo?: number; pageSize?: number; verdict?: string; problemId?: string; keyword?: string; scope?: 'official' | 'admin_test' | 'virtual' } = {}) =>
    http.get<{ items: import('../types').Submission[]; total: number; pageNo: number; pageSize: number }>(`/api/contests/${id}/submissions`, query),

  // ── 练习（docs/23）──
  listPractices: (query: { owner?: 'mine'; scope?: 'manage'; status?: 'all' | 'open' | 'waiting' | 'ended' | 'notopen' | 'archived'; participated?: boolean; favorited?: boolean; keyword?: string; difficulty?: 'all' | 'easy' | 'mid' | 'hard'; pageNo?: number; pageSize?: number } = {}) => http.get<PageResult<PracticeListItem>>('/api/practices', query),
  getPractice: (id: string) => http.get<Practice>(`/api/practices/${id}`),
  enterPractice: (id: string, body: { password?: string } = {}) => http.post<Practice>(`/api/practices/${id}/enter`, body),
  createPractice: (payload: Partial<Practice> & Record<string, unknown>) => http.post<Practice>('/api/practices', payload),
  updatePractice: (id: string, payload: Record<string, unknown>) => http.patch<Practice>(`/api/practices/${id}`, payload),
  deletePractice: (id: string) => http.delete<boolean>(`/api/practices/${id}`),
  listPracticeProblems: (id: string) => http.get<PracticeProblemItem[]>(`/api/practices/${id}/problems`),
  getPracticeProgress: (id: string) => http.get<PracticeProgress>(`/api/practices/${id}/progress`),
  getPracticeStandings: (id: string) => http.get<PracticeStanding>(`/api/practices/${id}/standings`),
  listPracticeSubmissions: (id: string, query: { pageNo?: number; pageSize?: number; verdict?: string; problemId?: string; scope?: 'official' | 'admin_test' } = {}) => http.get<PageResult<Record<string, unknown>>>(`/api/practices/${id}/submissions`, query),
  importPracticeProblemFromAsset: (id: string, payload: { assetProblemId: string | number; label?: string; aliasTitle?: string }) => http.post<Practice>(`/api/practices/${id}/problems/import-from-asset`, payload),
  createPracticeProblem: (id: string, body: { title: string; type?: Problem['type']; difficulty?: Problem['difficulty']; label?: string; aliasTitle?: string; weight?: number }) =>
    http.post<Practice & { createdProblemId: string }>(`/api/practices/${id}/problems`, body),
  updatePracticeProblem: (id: string, problemId: string, patch: { label?: string; aliasTitle?: string; released?: boolean; weight?: number } & { content?: ProblemPatch }) =>
    http.patch<Practice>(`/api/practices/${id}/problems/${normalizeProblemIdLike(problemId)}`, patch),
  removePracticeProblem: (id: string, problemId: string) => http.delete<Practice>(`/api/practices/${id}/problems/${problemId}`),
  listPracticeAnnouncements: (id: string) => http.get<import('../types').ContestAnnouncement[]>(`/api/practices/${id}/announcements`),
  createPracticeAnnouncement: (id: string, body: { title: string; contentMd: string; pinned?: boolean }) => http.post<import('../types').ContestAnnouncement>(`/api/practices/${id}/announcements`, body),
  updatePracticeAnnouncement: (id: string, announcementId: string, body: Partial<{ title: string; contentMd: string; pinned: boolean; hidden: boolean }>) => http.patch<import('../types').ContestAnnouncement>(`/api/practices/${id}/announcements/${announcementId}`, body),
  deletePracticeAnnouncement: (id: string, announcementId: string) => http.delete<boolean>(`/api/practices/${id}/announcements/${announcementId}`),
  listPracticeClarifications: (id: string) => http.get<import('../types').ContestClarification[]>(`/api/practices/${id}/clarifications`),
  createPracticeClarification: (id: string, body: { title: string; contentMd: string; problemLabel?: string }) => http.post<import('../types').ContestClarification>(`/api/practices/${id}/clarifications`, body),
  replyPracticeClarification: (id: string, clarificationId: string, body: { replyMd: string }) => http.post<import('../types').ContestClarification>(`/api/practices/${id}/clarifications/${clarificationId}/reply`, body),
  closePracticeClarification: (id: string, clarificationId: string) => http.post<boolean>(`/api/practices/${id}/clarifications/${clarificationId}/close`),
  updatePracticeClarification: (id: string, clarificationId: string, body: { hidden: boolean }) => http.patch<import('../types').ContestClarification>(`/api/practices/${id}/clarifications/${clarificationId}`, body),
  deletePracticeClarification: (id: string, clarificationId: string) => http.delete<boolean>(`/api/practices/${id}/clarifications/${clarificationId}`),
  promotePracticeClarification: (id: string, clarificationId: string) => http.post<import('../types').ContestClarification>(`/api/practices/${id}/clarifications/${clarificationId}/promote`),

  // ── 练习合集（docs/24：练习的引用容器"壳"；列表仅搜索+分页，无口令）──
  listPracticeCollections: (query: { owner?: 'mine'; scope?: 'manage'; keyword?: string; pageNo?: number; pageSize?: number } = {}) =>
    http.get<PageResult<PracticeCollectionListItem>>('/api/practice-collections', query),
  getPracticeCollection: (id: string) => http.get<PracticeCollection>(`/api/practice-collections/${id}`),
  createPracticeCollection: (payload: Partial<PracticeCollection> & Record<string, unknown>) => http.post<PracticeCollection>('/api/practice-collections', payload),
  updatePracticeCollection: (id: string, patch: Record<string, unknown>) => http.patch<PracticeCollection>(`/api/practice-collections/${id}`, patch),
  deletePracticeCollection: (id: string) => http.delete<boolean>(`/api/practice-collections/${id}`),
  addPracticeCollectionPractices: (id: string, practiceIds: string[]) => http.post<PracticeCollection>(`/api/practice-collections/${id}/practices`, { practiceIds }),
  removePracticeCollectionPractice: (id: string, practiceId: string) => http.delete<PracticeCollection>(`/api/practice-collections/${id}/practices/${practiceId}`),
  reorderPracticeCollectionPractices: (id: string, practiceIds: string[]) => http.put<PracticeCollection>(`/api/practice-collections/${id}/practices/order`, { practiceIds }),
  getPracticeCollectionProgress: (id: string) => http.get<{ solved: number; total: number; percent: number }>(`/api/practice-collections/${id}/progress`),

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

  // ── ACM 发气球（管理工具：仅拥有者/超管可见） ──
  listContestBalloons: (id: string) => http.get<import('../types').ContestBalloon[]>(`/api/contests/${id}/balloons`),
  confirmContestBalloon: (id: string, deliveryId: string) => http.post<boolean>(`/api/contests/${id}/balloons/${deliveryId}/confirm`),
  unconfirmContestBalloon: (id: string, deliveryId: string) => http.post<boolean>(`/api/contests/${id}/balloons/${deliveryId}/unconfirm`),
  /** 气球配置独立接口：读（能看内容即可）/ 写（仅拥有者/超管），与榜单/题目接口解耦 */
  getContestBalloonConfig: (id: string) => http.get<import('../types').ContestBalloonConfig>(`/api/contests/${id}/balloon-config`),
  updateContestBalloonConfig: (id: string, body: { colors?: Record<string, string>; showOnBoard?: boolean }) =>
    http.patch<import('../types').ContestBalloonConfig>(`/api/contests/${id}/balloon-config`, body),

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
  /** 批量课程统计（我的课程列表用，避免逐课 N+1）：{courseId: stats} */
  getCourseStatsBatch: (ids: string[]) => http.get<Record<string, CourseStats>>('/api/courses/stats/batch', { ids: ids.join(',') }),
  getMyCourseStats: () => http.get<MyCourseStats>('/api/courses/stats/my'),
  /** 我的待办作业/考试（工作台待办卡片，后端已按 published+未截止过滤并按截止排序） */
  myTodos: () => http.get<Array<{
    id: string; courseId: string; courseName: string; title: string; type: string;
    startsAt?: string | null; endsAt?: string | null; problemCount?: number;
  }>>('/api/courses/my-todos'),
  // 文件上传（腾讯云 COS，服务端代理）：biz = editor | course-cover | avatar | site-assets
  uploadFile: (file: File, biz: 'editor' | 'course-cover' | 'avatar' | 'site-assets') => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('biz', biz);
    return http.postForm<{ url: string }>('/api/files/upload', fd);
  },
  // 课程封面池（全站共享）
  listCourseCovers: () => http.get<Array<{ url: string; uploaderId: number; createdAt: string }>>('/api/courses/covers'),
  uploadCourseCover: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return http.postForm<{ url: string; uploaderId: number; createdAt: string }>('/api/courses/covers', fd);
  },
  // 标签库（题目标签：候选联想 / 超管审核管理）
  listTagCandidates: (keyword?: string) => http.get<TagItem[]>('/api/tags', { keyword }),
  /** 全量标签名→状态（登录即可；TagInput 回显区分 pending/rejected） */
  listTagStatuses: () => http.get<TagStatusMap>('/api/tags/statuses'),
  manageTags: (query: { status?: string; keyword?: string; pageNo?: number; pageSize?: number }) =>
    http.get<{ items: TagItem[]; pageNo: number; pageSize: number; total: number; counts: Record<string, number> }>('/api/tags/manage', query),
  createTag: (name: string) => http.post<TagItem>('/api/tags', { name }),
  updateTag: (id: number, name: string) => http.patch<TagItem>(`/api/tags/${id}`, { name }),
  reviewTag: (id: number, approved: boolean) => http.post<TagItem>(`/api/tags/${id}/review`, { approved }),
  deleteTag: (id: number) => http.delete<boolean>(`/api/tags/${id}`),
  // 站内通知
  listNotifications: (query: { filter?: 'all' | 'unread'; pageNo?: number; pageSize?: number } = {}) =>
    http.get<NotificationPageResult>('/api/notifications', query),
  notificationUnreadCount: () => http.get<{ count: number }>('/api/notifications/unread-count'),
  markNotificationRead: (id: number) => http.post<boolean>(`/api/notifications/${id}/read`),
  markAllNotificationsRead: () => http.post<{ updated: number }>('/api/notifications/read-all'),
  // 全局搜索（分组实时联想）
  globalSearch: (q: string, limit = 5) => http.get<GlobalSearchResult>('/api/search', { q, limit }),
  /** 用户公开资料（查看他人个人中心） */
  getUserProfile: (id: number) => http.get<UserPublicProfile>(`/api/users/${id}/profile`),
  // 统一公告（系统公告；课程/比赛公告走各自模块）
  listSystemAnnouncements: (query: { scope: string; targetId?: string | number; includeHidden?: boolean; pageNo?: number; pageSize?: number }) =>
    http.get<AnnouncementItem[]>('/api/announcements', query),
  /** 公告详情（通知中心点公告：原标题/作者/来源名/全文） */
  getAnnouncement: (id: number | string) => http.get<AnnouncementItem>(`/api/announcements/${id}`),
  createAnnouncement: (payload: { scope: string; targetId?: string | number; title: string; contentMd?: string; pinned?: boolean }) =>
    http.post<AnnouncementItem>('/api/announcements', payload),
  updateAnnouncement: (id: number, payload: { title?: string; contentMd?: string; pinned?: boolean; hidden?: boolean }) =>
    http.patch<AnnouncementItem>(`/api/announcements/${id}`, payload),
  deleteAnnouncement: (id: number) => http.delete<boolean>(`/api/announcements/${id}`),
  /** 我的公告聚合流（工作台公告卡片）：系统 + 我加入课程的 + 我参加比赛的，时间倒序分页 */
  listMyAnnouncements: (query: { pageNo?: number; pageSize?: number } = {}) =>
    http.get<{ items: AnnouncementItem[]; total: number; pageNo: number; pageSize: number }>('/api/announcements/my', query),
  // 课程公告
  listCourseAnnouncements: (courseId: string) => http.get<CourseAnnouncement[]>(`/api/courses/${courseId}/announcements`),
  createCourseAnnouncement: (courseId: string, payload: Partial<CourseAnnouncement>) => http.post<CourseAnnouncement>(`/api/courses/${courseId}/announcements`, payload),
  updateCourseAnnouncement: (courseId: string, announcementId: string, patch: Partial<CourseAnnouncement>) => http.patch<CourseAnnouncement>(`/api/courses/${courseId}/announcements/${announcementId}`, patch),
  deleteCourseAnnouncement: (courseId: string, announcementId: string) => http.delete<boolean>(`/api/courses/${courseId}/announcements/${announcementId}`),
  // 作业/考试
  listAssignments: (courseId: string) => http.get<Assignment[]>(`/api/courses/${courseId}/assignments`),
  listAssignmentsPage: (courseId: string, query: AssignmentPageQuery = {}) =>
    http.get<PageResult<Assignment>>(`/api/courses/${courseId}/assignments/page`, query),
  getAssignment: (id: string) => http.get<Assignment>(`/api/assignments/${id}`),
  createAssignment: (courseId: string, payload: Partial<Assignment>) => http.post<Assignment>(`/api/courses/${courseId}/assignments`, payload),
  updateAssignment: (id: string, patch: Partial<Assignment>) => http.patch<Assignment>(`/api/assignments/${id}`, patch),
  deleteAssignment: (id: string) => http.delete<boolean>(`/api/assignments/${id}`),
  publishAssignment: (id: string) => http.post<Assignment>(`/api/assignments/${id}/publish`),
  closeAssignment: (id: string) => http.post<Assignment>(`/api/assignments/${id}/close`),
  archiveAssignment: (id: string) => http.post<Assignment>(`/api/assignments/${id}/archive`),
  gradeAssignment: (id: string) => http.post<Assignment>(`/api/assignments/${id}/grade`),
  /** 手动封榜（仅考试；hideOwnResult 封榜强度、freezeAt 截断时间可选，行为与比赛封榜一致） */
  freezeAssignment: (id: string, payload: { hideOwnResult?: boolean; freezeAt?: string }) => http.post<Assignment>(`/api/assignments/${id}/freeze`, payload),
  /** 手动解封 */
  unfreezeAssignment: (id: string) => http.post<Assignment>(`/api/assignments/${id}/unfreeze`),
  listAssignmentProblems: (id: string) => http.get<AssignmentProblem[]>(`/api/assignments/${id}/problems`),
  addAssignmentProblem: (id: string, assetProblemId: number, label?: string) => http.post<Assignment>(`/api/assignments/${id}/problems/asset`, { assetProblemId, label }),
  /** 作业/考试内新建题目（对齐比赛 createContestProblem，返回新题 id） */
  createAssignmentProblem: (id: string, payload: Record<string, unknown>) => http.post<string>(`/api/assignments/${id}/problems`, payload),
  removeAssignmentProblem: (id: string, problemId: string) => http.delete<Assignment>(`/api/assignments/${id}/problems/${problemId}`),
  /** 编辑作业/考试题目引用（题号 label / 别名 aliasTitle / 可见性 released） */
  updateAssignmentProblem: (id: string, problemId: string, patch: Record<string, unknown>) =>
    http.patch<Assignment>(`/api/assignments/${id}/problems/${problemId}`, patch),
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
  /** 他人公开统计（仅公开刷题口径，查看他人主页用） */
  getUserStats: (id: number) => http.get<UserStats>(`/api/users/${id}/stats`),
  getUserActivityHeatmap: (id: number) => http.get<UserActivityPoint[]>(`/api/users/${id}/activity-heatmap`),
  getUserTopicMastery: (id: number) => http.get<UserTopicMastery[]>(`/api/users/${id}/topic-mastery`),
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
  createUser: (payload: Partial<User> & { password?: string }) => http.post<User>('/api/users', payload),
  updateUser: (targetId: string, patch: Partial<User>) => http.patch<User>(`/api/users/${targetId}`, patch),
  /** 本人更新资料（个人中心：姓名/学号/班级/头像；邮箱修改走 requestEmailChange 邮件确认流程） */
  updateMe: (patch: Partial<Pick<User, 'realName' | 'className' | 'department' | 'studentNo' | 'avatarUrl'>>) => http.patch<User>('/api/users/me', patch),
  /** 发起改邮箱（需登录）：向新邮箱发确认邮件，sent=是否真正发出 */
  requestEmailChange: (newEmail: string) => http.post<{ sent: boolean }>('/api/users/me/email', { newEmail }),
  /** 确认改邮箱（匿名）：一次性 token，成功后新邮箱生效 */
  confirmEmailChange: (token: string) => http.post<boolean>('/api/users/me/email/confirm', { token }),
  /** 当前待确认新邮箱（需登录）：profile 页展示"待验证"状态；无申请返回 null */
  pendingEmailChange: () => http.get<{ pendingEmail: string | null }>('/api/users/me/email-change'),
  disableUser: (targetId: string, disabled: boolean) => http.post<User>(`/api/users/${targetId}/disable`, { disabled }),
  /** 管理员激活账号：inactive（注册未激活）/ pending（待审核）→ active */
  activateUser: (targetId: string) => http.post<User>(`/api/users/${targetId}/activate`),
  assignRole: (targetId: string, roles: Role[]) => http.post<User>(`/api/users/${targetId}/roles`, { roles }),
  resetUserPassword: (targetId: string) => http.post<{ id: string; username: string; password: string }>(`/api/users/${targetId}/reset-password`),
  importUsers: (payload: { users: UserImportItem[] } | { names: string[] }) =>
    http.post<ImportResult>('/api/users/import', payload),

  // ── 系统设置（06 系统管理，仅超管） ──
  /** 站点公开信息（匿名）：登录页/菜单栏品牌、备案版权、维护模式 */
  publicSite: () => http.get<PublicSiteInfo>('/api/system/public'),
  /** 支持的编程语言目录（匿名）：前端下拉/语法高亮/文件后缀的唯一来源，最终对齐判题机 */
  languages: () => http.get<LanguageOption[]>('/api/languages'),
  systemData: () => http.get<SystemData>('/api/system/config'),
  saveSystemConfig: (patch: Partial<SystemConfigGroup>) => http.patch<SystemData>('/api/system/config', patch),
  /** 评测机聚合状态（15s 轮询）：节点健康 + 队列深度 + 待判提交 */
  judgeNodes: () => http.get<JudgeNodesData>('/api/system/judge-nodes'),
  testJudgeNode: (id: string) => http.post<{ ok: boolean; latencyMs?: number; message?: string; health?: Record<string, unknown> }>(`/api/system/judge-nodes/${id}/test`),
  /** 用当前配置发送测试邮件（正文带 siteUrl 链接自检） */
  testMail: (to: string) => http.post<{ ok: boolean; message: string }>('/api/system/mail/test', { to }),
  clearJudgeQueue: () => http.post<{ cleared: number }>('/api/system/queue/clear', { confirm: true }),
  resetRatings: () => http.post<{ affected: number }>('/api/system/rating/reset', { confirm: true }),
  auditLogs: (query: { action?: string; pageNo?: number; pageSize?: number } = {}) =>
    http.get<AuditLogPage>('/api/system/audit-logs', query),
  // ── 忘记密码（匿名白名单） ──
  forgotPassword: (account: string) => http.post<{ sent: boolean }>('/api/auth/forgot-password', { account }),
  resetPassword: (token: string, password: string) => http.post<boolean>('/api/auth/reset-password', { token, password }),
  // ── 注册 / 激活 / 修改密码 ──
  register: (payload: { username: string; email: string; password: string; captchaVerification: string }) =>
    http.post<{ activation: 'none' | 'email' | 'manual' }>('/api/auth/register', payload),
  activate: (token: string) => http.post<boolean>('/api/auth/activate', { token }),
  changePassword: (oldPassword: string, newPassword: string) =>
    http.post<boolean>('/api/auth/change-password', { oldPassword, newPassword }),
  /** 排行榜：scope=course|weekly|monthly|total|rating（仅学生上榜，分页）；weekly/monthly/total 可 sort=rating|solved */
  getRanking: (query: { scope?: string; sort?: string; pageNo?: number; pageSize?: number } = {}) =>
    http.get<import('../types').RankingBoard>('/api/ranking', query),
  getUserRatingRecords: (userId: string) => http.get<import('../types').RatingRecord[]>(`/api/users/${userId}/rating-records`),
  /** 收藏（problem | course | contest） */
  favorite: (type: import('../types').FavoriteTargetType, targetId: string) => http.put<boolean>(`/api/favorites/${type}/${targetId}`),
  unfavorite: (type: import('../types').FavoriteTargetType, targetId: string) => http.delete<boolean>(`/api/favorites/${type}/${targetId}`),
  listFavorites: (type: import('../types').FavoriteTargetType, query: { pageNo?: number; pageSize?: number } = {}) =>
    http.get<import('../types').FavoritePageResult>(`/api/favorites`, { type, ...query }),
  /** 我的收藏计数（problem/course/contest 三种类型一次返回，tab 角标用） */
  favoriteCounts: () => http.get<{ problem: number; course: number; contest: number; practice: number; practice_collection: number }>('/api/favorites/counts'),
  // ── 活动报名(独立业务,与比赛参赛解耦) ──
  listActivityBanners: () => http.get<import('../types').ActivityListItem[]>('/api/activities/banners'),
  /** 管理端活动列表(草稿/已发布/已关闭,带状态计数) */
  listActivityAdmin: (query: { status?: string; keyword?: string; pageNo?: number; pageSize?: number } = {}) =>
    http.get<PageResult<import('../types').ActivityListItem>>('/api/admin/activities', query),
  /** 管理端活动详情(含口令等机密字段,供编辑页回显) */
  getActivityAdmin: (id: string) => http.get<import('../types').Activity>('/api/admin/activities/' + id),
  listActivities: (query: import('../types').ActivityListQuery = {}) =>
    http.get<PageResult<import('../types').ActivityListItem>>('/api/activities', query),
  getActivity: (id: string) => http.get<import('../types').Activity>(`/api/activities/${id}`),
  createActivity: (payload: import('../types').ActivityPersistPayload) => http.post<import('../types').Activity>('/api/admin/activities', payload),
  updateActivity: (id: string, payload: Partial<import('../types').ActivityPersistPayload>) => http.patch<import('../types').Activity>(`/api/admin/activities/${id}`, payload),
  deleteActivity: (id: string) => http.delete<boolean>(`/api/admin/activities/${id}`),
  publishActivity: (id: string) => http.post<import('../types').Activity>(`/api/admin/activities/${id}/publish`),
  closeActivity: (id: string) => http.post<import('../types').Activity>(`/api/admin/activities/${id}/close`),
  listActivityRegistrations: (id: string, query: { status?: string; keyword?: string; pageNo?: number; pageSize?: number } = {}) =>
    http.get<PageResult<import('../types').ActivityRegistration>>(`/api/admin/activities/${id}/registrations`, query),
  reviewActivityRegistration: (registrationId: string, status: 'approved' | 'rejected') =>
    http.post<import('../types').ActivityRegistration>(`/api/admin/activities/registrations/${registrationId}/review`, { status }),
  registerActivity: (id: string, payload: { teamName?: string; password?: string; formData?: Record<string, unknown>; teamFormData?: Record<string, unknown>; members?: Array<Record<string, unknown>> }) =>
    http.post<import('../types').ActivityRegistration>(`/api/activities/${id}/register`, payload),
  cancelActivityRegistration: (id: string) => http.delete<boolean>(`/api/activities/${id}/register`),
};
