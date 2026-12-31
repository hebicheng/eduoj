import { isUnavailable } from '../../../shared/api/http';
import { RequestFailure } from '../../../shared/components/RequestFailure';
import { useListRequest } from '../../../shared/hooks/useListRequest';
import { ListPlaceholder } from '../../../shared/components/ListPlaceholder';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { AppLink } from '../../../shared/ui/AppLink';
import { contestIsFrozen } from '../components/contestManageCells';
import {
  Balloon,
  BarChart3,
  Calendar,
  Clock,
  History,
  ListChecks,
  Lock,
  Megaphone,
  MessageSquareText,
  Minimize2,
  Play,
  ScrollText,
  Timer,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../shared/api';
import { navigate, profileHref } from '../../../shared/lib/router';
import { normalizeProblemIdLike } from '../../../shared/lib/problemIdentity';
import { Button, EmptyState, Modal } from '../../../shared/ui';
import type { Contest, ContestAnnouncement, ContestBalloonConfig, ContestClarification, ContestProblemListItem, ContestRollboard, Submission, User } from '../../../shared/types';
import { contestProblemHref, formatCountdown, formatContestPeriod } from '../utils/contest';
import { mapProblemStats, mapStandingBoard } from '../utils/standings';
import type { ContestStandingBoard } from '../../../shared/types';
import { AnnouncementsTab } from './components/AnnouncementsTab';
import { ClarificationsTab } from './components/ClarificationsTab';
import { ContestToolsTab } from './components/ContestToolsTab';
import { OverviewTab } from './components/OverviewTab';
import { ProblemsTab } from './components/ProblemsTab';
import { RollingBoard } from './components/RollingBoard';
import { StandingTab } from './components/StandingTab';
import { SubmissionsTab } from './components/SubmissionsTab';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;
type Tab = 'overview' | 'problems' | 'standing' | 'submissions' | 'announcements' | 'clarifications' | 'proctor' | 'tools';
type SubmissionQuery = { pageNo: number; pageSize: number; problemId?: string; verdict?: string; keyword?: string; scope?: 'official' | 'admin_test' | 'virtual' };

const EXAM_EVENT_COPY: Record<string, { title: string; description: string; risk?: boolean }> = {
  entered: { title: '进入考试', description: '考生确认进入考试工作台。' },
  reentered: { title: '重新进入', description: '考生恢复已有考试会话。' },
  client_registered: { title: '客户端登记', description: '本场会话登记了一个浏览器客户端。' },
  concurrent_client_detected: { title: '多端同时在线', description: '检测到同一会话存在其他活跃浏览器客户端。', risk: true },
  network_changed: { title: '网络变化', description: '考试期间观测到的网络身份发生变化。', risk: true },
  client_changed: { title: '设备画像变化', description: '浏览器或操作系统信息发生变化。', risk: true },
  page_hidden: { title: '页面切入后台', description: '考试页面被切换到后台或隐藏。', risk: true },
  page_visible: { title: '页面恢复前台', description: '考试页面重新变为可见。' },
  window_blurred: { title: '窗口失焦', description: '浏览器焦点离开考试窗口。', risk: true },
  window_focused: { title: '窗口重新聚焦', description: '浏览器焦点回到考试窗口。' },
  paste_detected: { title: '检测到粘贴', description: '考试工作台中发生了粘贴操作。', risk: true },
  navigation_attempted: { title: '尝试离开页面', description: '考试工作台记录到导航/离开尝试。', risk: true },
  page_unloaded: { title: '页面卸载', description: '页面正在关闭或跳转离开。', risk: true },
  network_offline: { title: '网络断开', description: '浏览器报告网络连接已断开。', risk: true },
  network_online: { title: '网络恢复', description: '浏览器报告网络连接已恢复。' },
  handed_in: { title: '交卷', description: '考生主动交卷，会话已结束。' },
  auto_ended: { title: '考试自动结束', description: '比赛/考试时间结束，系统自动结束会话。' },
};

function examEventCopy(type: string) {
  return EXAM_EVENT_COPY[type] ?? { title: type, description: '考试工作台审计事件。' };
}

function examEventDetail(detail?: Record<string, unknown>) {
  if (!detail || !Object.keys(detail).length) return '';
  return Object.entries(detail).map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`).join('\n');
}

function tabFromLocation(): Tab {
  const requested = new URLSearchParams(window.location.search).get('tab');
  return requested === 'problems' || requested === 'standing' || requested === 'submissions' || requested === 'proctor'
    || requested === 'announcements' || requested === 'clarifications' || requested === 'tools'
    ? requested
    : 'overview';
}

function contestStatusBadge(status: Contest['status']) {
  switch (status) {
    case 'running':
      return <span className="badge live">进行中</span>;
    case 'waiting':
      return <span className="badge upcoming">未开始</span>;
    case 'ended':
      return <span className="badge ended">已结束</span>;
    case 'archived':
      return <span className="badge ghost">已归档</span>;
    default:
      return <span className="badge ghost">{status}</span>;
  }
}

export function ContestDetailPage({ user, contestId, courseId, toast, courseMode = false, scoresPublished = false, examAssignmentId }: {
  user: User; contestId: string; courseId?: string; toast: ToastFn;
  /** 课程语境（作业/考试复用比赛壳）：掩掉赛制/参赛人数/虚拟参赛等比赛化字段 */
  courseMode?: boolean;
  /** 成绩已发布（assignment graded）：考试模式下学生也可看排行榜（成绩单） */
  scoresPublished?: boolean;
  /** 课程考试模式下的 assignmentId：做题链接须用 assignmentId（course 路由/上下文约定） */
  examAssignmentId?: string;
}) {
  /** 课程考试：链接用 assignmentId；普通比赛：用 contestId */
  const problemHrefOf = (problemId: string) =>
    contestProblemHref(courseMode && examAssignmentId ? examAssignmentId : contestId, problemId, courseId);
  const [contest, setContest] = useState<Contest | null>(null);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [submissionQuery, setSubmissionQuery] = useState<SubmissionQuery>({ pageNo: 1, pageSize: 20, scope: 'official' });
  const submissionQueryRef = useRef(submissionQuery);
  const [submissionTotal, setSubmissionTotal] = useState(0);
  const [contestProblems, setContestProblems] = useState<ContestProblemListItem[]>([]);
  const contestRef = useRef(contest);
  useEffect(() => { contestRef.current = contest; }, [contest]);
  useEffect(() => { submissionQueryRef.current = submissionQuery; }, [submissionQuery]);
  const [tab, setTab] = useState<Tab>(tabFromLocation);
  const tabRef = useRef(tab);
  const phaseRef = useRef<Contest['status'] | null>(null);
  useEffect(() => { tabRef.current = tab; }, [tab]);
  const [now, setNow] = useState(() => Date.now());
  const [pageFull, setPageFull] = useState(false);

  const [announcements, setAnnouncements] = useState<ContestAnnouncement[]>([]);
  const [clarifications, setClarifications] = useState<ContestClarification[]>([]);
  /** 无权访问或不存在时停止轮询。 */
  const unavailableRef = useRef(false);
  /** ACM 气球配置（独立接口；驱动榜单题头颜色） */
  const [balloonConfig, setBalloonConfig] = useState<ContestBalloonConfig | null>(null);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [virtualConfirmOpen, setVirtualConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingEnter, setPendingEnter] = useState(false);
  const [examEntryProblemId, setExamEntryProblemId] = useState<string | null>(null);
  const [lastBoard, setStandingBoard] = useState<ContestStandingBoard | null>(null);
  const standingsRequest = useListRequest();
  const standingLoading = standingsRequest.loading;
  const standingBoard = standingsRequest.failed ? null : lastBoard;
  /** 榜单视角：all 全部（正式+虚拟）/ official 正式 / virtual 虚拟（虚拟行默认排正式后，筛选只是展示隔离） */
  const [standingView, setStandingView] = useState<'all' | 'official' | 'virtual'>('all');
  const [rollboardOpen, setRollboardOpen] = useState(false);
  const [rollboardData, setRollboardData] = useState<ContestRollboard | null>(null);
  const [rollboardLoading, setRollboardLoading] = useState(false);
  const proctor = useListRequest(true);
  const events = useListRequest();
  const [proctorRows, setProctorRows] = useState<Array<Record<string, unknown>>>([]);
  const [proctorSummary, setProctorSummary] = useState<Record<string, number>>({});
  const [proctorCandidateId, setProctorCandidateId] = useState<string | null>(null);
  const [proctorEvents, setProctorEvents] = useState<Array<{ id: string; type: string; problemId?: string | null; problemLabel?: string | null; receivedAt?: string; detail?: Record<string, unknown> }>>([]);
  const effectiveAccessRef = useRef<Contest['access'] | undefined>(undefined);

  // 已发起虚拟参赛的用户进入详情页，默认切到虚拟视角（虚拟参赛者看自己的虚拟成绩）。
  // 注意：必须放在组件顶部 hooks 区（`if (!contest) return` 提前返回之前），否则 hook 数量随
  // 加载状态变化触发 "Rendered more hooks than during the previous render"。
  useEffect(() => {
    if (contest?.access?.virtualParticipant) setStandingView('virtual');
  }, [contest?.access?.virtualParticipant]);

  const submissionRequest = useListRequest();
  const announcementRequest = useListRequest(true);
  const clarificationRequest = useListRequest(true);
  const problemRequest = useListRequest(true);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);

  // 刷新提交记录(供轮询调用)
  const refreshSubmissions = useCallback((query = submissionQueryRef.current) => {
    const target = contestRef.current;
    if (!target) return;
    const eff = effectiveAccessRef.current;
    const canLoadSubs = Boolean(eff?.canViewContent);
    if (!canLoadSubs) {
      setSubmissions([]);
      setSubmissionTotal(0);
      return;
    }
    submissionRequest.run(() => api.listContestSubmissions(contestId, query), (page) => {
        setSubmissions(page.items);
        setSubmissionTotal(page.total);
        setSubmissionQuery((current) => ({ ...current, pageNo: page.pageNo, pageSize: page.pageSize }));
    });
  }, [contestId]);
  const refreshAnnouncements = useCallback(() => {
    if (contestRef.current?.access?.canViewContent) announcementRequest.run(() => api.listContestAnnouncements(contestId), setAnnouncements);
  }, [contestId]);
  const refreshClarifications = useCallback(() => {
    // 只在实际可用时调用：考试模式（考生不可答疑，后端 403）与「开启答疑区」开关关闭（后端拒绝）都不发请求
    const c = contestRef.current;
    if (c?.access?.canViewContent && !c.examMode && c.competitive?.interaction?.clarificationEnabled !== false) {
      clarificationRequest.run(() => api.listContestClarifications(contestId), setClarifications);
    }
  }, [contestId]);
  const refreshContest = useCallback(() => {
    // 已确认无法访问：停止继续拉取（轮询/阶段切换都会经过这里）
    if (unavailableRef.current) return Promise.resolve(undefined);
    return api.getContest(contestId).then((target) => {
      setContest(target);
      return target;
    }).catch(error => {
      if (isUnavailable(error)) {
        unavailableRef.current = true;
        setContest(null);
        setLoadError(error);
      }
      return undefined;
    });
  }, [contestId]);
  const refreshContestProblems = useCallback(() => {
    if (contestRef.current?.access?.canViewContent) problemRequest.run(() => api.listContestProblems(contestId), setContestProblems);
  }, [contestId]);

  // ACM 气球配置（独立接口）：驱动榜单题头颜色；无权限/未参赛时静默不展示
  const loadBalloonConfig = useCallback(() => {
    if (!contestRef.current?.access?.canViewContent) {
      setBalloonConfig(null);
      return;
    }
    api.getContestBalloonConfig(contestId)
      .then(setBalloonConfig)
      .catch(() => setBalloonConfig(null));
  }, [contestId]);

  const loadStandings = useCallback(() => {
    if (!contestRef.current?.access?.canViewContent) {
      setStandingBoard(null);
      return;
    }
    standingsRequest.run(() => api.getContestStandings(contestId, { includeVirtual: standingView !== 'official' }), setStandingBoard);
  }, [contestId, standingView, standingsRequest.run]);

  // 打开全屏滚榜：拉取滚榜数据（封榜时刻榜单 + 封榜后提交聚合）
  const openRollboard = useCallback(() => {
    setRollboardLoading(true);
    api.getContestRollboard(contestId)
      .then((data) => {
        setRollboardData(data);
        setRollboardOpen(true);
      })
      .catch((error) => toast('error', error instanceof Error ? error.message : '滚榜数据加载失败'))
      .finally(() => setRollboardLoading(false));
  }, [contestId, toast]);

  useEffect(() => {
    if (tab !== 'proctor' || !contest?.examMode || !effectiveAccessRef.current?.canManage) return;
    const refresh = () => proctor.run(() => api.getContestExamProctor(contestId), data => {
      setProctorRows(data.rows);
      setProctorSummary((data.summary as Record<string, number> | undefined) ?? {});
    });
    refresh();
    const timer = window.setInterval(refresh, 5_000);
    return () => window.clearInterval(timer);
  }, [contest?.examMode, contestId, tab]);

  useEffect(() => {
    if (!proctorCandidateId) { setProctorEvents([]); return; }
    events.run(() => api.getContestExamProctorEvents(contestId, proctorCandidateId), setProctorEvents);
  }, [contestId, proctorCandidateId]);

  useEffect(() => {
    unavailableRef.current = false;
    setLoadError(null);
    api.getContest(contestId).then((target) => {
      setContest(target);
      // 比赛不可虚拟参赛时，视角不应停留在虚拟 tab（无数据可看），重置为正式视角；可虚拟时保留用户选择
      if (!target.access?.canJoinVirtual) setStandingView('official');
    }).catch((e) => {
      unavailableRef.current = isUnavailable(e);
      setLoadError(e);
    });
  }, [contestId, attempt]);

  useEffect(() => {
    if (!contest?.access?.canViewContent) {
      setAnnouncements([]);
      setClarifications([]);
      setSubmissions([]);
      setSubmissionTotal(0);
      setStandingBoard(null);
      return;
    }
    refreshAnnouncements();
    refreshClarifications();
    if (tab === 'standing') loadStandings();
    if (tab === 'submissions') refreshSubmissions();
  }, [contest?.access?.canViewContent, tab, loadStandings, refreshAnnouncements, refreshClarifications, refreshSubmissions]);

  // 题目列表：可看内容即加载（不依赖当前 tab），保证首次进入总览/题目 tab 时题目数不为 0；
  // 题目 tab 内的定时刷新由下方 20s 轮询负责，切 tab 到题目时 activateTab 也会主动刷新。
  useEffect(() => {
    if (contest?.access?.canViewContent) {
      refreshContestProblems();
      void loadBalloonConfig();
    }
  }, [contest?.access?.canViewContent, loadBalloonConfig, refreshContestProblems]);

  // 倒计时实时更新:每秒 tick 一次触发重渲染
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // 公告、答疑始终轮询以维护角标；其余数据仅在对应 Tab 可见时轮询。
  useEffect(() => {
    const refreshVisibleData = () => {
      if (unavailableRef.current) return;
      refreshContest();
      refreshAnnouncements();
      refreshClarifications();
      if (tabRef.current === 'problems') refreshContestProblems();
      if (tabRef.current === 'standing') loadStandings();
      if (tabRef.current === 'submissions') refreshSubmissions();
    };
    // 首次加载由 getContest 和 access 变化的 effect 负责，轮询不重复发起首屏请求。
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      refreshVisibleData();
    }, 20_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshVisibleData();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadStandings, refreshAnnouncements, refreshClarifications, refreshContest, refreshContestProblems, refreshSubmissions]);

  const activateTab = (nextTab: Tab) => {
    const examMode = Boolean(contest?.examMode);
    const canManage = Boolean(effectiveAccessRef.current?.canManage);
    const frozen = Boolean(contest?.competitive?.freeze?.active);
    // 考试模式：提交记录/监考仅管理员；排行榜在「成绩发布 或 未封榜」时可看（封榜=不放榜给考生）
    if (examMode && !canManage && nextTab === 'standing' && !scoresPublished && frozen) {
      nextTab = 'overview';
    }
    if (examMode && !canManage && (nextTab === 'submissions' || nextTab === 'proctor')) {
      nextTab = 'overview';
    }
    // 考试模式：答疑对考生不可用（后端 denyExamCandidateResource），URL 直连也拦回总览；公告始终可看
    if (examMode && !canManage && nextTab === 'clarifications') {
      nextTab = 'overview';
    }
    setTab(nextTab);
    if (nextTab === 'overview') refreshContest();
    if (nextTab === 'problems') refreshContestProblems();
    if (nextTab === 'standing') loadStandings();
    if (nextTab === 'submissions') refreshSubmissions();
    if (nextTab === 'announcements') refreshAnnouncements();
    if (nextTab === 'clarifications') refreshClarifications();
  };

  // 本地算 status + effectiveAccess:确保倒计时归零时立刻切换状态和可见性,无需等后端或刷新
  const { status, effectiveAccess } = useMemo(() => {
    // 先算 status
    let status: Contest['status'];
    if (!contest) {
      status = 'waiting';
    } else if (contest.status === 'archived') {
      status = 'archived';
    } else {
      const startMs = new Date(contest.startAt).getTime();
      const endMs = new Date(contest.endAt).getTime();
      if (Number.isFinite(startMs) && now < startMs) status = 'waiting';
      else if (Number.isFinite(endMs) && now >= endMs) status = 'ended';
      else status = 'running';
    }
    // 再算 effectiveAccess
    const orig = contest?.access;
    let effectiveAccess: Contest['access'] | undefined;
    if (!orig) {
      effectiveAccess = orig;
    } else if (status === 'waiting' && !orig.canManage) {
      effectiveAccess = { ...orig, canViewProblems: false, canSubmit: false, reason: orig.reason || '比赛尚未开始' };
    } else {
      effectiveAccess = orig;
    }
    effectiveAccessRef.current = effectiveAccess;
    return { status, effectiveAccess };
  }, [contest, now]);

  // 考试模式：非管理员从 URL 落到 答疑/提交/监考 一律回总览；公告始终可看；
  // 排行榜在「成绩发布 或 未封榜」时允许（封榜=不放榜给考生，与后端门禁一致）
  useEffect(() => {
    if (!contest?.examMode || effectiveAccess?.canManage) return;
    const frozen = Boolean(contest?.competitive?.freeze?.active);
    if (tab === 'standing' && (scoresPublished || !frozen)) return;
    if (tab === 'standing' || tab === 'submissions' || tab === 'proctor' || tab === 'clarifications') {
      setTab('overview');
    }
  }, [contest?.examMode, effectiveAccess?.canManage, scoresPublished, tab, contest?.competitive?.freeze?.active]);


  // 倒计时跨越开始/结束边界时，立即从后端重取权威 access，不能等待下一轮轮询。
  useEffect(() => {
    // 首次用服务端阶段作基准，跳过尚无数据时占位的 waiting。
    if (!contest) return;
    const previousPhase = phaseRef.current ?? contest.status;
    phaseRef.current = status;
    if (previousPhase === status) return;
    void refreshContest().then(() => {
      if (tabRef.current === 'problems') refreshContestProblems();
      if (tabRef.current === 'standing') loadStandings();
      if (tabRef.current === 'submissions') refreshSubmissions();
      if (tabRef.current === 'announcements') refreshAnnouncements();
      if (tabRef.current === 'clarifications') refreshClarifications();
    });
  }, [contest, loadStandings, refreshAnnouncements, refreshClarifications, refreshContest, refreshContestProblems, refreshSubmissions, status]);

  if (loadError) return <RequestFailure resource={courseMode ? '考试' : '比赛'} error={loadError}
    retry={() => setAttempt(v => v + 1)} backHref={courseMode ? `/course/${courseId}` : '/contests'}
    backLabel={courseMode ? '返回课程' : '返回比赛列表'} />;
  if (!contest) return <Skeleton layout="detail" label="正在加载比赛" />;

  const probs = problemRequest.failed ? [] : contestProblems;
  const probLabels = probs.map((item) => item.label);
  const probLabelMap = Object.fromEntries(probs.map((item) => [normalizeProblemIdLike(item.problemId), item.label]));
  const probIdByLabel = Object.fromEntries(probs.map((item) => [item.label, normalizeProblemIdLike(item.problemId)]));
  // 虚拟会话：由后端 access 返回的虚拟窗口判定（virtualParticipant + 起止时间）
  const virtualStartMs = effectiveAccess?.virtualStartAt ? new Date(effectiveAccess.virtualStartAt).getTime() : 0;
  const virtualEndMs = effectiveAccess?.virtualEndAt ? new Date(effectiveAccess.virtualEndAt).getTime() : 0;
  const isVirtualSession = Boolean(effectiveAccess?.virtualParticipant && virtualStartMs && virtualEndMs && now >= virtualStartMs);
  const countdownTarget = isVirtualSession && virtualEndMs
    ? virtualEndMs
    : status === 'waiting'
      ? new Date(contest.startAt).getTime()
      : status === 'running'
        ? new Date(contest.endAt).getTime()
        : 0;
  const contestStartMs = new Date(contest.startAt).getTime();
  const contestEndMs = new Date(contest.endAt).getTime();
  const contestDurationMs = Math.max(1, contestEndMs - contestStartMs);
  const remainingProgress = status === 'running'
    ? Math.max(0, Math.min(1, (contestEndMs - now) / contestDurationMs))
    : status === 'waiting'
      ? 1
      : 0;
  const ringDashOffset = 100 * (1 - remainingProgress);
  const cd = formatCountdown(Math.max(0, countdownTarget - now));
  const countdownLabel = isVirtualSession && virtualEndMs
    ? (now < virtualEndMs ? '虚拟剩余' : '虚拟已结束')
    : status === 'waiting'
      ? '距开始剩余'
      : status === 'running'
        ? '距结束剩余'
        : '比赛状态';
  const frozen = contestIsFrozen(contest);
  // 滚榜入口条件：管理员 + 比赛已结束 + ACM 赛制 + 已封榜（有冻结快照可揭示）
  const canRoll = Boolean(effectiveAccess?.canManage)
    && status === 'ended'
    && (contest.format === 'ACM' || standingBoard?.format === 'ACM')
    && frozen;
  // 后端 standings.me 恒为 null（me 由前端按行标记识别），从 rows 里找自己的行；
  // 已发起虚拟参赛时优先匹配虚拟行（正式+虚拟双行并存时，展示虚拟成绩）
  const boardMe = standingBoard?.rows?.find((row) => row.me && row.virtual)
    ?? standingBoard?.rows?.find((row) => row.me)
    ?? null;
  const myRank = boardMe?.rank ?? null;
  const mySolved = boardMe?.solved ?? 0;
  const myPenalty = contest.format === 'OI' ? (boardMe?.totalScore ?? 0) : (boardMe?.penalty ?? 0);
  const needsPassword = contest.visibility === 'password' || Boolean(contest.passwordRequired);
  const contentLocked = !effectiveAccess?.canViewContent;
  // 课程考试（courseMode）不显示参赛按钮：权限只看是否加入课程
  const showEnterAction = !courseMode && Boolean(user && effectiveAccess?.canEnter && !effectiveAccess?.hasEntered && !effectiveAccess?.canManage);
  const showLockedInternalTab = contentLocked && tab !== 'overview';

  const runVirtualAction = async (pwd?: string) => {
    setBusy(true);
    try {
      const body = pwd ? { password: pwd } : {};
      const saved = await api.joinVirtualContest(contest.id, body);
      setContest(saved);
      setStandingView('virtual');
      toast('success', '已创建虚拟参赛');
      setPwdOpen(false);
      setPassword('');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // 已发起虚拟参赛的用户进入详情页，默认开启「含虚拟」榜单视角（虚拟参赛者看自己的虚拟成绩）
  // effect 已移至组件顶部 hooks 区（避免提前 return 导致的 hook 数量不一致）

  const startVirtualAction = () => {
    if (needsPassword) {
      setPwdOpen(true);
      return;
    }
    setVirtualConfirmOpen(true);
  };

  const standings = mapStandingBoard(standingBoard, probs.map((item) => ({ label: item.label, problemId: item.problemId })));
  // 榜单视角过滤：official 只显示正式行、virtual 只显示虚拟行、all 全部。数据本身正式/虚拟隔离，筛选不影响成绩。
  const displayedStandings = standingView === 'official'
    ? standings.filter((row) => !row.virtual)
    : standingView === 'virtual'
      ? standings.filter((row) => row.virtual)
      : standings;
  // 一血/AC 人数复用后端 problemStats，避免前端 O(rows×problems) 重算
  const problemStats = mapProblemStats(standingBoard, probs.map((item) => ({ label: item.label, problemId: item.problemId })));
  const firstBy = problemStats.map((s) => s.firstRowIndex);
  const solveCount = (i: number) => problemStats[i]?.solvedCount ?? 0;
  // 榜单题头气球颜色（ACM 配置）：来自独立接口 balloon-config，与榜单数据解耦
  const balloonColors: Record<string, string> = balloonConfig?.colors ?? {};
  const showOnBoard = Boolean(balloonConfig?.showOnBoard);
  return (
    <div className={pageFull ? 'contest-fs' : undefined}>
      {pageFull ? (
        <div className="contest-fs-bar">
          <Trophy style={{ width: 18, height: 18, color: 'var(--brand)' }} />
          <b className="contest-fs-name">{contest.title}</b>
          {contestStatusBadge(status)}
          <span className="muted t-sm">{formatContestPeriod(contest.startAt, contest.endAt)}</span>
          <span className="cd-pill cd-pill-inline">
            <Timer style={{ width: 13, height: 13, verticalAlign: -2 }} />
            {' '}
            {status === 'waiting' || status === 'running' || isVirtualSession ? cd : '已结束'}
          </span>
          <span className="grow" />
          <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setPageFull(false)} title="退出全屏">
            <Minimize2 style={{ width: 15, height: 15 }} />
          </button>
        </div>
      ) : null}

      <div className="contest-body-wrap">
        <div className={pageFull ? 'card card-pad contest-head contest-head-hidden' : 'card card-pad contest-head'}>
          <div className="chead">
            <span className="cmark"><Trophy /></span>
            <div className="chead-text" style={{ flex: 1, minWidth: 0 }}>
              <div className="flex items-center gap-8 wrap">
                <h2>{contest.title}</h2>
                {contest.examMode ? <span className="badge exam">考试</span> : null}
                {contestStatusBadge(status)}
              </div>
              <div className="sub">
                {!courseMode ? (
                  <>
                    <span className="m"><Trophy />{contest.format} 赛制</span>
                    <span className="dot-sep" />
                    <span className="m"><Users />参赛 <b className="tabnum">{contest.participants}</b> 人</span>
                    <span className="dot-sep" />
                  </>
                ) : null}
                <span className="m"><ListChecks />{contest.problemCount ?? probs.length} 题</span>
                <span className="dot-sep" />
                <span className="m"><Calendar />{formatContestPeriod(contest.startAt, contest.endAt)}</span>
              </div>
            </div>
            <div className="cd-pill">
              {status === 'running' ? (
                <svg className="ring" viewBox="0 0 36 36" role="img" aria-label={`${Math.round(remainingProgress * 100)}% 比赛时间剩余`}>
                  <circle cx="18" cy="18" r="15.9" fill="none" stroke="rgba(90,95,224,.18)" strokeWidth="3.4" />
                  <circle cx="18" cy="18" r="15.9" fill="none" stroke="#5a5fe0" strokeWidth="3.4" strokeDasharray="100" strokeDashoffset={ringDashOffset} strokeLinecap="round" transform="rotate(-90 18 18)" className="contest-countdown-ring" />
                </svg>
              ) : null}
              <div>
                <div className="lbl"><Timer style={{ width: 13, height: 13, verticalAlign: -1 }} /> {countdownLabel}</div>
                <div className="cd">{status === 'waiting' || status === 'running' || isVirtualSession ? cd : '已结束'}</div>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-8 wrap mt-12">
            {!courseMode && contest.access?.canJoinVirtual ? (
              <Button className="btn-ghost btn-sm" icon={<History />} disabled={busy} onClick={startVirtualAction}>
                {contest.access?.virtualParticipant ? '重新虚拟参赛' : '虚拟参赛'}
              </Button>
            ) : null}
            {effectiveAccess?.reason && !effectiveAccess?.canViewProblems ? <span className="muted t-sm">{effectiveAccess.reason}</span> : null}
            {status === 'waiting' && !effectiveAccess?.canSubmit ? (
              <span className="muted t-sm">比赛开始前可查看信息,开始后自动开放提交。</span>
            ) : null}
          </div>
        </div>

        {pageFull ? null : (
          <div className="tabs mt-20">
            <button className={tab === 'overview' ? 'active' : ''} onClick={() => activateTab('overview')}><BarChart3 />总览</button>
            <button className={tab === 'problems' ? 'active' : ''} onClick={() => activateTab('problems')}><ListChecks />题目</button>
            {(!contest.examMode || effectiveAccess?.canManage || scoresPublished || (contest.examMode && !contest.competitive?.freeze?.active)) ? <button className={tab === 'standing' ? 'active' : ''} onClick={() => activateTab('standing')}><Trophy />排行榜</button> : null}
            {(!contest.examMode || effectiveAccess?.canManage) ? <button className={tab === 'submissions' ? 'active' : ''} onClick={() => activateTab('submissions')}><History />提交记录</button> : null}
            <button className={tab === 'announcements' ? 'active' : ''} onClick={() => activateTab('announcements')}>
              <Megaphone />公告{!announcementRequest.failed && announcements.length ? ` · ${announcements.length}` : ''}
            </button>
            {!contest.examMode ? <button className={tab === 'clarifications' ? 'active' : ''} onClick={() => activateTab('clarifications')}>
              <MessageSquareText />答疑{!clarificationRequest.failed && clarifications.length ? ` · ${clarifications.length}` : ''}
            </button> : null}
            {contest.examMode && effectiveAccess?.canManage ? <button className={tab === 'proctor' ? 'active' : ''} onClick={() => activateTab('proctor')}><Users />考试台</button> : null}
            {!contest.examMode && effectiveAccess?.canManage && contest.format === 'ACM' ? <button className={tab === 'tools' ? 'active' : ''} onClick={() => activateTab('tools')}><Balloon />工具</button> : null}
          </div>
        )}

        {tab === 'overview' ? (
          <OverviewTab
            contest={contest}
            action={showEnterAction ? (
              <Button
                className="btn-primary"
                disabled={busy}
                onClick={() => {
                  if (needsPassword) {
                    setPendingEnter(true);
                    setPwdOpen(true);
                    return;
                  }
                  setBusy(true);
                  api.enterContest(contest.id)
                    .then((saved) => {
                      setContest(saved);
                      toast('success', '已参加比赛');
                    })
                    .catch((error) => toast('error', error instanceof Error ? error.message : '参赛失败'))
                    .finally(() => setBusy(false));
                }}
              >
                <Play />{needsPassword ? '输入口令参赛' : '参加比赛'}
              </Button>
            ) : null}
          />
        ) : null}

        {showLockedInternalTab ? (
          <div className="mt-16">
            <EmptyState title="该区域需参赛后查看" detail="请先回到总览页参赛，验证通过后即可查看当前内容。" icon={<Lock />} />
          </div>
        ) : null}

        {!contentLocked && tab === 'problems' ? (
          status === 'waiting' && !effectiveAccess?.canManage ? (
            <EmptyState title="比赛尚未开始" detail="比赛题目将在比赛开始后开放。" icon={<Clock />} />
          ) : problemRequest.failed || (problemRequest.loading && !contestProblems.length) ? (
            <ListPlaceholder resource="题目列表" request={problemRequest} layout="table" />
          ) : (
            <ProblemsTab contest={contest} problems={probs} myRank={myRank} mySolved={mySolved} myPenalty={myPenalty} user={user} courseId={courseId} toast={toast} onContestChange={setContest} effectiveAccess={effectiveAccess} onOpenProblem={(problemId) => {
              if (contest.examMode && !effectiveAccess?.canManage) setExamEntryProblemId(problemId);
              else navigate(problemHrefOf(problemId));
            }} />
          )
        ) : null}

        {!contentLocked && tab === 'proctor' && contest.examMode && effectiveAccess?.canManage ? (
          proctor.failed || proctor.loading ? <ListPlaceholder resource="监考数据" request={proctor} layout="table" /> :
          <div className="mt-16 card card-pad">
            <div className="flex items-center justify-between wrap gap-8">
              <div>
                <h3>考试台</h3>
                <p className="muted t-sm">在线状态由心跳维护（约 15 秒一次，60 秒无心跳视为离线）。审计信号仅供人工复核，不会自动判定违规。</p>
              </div>
              <span className="muted t-sm">每 5 秒刷新 · 共 {proctorRows.length} 人</span>
            </div>
            <div className="exam-proctor-summary">
              <div className="exam-proctor-summary-card"><span>在线</span><b>{Number(proctorSummary.online ?? proctorRows.filter((row) => row.online || (!row.offline && row.presence !== 'ended')).length)}</b></div>
              <div className="exam-proctor-summary-card"><span>离线</span><b>{Number(proctorSummary.offline ?? proctorRows.filter((row) => row.presence === 'offline' || (row.offline && !row.handedIn)).length)}</b></div>
              <div className="exam-proctor-summary-card"><span>已交卷</span><b>{Number(proctorSummary.handedIn ?? proctorRows.filter((row) => Boolean(row.handedIn) || row.status === 'ended').length)}</b></div>
              <div className="exam-proctor-summary-card"><span>待复核</span><b>{Number(proctorSummary.needsReview ?? proctorRows.filter((row) => Number(row.riskEventCount ?? 0) > 0).length)}</b></div>
            </div>
            <div className="exam-proctor-grid">
              {proctorRows.map((row) => {
                const client = (row.client as Record<string, unknown> | undefined) ?? {};
                const candidate = (row.candidate as Record<string, unknown> | undefined) ?? {};
                const name = String(candidate.realName || candidate.username || row.userId);
                const identity = [candidate.studentNo, candidate.className].filter(Boolean).join(' · ');
                const riskCount = Number(row.riskEventCount ?? 0);
                const presence = String(row.presence || (row.handedIn || row.status === 'ended' ? 'ended' : row.offline ? 'offline' : 'online'));
                const stateLabel = presence === 'ended' ? '已交卷' : presence === 'offline' ? '离线' : '在线';
                const currentLabel = row.currentProblemLabel
                  ? String(row.currentProblemLabel)
                  : row.currentProblemId == null
                    ? '未打开'
                    : `P${String(row.currentProblemId)}`;
                return (
                  <button
                    key={String(row.userId)}
                    className={`exam-proctor-card ${presence === 'offline' ? 'offline' : ''} ${presence === 'ended' ? 'ended' : ''} ${riskCount ? 'risk' : ''}`}
                    onClick={() => setProctorCandidateId(String(row.userId))}
                  >
                    <div className="exam-proctor-card-top">
                      <span className="exam-proctor-avatar">{name.slice(0, 1).toUpperCase()}</span>
                    <div className="exam-proctor-name">
                      {profileHref(String(row.userId)) ? (
                        <AppLink className="exam-proctor-user" href={profileHref(String(row.userId))!}
                          onClick={event => event.stopPropagation()}>{name}</AppLink>
                      ) : <b>{name}</b>}
                      <span>{identity || String(candidate.username || `ID ${row.userId}`)}</span>
                    </div>
                      <span className={`exam-proctor-state ${presence}`}>{stateLabel}</span>
                    </div>
                    <div className="exam-proctor-card-meta">
                      <div><span>当前题目</span><b>{currentLabel}</b></div>
                      <div><span>最近心跳</span><b>{row.lastSeenAt == null ? '—' : new Date(String(row.lastSeenAt)).toLocaleTimeString('zh-CN', { hour12: false })}</b></div>
                      <div><span>客户端</span><b>{String(client.browser ?? '—')} · {String(client.os ?? '—')}</b></div>
                      <div><span>网络</span><b>{String(client.ip ?? '—')}</b></div>
                    </div>
                    <div className="exam-proctor-risk">
                      <span>审计事件 {String(row.eventCount ?? 0)}</span>
                      <b>{riskCount > 0 ? `${riskCount} 待复核` : '暂无风险'}</b>
                    </div>
                  </button>
                );
              })}
            </div>
            {!proctorRows.length ? <EmptyState title="暂无考生会话" detail="考生确认进入考试后会显示在这里。" icon={<Users />} /> : null}
          </div>
        ) : null}

        {!contentLocked && tab === 'tools' && !contest.examMode && effectiveAccess?.canManage && contest.format === 'ACM' ? (
          <ContestToolsTab contest={contest} problems={probs} toast={toast} onContestRefresh={() => {
            refreshContest();
            void loadBalloonConfig();
          }} />
        ) : null}

        {!contentLocked && tab === 'standing' && (!contest.examMode || effectiveAccess?.canManage || scoresPublished || (contest.examMode && !contest.competitive?.freeze?.active)) ? (
          status === 'waiting' && !effectiveAccess?.canManage ? (
            <EmptyState title="比赛尚未开始" detail="排行榜将在比赛开始后开放。" icon={<Clock />} />
          ) : standingsRequest.failed ? (
            <RequestFailure resource="排行榜" error={standingsRequest.error} retry={loadStandings} />
          ) : (
            <StandingTab
              contest={contest}
              probLabels={probLabels}
              standings={displayedStandings}
              frozen={frozen || Boolean(standingBoard?.frozen)}
              firstBy={firstBy}
              solveCount={solveCount}
              pageFull={pageFull}
              onToggleFull={() => setPageFull(true)}
              onRefresh={loadStandings}
              loading={standingLoading || !standingBoard}
              updatedAt={standingBoard?.updatedAt}
              format={standingBoard?.format || contest.format}
              view={standingView}
              onViewChange={setStandingView}
              canRoll={canRoll}
              onRoll={openRollboard}
              balloonColors={balloonColors}
              showOnBoard={showOnBoard}
              probIdByLabel={probIdByLabel}
            />
          )
        ) : null}

        {!contentLocked && tab === 'submissions' && (!contest.examMode || effectiveAccess?.canManage) ? (
          status === 'waiting' && !effectiveAccess?.canManage ? (
            <EmptyState title="比赛尚未开始" detail="正式提交记录将在比赛开始后开放。" icon={<Clock />} />
          ) : submissionRequest.failed || (submissionRequest.loading && !submissions.length) ? (
            <ListPlaceholder resource="提交记录" request={submissionRequest} layout="table" />
          ) : (
            <SubmissionsTab
              submissions={submissions}
              contestId={contest.id}
              courseId={courseId}
              probLabels={probLabelMap}
              total={submissionTotal}
              pageNo={submissionQuery.pageNo}
              pageSize={submissionQuery.pageSize}
              scope={submissionQuery.scope ?? 'official'}
              canManage={Boolean(effectiveAccess?.canManage)}
              frozen={contest.frozen}
              showVirtual={status === 'ended' && contest.allowVirtual !== false}
              onPageChange={(pageNo) => {
                const next = { ...submissionQueryRef.current, pageNo };
                setSubmissionQuery(next);
                refreshSubmissions(next);
              }}
              onFilterChange={(filters) => {
                const next = { ...submissionQueryRef.current, ...filters, pageNo: 1 };
                setSubmissionQuery(next);
                refreshSubmissions(next);
              }}
              onScopeChange={(scope) => {
                const next = { ...submissionQueryRef.current, scope, pageNo: 1 };
                setSubmissionQuery(next);
                refreshSubmissions(next);
              }}
            />
          )
        ) : null}

        {!contentLocked && tab === 'announcements' ? (
          announcementRequest.loading || announcementRequest.failed ? <ListPlaceholder resource="公告" request={announcementRequest} layout="list" /> :
          <AnnouncementsTab contest={contest} announcements={announcements} user={user} toast={toast} onChange={setAnnouncements} />
        ) : null}

        {!contentLocked && !contest.examMode && tab === 'clarifications' ? (
          contest.competitive?.interaction?.clarificationEnabled !== false && (clarificationRequest.loading || clarificationRequest.failed) ? (
            <ListPlaceholder resource="答疑" request={clarificationRequest} layout="list" />
          ) : <div style={{ marginTop: '16px' }}>
            <ClarificationsTab contest={contest} problemLabels={probLabels} items={clarifications} user={user} toast={toast} onChange={setClarifications} onPromoted={refreshAnnouncements} effectiveAccess={effectiveAccess} />
          </div>
        ) : null}
      </div>

      <Modal
        title={`考生 ${proctorCandidateId ?? ''} 的考试事件`}
        open={Boolean(proctorCandidateId)}
        onClose={() => setProctorCandidateId(null)}
        footer={<Button className="btn-ghost" onClick={() => setProctorCandidateId(null)}>关闭</Button>}
      >
        <div className="exam-event-timeline">
          {events.failed || events.loading ? <ListPlaceholder resource="考试事件" request={events} layout="list" /> : proctorEvents.map((event) => {
            const copy = examEventCopy(event.type);
            const detail = examEventDetail(event.detail);
            const problemHint = event.problemLabel || (event.problemId != null ? `P${event.problemId}` : '');
            return <div key={event.id} className={`exam-event ${copy.risk ? 'risk' : ''}`}><span className="exam-event-dot" /><div><div className="exam-event-head"><b>{copy.title}</b><time>{event.receivedAt ? new Date(event.receivedAt).toLocaleString('zh-CN', { hour12: false }) : '—'}</time></div><p className="exam-event-desc">{copy.description}{problemHint ? `（题目 ${problemHint}）` : ''}</p>{detail ? <pre className="exam-event-detail">{detail}</pre> : null}</div></div>;
          })}
          {!events.loading && !events.failed && !proctorEvents.length ? <EmptyState title="暂无事件" detail="该考生尚未产生可显示的审计事件。" icon={<ScrollText />} /> : null}
        </div>
      </Modal>

      <Modal
        title="确认进入考试"
        open={Boolean(examEntryProblemId)}
        onClose={() => { if (!busy) setExamEntryProblemId(null); }}
        footer={<><Button className="btn-ghost" disabled={busy} onClick={() => setExamEntryProblemId(null)}>取消</Button><Button className="btn-primary" disabled={busy} onClick={() => {
          if (!examEntryProblemId) return;
          const problemId = examEntryProblemId;
          const clientInstanceId = localStorage.getItem(`contest-exam-client:${contest.id}`) || crypto.randomUUID();
          localStorage.setItem(`contest-exam-client:${contest.id}`, clientInstanceId);
          setBusy(true);
          api.enterContestExam(contest.id, { clientInstanceId, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, language: navigator.language, screen: { width: window.screen.width, height: window.screen.height } })
            .then(() => navigate(problemHrefOf(problemId)))
            .catch((error) => toast('error', error instanceof Error ? error.message : '无法进入考试'))
            .finally(() => { setBusy(false); setExamEntryProblemId(null); });
        }}>确认进入考试</Button></>}
      >
        <p className="muted">进入后将进入考试工作台；页面切换、失焦、粘贴和异常退出会被记录。比赛结束前不提供返回比赛外壳的正常入口。</p>
      </Modal>

      <Modal
        title={effectiveAccess?.virtualParticipant ? '重新虚拟参赛' : '开始虚拟参赛'}
        open={virtualConfirmOpen}
        onClose={() => { if (!busy) setVirtualConfirmOpen(false); }}
        footer={(
          <>
            <Button className="btn-ghost btn-sm" disabled={busy} onClick={() => setVirtualConfirmOpen(false)}>取消</Button>
            <Button className="btn-primary btn-sm" disabled={busy} onClick={() => { setVirtualConfirmOpen(false); void runVirtualAction(); }}>{busy ? '提交中' : '开始'}</Button>
          </>
        )}
      >
        <p className="mb-8">开始后将立即进入虚拟参赛计时，总时长 <b>{Math.round(contestDurationMs / 60000)} 分钟</b>；期间离开页面计时不暂停。</p>
        {effectiveAccess?.virtualParticipant ? (
          <p className="muted">重新开始将覆盖上一次虚拟成绩（历史提交保留）。</p>
        ) : (
          <p className="muted">虚拟参赛可反复进行，成绩不计入 Rating，也不影响正式参赛记录。</p>
        )}
      </Modal>

      <Modal
        title="输入比赛口令"
        open={pwdOpen}
        onClose={() => { if (!busy) { setPwdOpen(false); setPassword(''); setPendingEnter(false); } }}
        footer={(
          <>
            <Button className="btn-ghost btn-sm" disabled={busy} onClick={() => { setPwdOpen(false); setPassword(''); setPendingEnter(false); }}>取消</Button>
            <Button className="btn-primary btn-sm" disabled={busy || !password.trim()} onClick={() => {
              const pwd = password.trim();
              setPwdOpen(false);
              setPassword('');
              if (pendingEnter) {
                setPendingEnter(false);
                setBusy(true);
                api.enterContest(contestId, { password: pwd })
                  .then((saved) => {
                    setContest(saved);
                    toast('success', '已验证口令并参加比赛');
                  })
                  .catch((error) => toast('error', error instanceof Error ? error.message : '比赛口令错误'))
                  .finally(() => setBusy(false));
              } else {
                void runVirtualAction(pwd);
              }
            }}>
              {busy ? '提交中' : pendingEnter ? '确认进入' : '开始虚拟赛'}
            </Button>
          </>
        )}
      >
        <p className="muted mb-12">该比赛需要口令验证。</p>
        <input className="input" type="password" value={password} placeholder="请输入比赛口令" onChange={(e) => setPassword(e.target.value)} />
      </Modal>

      {rollboardOpen && rollboardData ? (
        <RollingBoard
          contestTitle={contest.title}
          probLabels={probLabels}
          roll={rollboardData}
          onClose={() => setRollboardOpen(false)}
          balloonColors={balloonColors}
          showOnBoard={showOnBoard}
          probIdByLabel={probIdByLabel}
        />
      ) : null}
    </div>
  );
}
