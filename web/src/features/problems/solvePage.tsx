import { useListRequest } from '../../shared/hooks/useListRequest';
import { actionError, isUnavailable } from '../../shared/api/http';
import { RequestFailure, SubmissionFailure } from '../../shared/components/RequestFailure';
import { useSubmissionDetail } from '../../shared/hooks/useSubmissionDetail';
import { Skeleton } from '../../shared/ui/Skeleton';
/**
 * ProblemSolvePage —— 单题解答入口（组装层）。
 *
 * - 状态 + 副作用 → features/problems/hooks/*
 * - 纯函数（format / routing / code / markdown）→ features/problems/utils/*
 * - 纯 UI 子组件 → features/problems/components/*
 *
 * Bug 修复：
 *   - 运行 + 提交都走 async AckView 路径后再接入 SSE stream
 *   - 提交列表在每次题目/用户变化时刷新
 *   - 提交详情用 key={id} 强制 remount，避免 stale
 */
import type { EditorProps, OnMount } from '@monaco-editor/react';
import { lazyPanel } from '../../shared/ui/lazyPanel';
import {
  AlignLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock3,
  Code2,
  History,
  Info,
  List,
  Loader,
  Maximize2,
  Minimize2,
  NotebookPen,
  Play,
  RotateCcw,
  Settings2,
  ShieldAlert,
  MessagesSquare,
  SquareTerminal,
  Terminal,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '../../shared/api';
import { currentAppRoute, navigate } from '../../shared/lib/router';
import { Avatar, Badge, Button, EmptyState, Modal, verdictTone } from '../../shared/ui';
import { SelectMenu } from '../../shared/components/SelectMenu';
import type { ContestProblemListItem, Problem, ProblemSolveEnvelope, Submission, User } from '../../shared/types';
import { problemPublicCode } from '../../shared/lib/problemIdentity';
import { displayName } from '../../shared/lib/userIdentity';

import {
  formatDate,
  formatMemory,
  formatRuntime,
  judgeStatusName,
  verdictClass,
} from './utils/format';
import { defaultCode, toJudgerKey, toDisplayKey, getLanguageKeys } from './utils/code';
import { problemHref, problemListHref, submissionProblemHref, normalizeProblemMode, problemContextNote, apiContextType } from './utils/routing';
import { resultSummary, visibleSampleCases } from './utils/submission';
import { CONSOLE_DEFAULT_HEIGHT, CONSOLE_MIN_HEIGHT, EDITOR_MIN_HEIGHT } from './utils/constants';

import { useRunConsole } from './hooks/useRunConsole';
import { useSubmissionStreaming } from './hooks/useSubmissionStreaming';
import { useSubmissionList } from './hooks/useSubmissionList';
import { useDiscussion } from './hooks/useDiscussion';

import { ProblemStatement } from './components/ProblemStatement';
import { SolutionPanel } from './components/SolutionPanel';
import { useSolution } from './hooks/useSolution';
import { DiscussionPanel } from './components/DiscussionPanel';
import { SubmissionListPanel } from './components/SubmissionListPanel';
import { SubmissionDetailPanel } from './components/SubmissionDetailPanel';
import { EditorSettingsModal } from './components/EditorSettingsModal';
import { ProblemNavBar } from './components/ProblemNavBar';
import { ProblemContextStatusBadge, statusFromContestProblemListItem } from './components/ProblemContextStatusBadge';
import { RunConsolePanel } from './components/RunConsolePanel';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;
type MonacoEditorInstance = Parameters<OnMount>[0];

const editorLoading = (
  <div className="solve-editor-loading" role="status">
    <Skeleton layout="code" rows={12} label="正在加载代码编辑器" />
    <span>正在加载代码编辑器…</span>
  </div>
);
const Editor = lazyPanel<EditorProps>(() => import('../../shared/monaco').then(m => m.Editor), editorLoading);

function resolveEditorBootstrap(
  problem: Problem,
  preferredLanguage: string,
  draft?: { language: string; code: string } | null,
) {
  if (draft?.code != null && draft.language) {
    return { language: toDisplayKey(draft.language), code: draft.code };
  }
  let language = preferredLanguage || 'C++17';
  if (problem.type === 'function' && problem.functionTemplates) {
    const keys = Object.keys(problem.functionTemplates);
    if (keys.length) {
      const currentKey = toJudgerKey(language);
      const nextKey = problem.functionTemplates[currentKey] ? currentKey : keys[0];
      language = toDisplayKey(nextKey);
      const skeleton = problem.functionTemplates[nextKey]?.skeleton;
      return { language, code: skeleton || defaultCode(language) };
    }
  }
  if (problem.type === 'blank') {
    return { language, code: '' };
  }
  const allowed = problem.allowedLanguages || [];
  if (allowed.length) {
    const preferredKey = toJudgerKey(language);
    if (!allowed.includes(preferredKey)) {
      language = toDisplayKey(allowed[0]);
    }
  }
  return { language, code: defaultCode(language) };
}


export function ProblemSolvePage({
  user,
  problemId,
  toast,
  mode = 'public',
  contextId,
  courseId,
}: {
  user: User;
  problemId: string;
  toast: ToastFn;
  mode?: string;
  contextId?: string;
  courseId?: string;
}) {
  const solveMode = normalizeProblemMode(mode);
  /** 课程考试 path 用 mode=exam，后端/提交仍走 contest 引擎 */
  const apiMode = (apiContextType(solveMode) ?? 'public') as typeof solveMode;
  const anonymousViewer = user.id === '__guest__';
  const contextListHref = problemListHref(solveMode, contextId, courseId);
  const contextListLabel = solveMode === 'contest' || solveMode === 'exam' ? '返回比赛题目列表'
    : solveMode === 'practice' ? '返回练习'
    : '返回题库';

  // ── 题目 + 设置 ──
  const [problem, setProblem] = useState<Problem | null>(null);
  // 做题页统一响应（题目 + 策略 + 状态 + 导航）；public 版 context 为 null
  const [envelope, setEnvelope] = useState<ProblemSolveEnvelope | null>(null);
  const examList = useListRequest(true);
  const [examProblems, setExamProblems] = useState<ContestProblemListItem[]>([]);
  const [examSessionEnded, setExamSessionEnded] = useState(false);
  const examSessionEndedNotified = useRef(false);
  // 离开考试上报（浏览器返回/刷新/关闭）：keepalive 尽力送达；1s 去重避免
  // pagehide 与 React unmount 双报（后端按 clientEventId 幂等，双保险）
  const leaveCtxRef = useRef<{ examContextId: string; clientInstanceId: string; problemId: string } | null>(null);
  const leaveEndedRef = useRef(false);
  const lastLeaveAtRef = useRef(0);
  const reportLeave = () => {
    const ctx = leaveCtxRef.current;
    if (!ctx || leaveEndedRef.current) return;
    const now = Date.now();
    if (now - lastLeaveAtRef.current < 1000) return;
    lastLeaveAtRef.current = now;
    api.recordContestExamEventsKeepalive(ctx.examContextId, {
      clientInstanceId: ctx.clientInstanceId,
      events: [{ eventId: crypto.randomUUID(), type: 'page_unloaded', problemId: ctx.problemId }],
    });
  };
  // 考试自动收卷提示：会话被服务端结束（时间到自动交卷/被踢）时提示一次；
  // 手动交卷已单独提示，置 notified 跳过
  useEffect(() => {
    if (examSessionEnded && !examSessionEndedNotified.current) {
      examSessionEndedNotified.current = true;
      toast('info', '考试已结束，已自动交卷。');
    }
  }, [examSessionEnded, toast]);
  const [handInOpen, setHandInOpen] = useState(false);
  const [handInBusy, setHandInBusy] = useState(false);
  const envelopeRef = useRef<ProblemSolveEnvelope | null>(null);
  const [contextNow, setContextNow] = useState(() => Date.now());
  const contestPhaseRef = useRef<'waiting' | 'running' | 'ended' | null>(null);
  // 题目加载错误（null=无错误；非 null=显示 EmptyState）
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  // 切题时先清掉依赖旧题的 UI（编辑器会在 envelope 返回后用新 key remount）
  useEffect(() => {
    setLoadError(null);
    setHistorySubmission(null);
    setRightTab('editor');
    setConsoleTab('cases');
    setActiveCase(1);
    // 切题/切模式时无条件回到题面（无论之前在哪个 tab）
    setTab('statement');
    setEditorBootKey((key) => key + 1);

    let cancelled = false;
    api.getProblemSolve(problemId, apiMode === 'public' ? undefined : apiMode, contextId).then((env) => {
      if (cancelled) return;
      setEnvelope(env);
      envelopeRef.current = env;
      setProblem(env.problem);

      const preferred = preferredLanguageRef.current || 'C++17';
      const boot = resolveEditorBootstrap(env.problem, preferred, env.myDraft);
      setLanguage(boot.language);
      setCode(boot.code);
      codeRef.current = boot.code;
      initializedFunctionSkeletonRef.current = env.problem.id;
      // 强制 Monaco 以新题代码 remount（defaultValue 不会随 props 更新）
      setEditorBootKey((key) => key + 1);
    })
    .catch((err: unknown) => {
      if (cancelled) return;
      setLoadError(err instanceof Error ? err : new Error());
      setEnvelope(null);
      setProblem(null);
    });
    return () => { cancelled = true; };
  }, [problemId, apiMode, contextId, loadAttempt]);

  // 手机模式（≤760px）：轮询刷新时冻结题面（problem），避免题目描述里的图片随
  // 每次轮询重建 DOM 而规律闪动；其他数据（envelope/倒计时/封榜/提交状态/侧栏）仍照常刷新。
  const isMobileView = () =>
    typeof window !== 'undefined' && window.matchMedia('(max-width:760px)').matches;

  const refreshSolveEnvelope = useCallback((opts?: { skipProblemOnMobile?: boolean }) =>
    api.getProblemSolve(problemId, apiMode === 'public' ? undefined : apiMode, contextId)
      .then((env) => {
        setEnvelope(env);
        envelopeRef.current = env;
        if (!(opts?.skipProblemOnMobile && isMobileView())) setProblem(env.problem);
        return env;
      })
      .catch((error) => {
        if (isUnavailable(error)) {
          envelopeRef.current = null;
          setEnvelope(null);
          setProblem(null);
          setLoadError(error);
        }
        return undefined;
      }), [problemId, apiMode, contextId]);

  const contestPhase = useMemo<'waiting' | 'running' | 'ended' | null>(() => {
    const ctx = envelope?.context;
    if (!ctx) return null;
    const isContestLike = apiMode === 'contest' || ctx.contextType === 'contest' || solveMode === 'exam';
    if (!isContestLike) return null;
    const startMs = new Date(ctx.timeWindowStart ?? '').getTime();
    const endMs = new Date(ctx.timeWindowEnd ?? '').getTime();
    if (Number.isFinite(startMs) && contextNow < startMs) return 'waiting';
    if (Number.isFinite(endMs) && contextNow >= endMs) return 'ended';
    return 'running';
  }, [apiMode, contextNow, envelope?.context, solveMode]);
  const examMode = Boolean(envelope?.context?.examMode) && !envelope?.context?.virtual
    && (apiMode === 'contest' || solveMode === 'exam' || envelope?.context?.contextType === 'contest');
  // 考试会话（心跳/事件/交卷）与题目列表都按活动 id 调比赛引擎；课程考试的 contextId 是
  // assignment id（非比赛 id），直接用会 404，必须先经 envelope.context.activityId 换算
  const examContextId = envelope?.context?.activityId ?? contextId;
  // 管理员/课程负责人验题模式（contestRunKind=admin_test）：可看题可提交验题，
  // 但不参与考试会话——不发心跳/事件、不显示交卷（后端也会拒绝管理员入场/交卷）
  const isAdminTest = envelope?.policy?.contestRunKind === 'admin_test';
  const examSecondsLeft = useMemo(() => {
    const endAt = envelope?.context?.timeWindowEnd ? new Date(envelope.context.timeWindowEnd).getTime() : Number.NaN;
    if (!Number.isFinite(endAt)) return null;
    return Math.max(0, Math.floor((endAt - contextNow) / 1000));
  }, [contextNow, envelope?.context?.timeWindowEnd]);
  const examRemaining = useMemo(() => {
    if (examSecondsLeft == null) return '--:--:--';
    const seconds = examSecondsLeft;
    return [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
      .map((value) => String(value).padStart(2, '0')).join(':');
  }, [examSecondsLeft]);
  // 考试剩余 ≤10 分钟：倒计时转红 + 脉冲提醒
  const examUrgent = examSecondsLeft != null && examSecondsLeft <= 600;
  const answeredCount = useMemo(
    () => examProblems.filter((item) => {
      const status = item.myStatus;
      return Boolean(status) && status !== 'not_started';
    }).length,
    [examProblems],
  );

  const refreshExamProblems = useCallback(() => {
    if (!examMode || !contextId) {
      setExamProblems([]);
      return;
    }
    // 课程作业/考试的 contextId 是 assignment id，题目列表需用活动 id 查询（与比赛一致，带状态）
    const listContextId = envelope?.context?.activityId ?? contextId;
    examList.run(() => api.listContestProblems(listContextId), setExamProblems);
  }, [contextId, examMode, envelope?.context?.activityId, examList.run]);

  useEffect(() => {
    if (!examMode || !contextId) {
      setExamProblems([]);
      return;
    }
    void refreshExamProblems();
  }, [contextId, examMode, refreshExamProblems]);

  // 切题时立刻同步一次（名字/状态可能刚被别人或自己更新）
  useEffect(() => {
    if (!examMode || !contextId || !problem) return;
    void refreshExamProblems();
  }, [contextId, examMode, problem?.id, refreshExamProblems]);

  // 当前题 envelope 状态变化时，先本地补丁侧栏对应行（提交中/结果出来立刻反映）
  useEffect(() => {
    if (!examMode || !problem || !envelope?.myState) return;
    const contextStatus = envelope.myState.contextStatus;
    const hasHidden = Boolean(envelope.myState.hasHiddenContextSubmission);
    const nextStatus =
      contextStatus === 'ac' ? 'accepted'
      : contextStatus === 'partial' ? 'partial'
      : contextStatus === 'submitted' ? 'submitted'
      : contextStatus === 'tried' || contextStatus === 'hidden' ? 'tried'
      : contextStatus === 'none' || !contextStatus ? null
      : 'tried';
    if (!nextStatus) return;
    const pid = String(problem.id);
    setExamProblems((rows) => {
      if (!rows.length) return rows;
      let changed = false;
      const mapped = rows.map((row) => {
        const rowId = String(row.problemId).replace(/^P/i, '');
        if (rowId !== pid && String(row.problemId) !== pid && `P${pid}` !== String(row.problemId)) return row;
        if (row.myStatus === nextStatus && Boolean(row.myHasHiddenSubmission) === hasHidden) return row;
        changed = true;
        return {
          ...row,
          myStatus: nextStatus as ContestProblemListItem['myStatus'],
          myHasHiddenSubmission: hasHidden,
        };
      });
      return changed ? mapped : rows;
    });
  }, [examMode, problem?.id, envelope?.myState?.contextStatus, envelope?.myState?.hasHiddenContextSubmission, envelope?.myState?.latestSubmissionId]);


  useEffect(() => {
    if (!examMode || !contextId || !problem || examSessionEnded) {
      // 已交卷/考试结束：不再上报"离开"（会话已结束）
      if (examSessionEnded) leaveEndedRef.current = true;
      return;
    }
    // 管理员验题模式不参与考试会话（后端拒绝管理员入场，心跳/事件必然 403），静默跳过
    if (isAdminTest) return;
    // 客户端身份键与进入页(ContestDetailPage 用活动 id)保持一致：课程考试的 contextId 是
    // assignment id、与活动 id 不同，若按 contextId 取 localStorage 会生成第二个 clientInstanceId，
    // 后端会误判为"多端同时在线"。统一用 examContextId(活动 id)。
    const storageKey = `contest-exam-client:${examContextId}`;
    const clientInstanceId = localStorage.getItem(storageKey) || crypto.randomUUID();
    localStorage.setItem(storageKey, clientInstanceId);
    const problemKey = String(problem.id).replace(/^P/i, '');
    // 供组件卸载（返回/导航离开）与 pagehide 上报当前考试上下文
    leaveCtxRef.current = { examContextId: examContextId!, clientInstanceId, problemId: problemKey };
    leaveEndedRef.current = false;
    const base = () => ({
      clientInstanceId,
      currentProblemId: problemKey,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      language: navigator.language,
      screen: { width: window.screen.width, height: window.screen.height },
    });
    let disposed = false;
    let heartbeatFails = 0;
    // 串行化心跳/事件请求，避免后端对同一 session 并发写导致死锁
    let chain: Promise<void> = Promise.resolve();
    const enqueue = (task: () => Promise<void>) => {
      chain = chain.then(() => (disposed ? Promise.resolve() : task())).catch(() => undefined);
      return chain;
    };
    const pulse = () => {
      void enqueue(async () => {
        try {
          await api.heartbeatContestExam(examContextId!, base());
          heartbeatFails = 0;
        } catch (error) {
          heartbeatFails += 1;
          if (error instanceof ApiError && (error.code === 'EXAM_HANDED_IN' || error.status === 409)) {
            setExamSessionEnded(true);
            return;
          }
          if (heartbeatFails === 1 && !disposed) {
            window.setTimeout(() => {
              if (!disposed) {
                void enqueue(async () => {
                  try { await api.heartbeatContestExam(examContextId!, base()); heartbeatFails = 0; }
                  catch { /* ignore */ }
                });
              }
            }, 3000);
          }
        }
      });
    };
    const lastSent = new Map<string, number>();
    const record = (type: string, minIntervalMs = 0) => {
      const now = Date.now();
      const prev = lastSent.get(type) ?? 0;
      if (minIntervalMs > 0 && now - prev < minIntervalMs) return;
      lastSent.set(type, now);
      void enqueue(async () => {
        try {
          await api.recordContestExamEvents(examContextId!, {
            clientInstanceId,
            events: [{ eventId: crypto.randomUUID(), type, problemId: problemKey }],
          });
        } catch { /* ignore */ }
      });
    };
    pulse();
    const timer = window.setInterval(pulse, 15_000);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') record('page_hidden', 2000);
      else {
        record('page_visible', 2000);
        pulse();
      }
    };
    const onBlur = () => record('window_blurred', 3000);
    const onFocus = () => { record('window_focused', 3000); pulse(); };
    const onPaste = () => record('paste_detected', 1000);
    const onOffline = () => record('network_offline', 5000);
    const onOnline = () => { record('network_online', 5000); pulse(); };
    const onPageHide = () => reportLeave();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('paste', onPaste);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [contextId, examContextId, examMode, examSessionEnded, isAdminTest, problem]);

  // 组件真正卸载（浏览器返回 / 导航离开考试工作台）：上报离开事件。
  // 刷新场景由 pagehide 覆盖（keepalive），两者经 reportLeave 1s 去重。
  useEffect(() => {
    return () => reportLeave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if ((apiMode !== 'contest' && solveMode !== 'exam') || !envelope?.context?.timeWindowEnd || contestPhase === 'ended') return;
    const timer = window.setInterval(() => setContextNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [apiMode, contestPhase, envelope?.context?.timeWindowEnd, solveMode]);

  useEffect(() => {
    if (!contestPhase || contestPhaseRef.current === contestPhase) return;
    const previousPhase = contestPhaseRef.current;
    contestPhaseRef.current = contestPhase;
    if (previousPhase === null) return;
    void refreshSolveEnvelope().then((next) => {
      if (contestPhase === 'ended' && next?.policy.contestRunKind !== 'admin_test') {
        toast('info', examMode ? '考试已结束，不能再提交。' : '比赛已结束，不能再提交本场正式成绩。');
      }
    });
  }, [contestPhase, examMode, refreshSolveEnvelope, toast]);

  const [language, setLanguage] = useState('C++17');
  const preferredLanguageRef = useRef('C++17');
  const initialCode = useMemo(() => defaultCode('C++17'), []);
  const [code, setCode] = useState(initialCode);
  const codeRef = useRef(initialCode);
  const [draftError, setDraftError] = useState('');
  const [draftState, setDraftState] = useState<'idle' | 'pending' | 'saved' | 'failed'>('idle');
  const [draftVersion, setDraftVersion] = useState(0);
  const draftSequence = useRef(0);
  const draftQueue = useRef(Promise.resolve());
  const markEdited = useCallback(() => {
    draftSequence.current++;
    setDraftVersion(draftSequence.current);
    setDraftState('pending');
  }, []);
  const monacoEditorRef = useRef<MonacoEditorInstance | null>(null);
  const [editorReady, setEditorReady] = useState(false);
  const blankAnswerRef = useRef<HTMLTextAreaElement | null>(null);
  const initializedFunctionSkeletonRef = useRef<string | null>(null);
  /** 切题/装载草稿后递增，驱动 Monaco remount */
  const [editorBootKey, setEditorBootKey] = useState(0);

  useEffect(() => {
    preferredLanguageRef.current = language;
  }, [language]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [vimMode, setVimMode] = useState(false);
  const [autoSave, setAutoSave] = useState(true);
  const [fontSize, setFontSize] = useState(14);
  const [theme, setTheme] = useState<'dark' | 'light'>('light');

  // ── 布局 state ──
  const [focusMode, setFocusMode] = useState(false);
  const [leftWidth, setLeftWidth] = useState(44);
  const [resizing, setResizing] = useState(false);
  const [consoleOpen, setConsoleOpen] = useState(true);
  const [consoleHeight, setConsoleHeight] = useState(CONSOLE_DEFAULT_HEIGHT);
  const [resizingV, setResizingV] = useState(false);
  const editorShellRef = useRef<HTMLDivElement>(null);

  // ── tab state ──
  const [tab, setTab] = useState<'statement' | 'solution' | 'discussion' | 'submissions' | 'submissionDetail'>('statement');
  const [rightTab, setRightTab] = useState<'editor' | 'submissionDetail'>('editor');
  const [consoleTab, setConsoleTab] = useState<'result' | 'cases'>('cases');
  const [activeCase, setActiveCase] = useState(1);
  const [submissionTabFlash, setSubmissionTabFlash] = useState(false);

  useEffect(() => {
    // 考试模式仅隐藏题解/讨论，提交列表与提交详情保持原逻辑
    if (examMode && (tab === 'solution' || tab === 'discussion')) setTab('statement');
  }, [examMode, tab]);

  // ── 历史提交（右侧面板） ──
  const [historySubmission, setHistorySubmission] = useState<Submission | null>(null);
  const historyDetail = useSubmissionDetail(historySubmission?.id);
  const historyCode = historyDetail.code;

  // ── 编辑器工具 ──
  const getCurrentCode = useCallback(() => blankAnswerRef.current?.value ?? monacoEditorRef.current?.getValue() ?? codeRef.current, []);
  const replaceCode = useCallback((next: string | ((current: string) => string), preserveSelection = false) => {
    const editor = monacoEditorRef.current;
    let current = codeRef.current;
    if (editor) {
      try { current = editor.getValue(); } catch { monacoEditorRef.current = null; }
    }
    const value = typeof next === 'function' ? next(current) : next;
    if (codeRef.current !== value) markEdited();
    codeRef.current = value;
    setCode(value);
    if (blankAnswerRef.current && blankAnswerRef.current.value !== value) {
      blankAnswerRef.current.value = value;
    }
    const activeEditor = monacoEditorRef.current;
    if (!activeEditor) return;
    try {
      if (activeEditor.getValue() === value) return;
      const selection = preserveSelection ? activeEditor.getSelection() : null;
      activeEditor.setValue(value);
      if (selection) {
        try { activeEditor.setSelection(selection); } catch { /* ok */ }
      }
      activeEditor.focus();
    } catch { monacoEditorRef.current = null; }
  }, []);

  // 服务端每个上下文只保留一份草稿。串行发送，避免旧语言的慢写覆盖新语言。
  const draftProblem = problem?.id;
  const flushDraft = useRef<(() => void) | null>(null);
  useEffect(() => {
    const flush = () => flushDraft.current?.();
    const onVisibility = () => { if (document.hidden) flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      flush();
    };
  }, []);
  useEffect(() => {
    flushDraft.current = null;
    if (!autoSave || !draftProblem || !draftVersion || anonymousViewer) return;
    const snapshot = codeRef.current;
    if (!snapshot.trim()) { setDraftState('idle'); return; }
    let disposed = false;
    let queued = false;
    let leaving = false;
    const current = () => !disposed && draftSequence.current === draftVersion;
    const enqueue = (flush: boolean) => {
      leaving ||= flush;
      if (queued || draftSequence.current !== draftVersion) return;
      queued = true;
      draftQueue.current = draftQueue.current.then(async () => {
        if (!leaving && !current()) return;
        try {
          await api.saveProblemDraft(draftProblem, {
            expectedUserId: user.id, contextType: apiMode === 'public' ? undefined : apiMode, contextId,
            language: toJudgerKey(language), code: snapshot,
          }, leaving);
          if (current()) setDraftState('saved');
        } catch (error) {
          if (current()) {
            setDraftError(actionError(error, ''));
            setDraftState('failed');
          }
        }
      });
    };
    flushDraft.current = () => enqueue(true);
    const timer = window.setTimeout(() => enqueue(false), 2500);
    return () => { disposed = true; window.clearTimeout(timer); };
  }, [draftVersion, language, autoSave, draftProblem, apiMode, contextId, anonymousViewer, user.id]);

  // ── 编辑器选项 ──
  const editorLanguage = useMemo(() => toEditorLanguage(language, problem?.type), [language, problem?.type]);
  const editorOptions = useMemo(() => buildEditorOptions(fontSize, problem?.type), [fontSize, problem?.type]);

  // ── 提交列表（带 hash 导航刷新能力） ──
  // 必须在 early return 之前，保证 hook 调用顺序始终一致
  const submissionList = useSubmissionList(problemId, user, apiMode, contextId);

  useEffect(() => {
    if (loadError || (apiMode !== 'contest' && solveMode !== 'exam') || !contextId) return;
    const refreshContestState = () => {
      if (document.visibilityState === 'hidden') return;
      void refreshSolveEnvelope({ skipProblemOnMobile: true });
      submissionList.forceRefresh();
      if (examMode) void refreshExamProblems();
    };
    // 考试侧栏需要更勤：状态/题名依赖列表接口
    const timer = window.setInterval(refreshContestState, examMode ? 8_000 : 15_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshContestState();
    };
    const onFocus = () => refreshContestState();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, [solveMode, apiMode, contextId, examMode, refreshExamProblems, refreshSolveEnvelope, submissionList.forceRefresh, loadError]);

  // ── 提交流（SSE 流） ──
  const streaming = useSubmissionStreaming({
    problem, user, solveMode: apiMode, contextId, language, getCode: getCurrentCode, toast,
    onRefreshSubmissions: () => {
      submissionList.forceRefresh();
      void refreshSolveEnvelope();
      if (examMode) void refreshExamProblems();
    },
    onUpsertSubmission: (submission) => {
      submissionList.upsertSubmission(submission);
      // 提交态一变就刷侧栏（running/AC/WA 等）
      if (examMode) void refreshExamProblems();
    },
  });

  // ── 运行（SSE 流 + bug 修复：接入 run stream） ──
  const run = useRunConsole(problem, language, getCurrentCode, toast, {
    userId: user.id,
    onSetConsoleTab: setConsoleTab,  // 同步 hook 内部 tab 切换到 solvePage 的 state
    solveMode: apiMode,
    contextId,
  });

  // ── 讨论(真实数据,FR-P0222) ──
  const discussionEnabled = !examMode && envelope?.discussionPolicy?.canDiscuss === true;
  const solutionEnabled = !examMode && envelope?.solutionPolicy?.canView === true;
  const { discussions, setDiscussions, post: postDiscussion, vote: voteDiscussion, refresh: refreshDiscussions,
    loading: discussionLoading, failed: discussionFailed, error: discussionError } = useDiscussion(problemId, apiMode, contextId, discussionEnabled);
  const problemOwnerId = problem?.ownerId ?? problem?.creatorId ?? null;
  const discussionByAdmin = (user.roles ?? []).some((r) => r === 'admin' || r === 'super') || (problemOwnerId != null && String(problemOwnerId) === user.id);
  const isCreator = problemOwnerId != null && String(problemOwnerId) === user.id;
  // ── 题解(唯一官方) ──
  const { solution, loading: solutionLoading, failed: solutionFailed, error: solutionError, save: saveSolution, remove: deleteSolution, load: loadSolution } =
    useSolution(problemId, apiMode, contextId, solutionEnabled);
  const saveSolutionHandler = useCallback(async (contentMarkdown: string, language?: string) => {
    await saveSolution(contentMarkdown, language);
  }, [saveSolution]);
  const deleteSolutionHandler = useCallback(async () => {
    await deleteSolution();
  }, [deleteSolution]);

  useEffect(() => {
    if ((tab === 'discussion' && !discussionEnabled) || (tab === 'solution' && !solutionEnabled)) {
      setTab('statement');
    }
  }, [tab, discussionEnabled, solutionEnabled]);
  const promoteDiscussion = async (d: import('../../shared/types').Discussion) => {
    await api.adoptDiscussion(problemId, d.id);
    toast('success', '已采纳为题解');
    void loadSolution();
    void refreshDiscussions();
    setTab((current) => current === 'discussion' && solutionEnabled ? 'solution' : current);
  };

  // ── 语言切换 ──
  // 不读取旧的无身份缓存。考试与游客仅保留当前组件内的语言副本。
  const langCacheRef = useRef(new Map<string, string>());
  const allowLocal = !anonymousViewer && !examMode && solveMode !== 'exam';
  const languageKey = useCallback((lang: string) => 'solve:langCode:v2:' +
    JSON.stringify([user.id, apiMode, contextId ?? null, problemId, lang]), [user.id, apiMode, contextId, problemId]);
  const cacheCodeForLanguage = useCallback((lang: string, value: string) => {
    const key = languageKey(lang);
    langCacheRef.current.set(key, value);
    if (allowLocal) {
      try { localStorage.setItem(key, value); } catch { /* 保留内存副本 */ }
    }
  }, [languageKey, allowLocal]);
  const readCodeCacheForLanguage = useCallback((lang: string): string | null => {
    const key = languageKey(lang);
    if (langCacheRef.current.has(key)) return langCacheRef.current.get(key)!;
    if (allowLocal) {
      try { return localStorage.getItem(key); } catch { return null; }
    }
    return null;
  }, [languageKey, allowLocal]);

  const updateLanguage = useCallback((next: string) => {
    // 切走:缓存当前语言代码
    cacheCodeForLanguage(language, codeRef.current);
    markEdited();
    setLanguage(next);
    // 切到:优先用该语言缓存的草稿代码,否则用该语言的默认模板
    const cached = readCodeCacheForLanguage(next);
    const jKey = toJudgerKey(next);
    if (cached != null) {
      replaceCode(cached);
    } else if (problem?.type === 'function' && problem.functionTemplates) {
      const tmpl = problem.functionTemplates[jKey];
      replaceCode(tmpl ? tmpl.skeleton : defaultCode(next));
    } else {
      replaceCode(defaultCode(next));
    }
    toast('info', `已切换语言：${next}`);
  }, [language, problem, replaceCode, toast, cacheCodeForLanguage, readCodeCacheForLanguage]);

  // 函数题题目数据异步加载完成后，首屏自动写入当前语言的 skeleton。
  useEffect(() => {
    if (!problem || problem.type !== 'function' || !problem.functionTemplates) return;
    if (initializedFunctionSkeletonRef.current === problem.id) return;
    initializedFunctionSkeletonRef.current = problem.id;

    const templateKeys = Object.keys(problem.functionTemplates);
    if (!templateKeys.length) return;

    const currentKey = toJudgerKey(language);
    const nextKey = problem.functionTemplates[currentKey] ? currentKey : templateKeys[0];
    const template = problem.functionTemplates[nextKey];
    if (!template?.skeleton) return;

    const currentCode = codeRef.current;
    const canInitialize = !currentCode.trim() || currentCode === initialCode || currentCode === defaultCode(language);
    if (!canInitialize) return;

    const nextLanguage = toDisplayKey(nextKey);
    if (nextLanguage !== language) setLanguage(nextLanguage);
    replaceCode(template.skeleton);
  }, [problem, language, initialCode, replaceCode]);

  useEffect(() => {
    if (!problem || problem.type !== 'blank') return;
    const currentCode = codeRef.current;
    if (currentCode === initialCode || currentCode === defaultCode(language)) {
      replaceCode('');
    }
  }, [problem, language, initialCode, replaceCode]);

  // ── 提交后切 tab：成功 → 提交详情；失败 → 若当前在提交详情（内容已清空）则跳提交记录，否则保留原 tab ──
  const wrappedSubmit = useCallback(async () => {
    if (anonymousViewer) {
      sessionStorage.setItem('auth_redirect_after_login', currentAppRoute());
      navigate('/login');
      return;
    }
    const ok = await streaming.submitCode();
    if (ok === undefined) return;
    if (ok) {
      setTab('submissionDetail');
    } else {
      setTab((current) => (current === 'submissionDetail' ? 'submissions' : current));
    }
  }, [anonymousViewer, streaming, toast]);

  // ── 打开历史提交（右侧） ──
  const openSubmissionDetail = useCallback((submission: Submission) => {
    setHistorySubmission(submission);
    setRightTab('submissionDetail');
  }, []);

  // ── lastSubmission 展示 flash ──
  useEffect(() => {
    if (streaming.lastSubmission) {
      setSubmissionTabFlash(true);
      const timer = setTimeout(() => setSubmissionTabFlash(false), 650);
      return () => clearTimeout(timer);
    }
  }, [streaming.lastSubmission?.id]);

  // ── 分享深链:URL search ?tab=xxx[&_anchor=...] → 切 tab + 可选滚动锚点 ──
  useEffect(() => {
    const scrollToEl = (id: string) => {
      let tries = 0;
      const poll = setInterval(() => {
        tries += 1;
        const el = document.getElementById(id);
        if (el) {
          clearInterval(poll);
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          el.classList.add('discussion-highlight');
          window.setTimeout(() => el.classList.remove('discussion-highlight'), 2400);
        } else if (tries > 40) {
          clearInterval(poll);
        }
      }, 50);
    };
    const onRouteChange = () => {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab') as typeof tab | null;
      if (tabParam && ['statement', 'solution', 'discussion', 'submissions'].includes(tabParam)) {
        setTab(tabParam);
      }
      const anchor = params.get('_anchor');
      const m = anchor?.match(/^discussion-(.+)$/);
      if (m) scrollToEl(`discussion-${m[1]}`);
    };
    onRouteChange();
    window.addEventListener('popstate', onRouteChange);
    return () => window.removeEventListener('popstate', onRouteChange);
  }, []);

  // ── 窗口 resize → clamp 控制台高度 ──
  const clampH = useCallback((nextH: number) => {
    const shell = editorShellRef.current;
    const shellH = shell?.getBoundingClientRect().height ?? 0;
    if (!shell || shellH <= 0) return nextH;
    const top = shell?.querySelector<HTMLElement>('.ed-top')?.offsetHeight ?? 0;
    const foot = shell?.querySelector<HTMLElement>('.ed-foot')?.offsetHeight ?? 0;
    const handle = shell?.querySelector<HTMLElement>('.v-resize-handle')?.offsetHeight ?? 0;
    const avail = Math.max(0, shellH - top - foot - handle);
    const maxByEditor = Math.max(96, avail - EDITOR_MIN_HEIGHT);
    const min = Math.min(CONSOLE_MIN_HEIGHT, maxByEditor);
    return Math.round(Math.max(min, Math.min(Math.max(min, maxByEditor), nextH)));
  }, []);

  useEffect(() => {
    if (!consoleOpen) return;
    const sync = () => setConsoleHeight((h) => clampH(h));
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, [consoleOpen, focusMode, clampH]);

  useEffect(() => {
    const ed = (window as unknown as { __editor?: { layout: () => void } }).__editor;
    if (ed) requestAnimationFrame(() => ed.layout());
  }, [consoleHeight, consoleOpen]);

  const startResize = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (focusMode) return;
    const stage = event.currentTarget.parentElement;
    if (!stage) return;
    event.preventDefault();
    setResizing(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const move = (me: PointerEvent) => {
      const rect = stage.getBoundingClientRect();
      const pct = ((me.clientX - rect.left) / rect.width) * 100;
      setLeftWidth(Math.max(28, Math.min(68, pct)));
    };
    const stop = () => {
      setResizing(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  }, [focusMode]);

  const startResizeConsole = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const shell = editorShellRef.current;
    if (!shell) return;
    event.preventDefault();
    setResizingV(true);
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    const startY = event.clientY;
    const startHeight = clampH(consoleHeight);
    setConsoleHeight(startHeight);
    const move = (me: PointerEvent) => {
      const delta = startY - me.clientY;
      setConsoleHeight(clampH(startHeight + delta));
    };
    const stop = () => {
      setResizingV(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  }, [consoleHeight, clampH]);

  // ── 题目加载占位 / 错误提示 ──
  // 加载失败（题不存在/权限不足等）显示具体错误，避免未捕获 Promise rejection
  if (loadError) {
    return <RequestFailure resource="题目" error={loadError} retry={() => setLoadAttempt(n => n + 1)}
      backHref={contextListHref} backLabel={contextListLabel} />;
  }
  if (!problem) {
    // 比赛也可能启用考试模式。策略返回前不提供离场、切题或作答操作。
    const pendingExam = solveMode === 'exam' || solveMode === 'contest';
    return (
      <div className="problem-layout">
        {pendingExam ? (
          <nav className="pnav"><span className="pname">正在加载题目…</span></nav>
        ) : (
          <ProblemNavBar user={user} problem={null} problemNo="" solveMode={solveMode}
            contextId={contextId} courseId={courseId} solved={false} envelope={null} />
        )}
        <div className="stage" style={{ ['--left-pane' as string]: leftWidth + '%' }}>
          <section className="pane left">
            <div className="ptabs"><span className="ptab active"><FileText />题目描述</span></div>
            <Skeleton layout="detail" label="正在加载题目" />
          </section>
          <div aria-hidden="true" />
          <div className="pane">
            <div className="ed-top"><Code2 size={16} />作答区</div>
            <Skeleton layout="code" rows={12} label="正在加载作答区" />
          </div>
        </div>
      </div>
    );
  }

  // ── 函数题语言过滤 ──
  const isFunction = problem.type === 'function';
  const functionLangs = isFunction && problem.functionTemplates ? Object.keys(problem.functionTemplates) : [];
  const allowedLanguages: string[] = isFunction ? functionLangs : (problem.allowedLanguages || getLanguageKeys());

  // ── 派生显示数据 ──
  const contextStatus = envelope?.myState?.contextStatus;
  const usesContextStatus = solveMode !== 'public' && Boolean(envelope?.context);
  const solved = usesContextStatus
    ? contextStatus === 'ac'
    : Boolean(problem?.solved || envelope?.myState?.practiceStatus === 'ac'
      || (!anonymousViewer && submissionList.submissions.some((item) => item.verdict === 'AC')));
  const tried = usesContextStatus
    ? !solved && ['tried', 'partial', 'submitted', 'hidden'].includes(contextStatus ?? 'none')
    : !solved && Boolean(problem?.tried || envelope?.myState?.practiceStatus === 'tried'
      || (!anonymousViewer && submissionList.submissions.length > 0));
  const latestSubmission = submissionList.submissions[0];
  // 最佳得分用后端聚合值（全量提交口径），不用本地列表 max——列表分页时本地 max 会偏小
  const bestScore = typeof envelope?.myState?.bestScore === 'number' ? envelope.myState.bestScore : null;
  const problemNo = envelope?.context?.label || (problem ? problemPublicCode(problem) : '');
  const isBlank = problem.type === 'blank';
  const currentProblemHref = problemHref(solveMode, problem.id, contextId, courseId);

  // consoleCases / summary
  const displayRun = run.streamingResult ?? run.lastRun;
  const consoleCases = displayRun?.testcaseResults?.length ? displayRun.testcaseResults : visibleSampleCases(problem);
  const activeConsoleCase = consoleCases.find((item) => item.tcIndex === activeCase) ?? consoleCases[0];
  // Streaming 过程中用 streamingResult，落定后用 lastRun
  const runSummary: { timeMs?: number; memoryKb?: number; passed: number; total: number } | null =
    displayRun ? resultSummary(displayRun) : null;
  const contestEndedForParticipant = contestPhase === 'ended' && !isAdminTest;
  const canSubmitInContext = (envelope?.policy?.canSubmit ?? true) && !contestEndedForParticipant && !examSessionEnded;
  const actionsDisabled = !anonymousViewer && (
    (!isBlank && !editorReady) || streaming.submitting || run.runningSample || !canSubmitInContext
  );
  const submitRejectReason = examSessionEnded
    ? '已交卷，不能继续提交'
    : contestEndedForParticipant
      ? (examMode ? '考试已结束，不能再提交' : '比赛已结束，不能再提交正式成绩')
      : envelope?.policy?.rejectReason;

  return (
    <div className={`problem-layout ${examMode ? 'exam-workspace' : ''} ${focusMode ? 'focus' : ''} ${resizing ? 'resizing' : ''} ${resizingV ? 'resizing-v' : ''}`}>
      {examMode ? (
        <nav className="pnav exam-pnav" aria-label="考试导航">
          <span className="ctx-pill exam"><span className="dot" />考试</span>
          <span className="pname exam-pnav-name" title={envelope?.context?.contextTitle || '考试'}>
            {envelope?.context?.contextTitle || '考试'}
          </span>
          <Badge tone={examSessionEnded || contestPhase === 'ended' ? 'gray' : 'ac'}>
            {examSessionEnded || contestPhase === 'ended' ? '已结束' : '监考中'}
          </Badge>
          <div className="sp" />
          <div className="timerbox" title="本场已作答题数">
            已答 <span className="t">{examList.failed ? '—' : `${answeredCount}/${examProblems.length}`}</span>
          </div>
          <div className={`timerbox exam-timer${examUrgent ? ' urgent' : ''}`} title="距离考试结束">
            <Clock3 />剩余 <span className="t">{examRemaining}</span>
          </div>
          {!examSessionEnded && contestPhase !== 'ended' && !isAdminTest ? (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => setHandInOpen(true)}>
              <Upload />交卷
            </button>
          ) : null}
          <span className="identity-pill" title="考试模式下身份仅用于监考记录">
            <Avatar size="sm" name={user.realName || user.username} avatarText={user.avatarText} avatarUrl={user.avatarUrl} />
            <span>{displayName(user)}</span>
          </span>
        </nav>
      ) : (
        <ProblemNavBar
          user={user}
          problem={problem}
          problemNo={problemNo}
          solveMode={solveMode}
          contextId={contextId}
          courseId={courseId}
          solved={solved}
          tried={tried}
          submitted={usesContextStatus && contextStatus === 'submitted'}
          hasHiddenSubmission={usesContextStatus && Boolean(envelope?.myState?.hasHiddenContextSubmission)}
          envelope={envelope}
          contextNow={contextNow}
          contestPhase={contestPhase ?? undefined}
          examMode={examMode}
          toast={toast}
        />
      )}

      {examMode ? (
        <aside className="exam-rail" aria-label="考试题目列表">
          <div className="exam-rail-head">
            <b>本场题目</b>
            <span>{examList.failed ? '—' : examProblems.length} 题</span>
          </div>
          <div className="exam-rail-list">
            {!examList.failed && examProblems.map((item) => {
              const active = String(item.problemId) === String(problem.id)
                || String(item.problemId).replace(/^P/i, '') === String(problem.id);
              const status = statusFromContestProblemListItem(item);
              const statusText = status.solved ? '已通过'
                : status.submitted ? '已提交'
                : status.tried ? '尝试过'
                : '未开始';
              const title = item.aliasTitle || item.title || item.problemId;
              const scoreText = typeof item.score === 'number' ? ` · ${item.score}分` : '';
              return (
                <button
                  key={item.problemId}
                  type="button"
                  className={`exam-rail-item ${active ? 'active' : ''}`}
                  title={`${item.label}. ${title}${scoreText} · ${statusText}${status.hasHiddenSubmission && !status.submitted ? ' · 封榜后已提交' : ''}`}
                  onClick={() => navigate(problemHref(solveMode, item.problemId, contextId, courseId))}
                >
                  <span className="exam-rail-label">{item.label}</span>
                  <span className="exam-rail-meta">
                    <span className="exam-rail-title">{title}{typeof item.score === 'number' ? <span className="muted"> · {item.score}分</span> : null}</span>
                    <span className="exam-rail-status-row">
                      <ProblemContextStatusBadge compact {...status} />
                    </span>
                  </span>
                </button>
              );
            })}
            {examList.failed ? <RequestFailure resource="考试题目" error={examList.error} retry={examList.retry} />
              : !examProblems.length ? <div className="exam-rail-empty">{examList.loading ? '正在加载' : '暂无题目'}</div> : null}
          </div>
          <div className="exam-rail-foot">切屏、失焦、粘贴等行为会被记录</div>
        </aside>
      ) : null}

      <div className="stage" style={{ ['--left-pane' as string]: `${leftWidth}%` }}>
        {/* ── 左侧题面/题解/讨论/提交/提交详情 tabs ── */}
        <section className="pane left">
          <div className="ptabs">
            <button className={`ptab ${tab === 'statement' ? 'active' : ''}`} onClick={() => setTab('statement')}>
              <FileText />题目描述
            </button>
            {!examMode && solutionEnabled ? (
              <button className={`ptab ${tab === 'solution' ? 'active' : ''}`} onClick={() => setTab('solution')}>
                <Lightbulb />题解{solution && <span className="cnt">1</span>}
              </button>
            ) : null}
            {!examMode && discussionEnabled ? (
              <button className={`ptab ${tab === 'discussion' ? 'active' : ''}`} onClick={() => setTab('discussion')}>
                <MessagesSquare />讨论{discussions.length > 0 && <span className="cnt">{discussions.length}</span>}
              </button>
            ) : null}
            {!anonymousViewer ? (
              <button className={`ptab ${tab === 'submissions' ? 'active' : ''}`} onClick={() => setTab('submissions')}>
                <History />提交记录
              </button>
            ) : null}
            {(streaming.lastSubmission || streaming.submitting || streaming.placeholderSubmission) ? (
              <button className={`ptab ${tab === 'submissionDetail' ? 'active' : ''} ${submissionTabFlash ? 'pulse' : ''}`} onClick={() => setTab('submissionDetail')}>
                <CircleCheck />提交详情
              </button>
            ) : null}
          </div>
          <div className="scroll">
            <div className="prob">
              {tab === 'statement' ? <ProblemStatement problem={problem} problemNo={problemNo} /> : null}

              {tab === 'solution' ? (
                <SolutionPanel
                  problemHref={currentProblemHref}
                  problemNo={problemNo}
                  user={user}
                  isAdmin={discussionByAdmin}
                  isCreator={isCreator}
                  solution={solution}
                  loading={solutionLoading}
                  failed={solutionFailed} error={solutionError}
                  onRetry={loadSolution}
                  onSaveSolution={saveSolutionHandler}
                  onDeleteSolution={deleteSolutionHandler}
                  onInsertTemplate={() => { replaceCode(defaultCode(language)); toast('success', '已插入推荐模板'); }}
                  onGoDiscussion={() => setTab('discussion')}
                  toast={toast}
                />
              ) : null}

              {tab === 'discussion' ? (
                <DiscussionPanel
                  problemHref={currentProblemHref}
                  problemNo={problemNo}
                  user={user}
                  discussions={discussions}
                  loading={discussionLoading}
                  failed={discussionFailed} error={discussionError}
                  onRetry={refreshDiscussions}
                  isAdmin={discussionByAdmin}
                  onVote={voteDiscussion}
                  onPromote={promoteDiscussion}
                  onPost={postDiscussion}
                  onDeleteDiscussion={(id) => { setDiscussions((prev) => prev.filter((d) => d.id !== id)); toast('success', '讨论已删除'); }}
                  onUpdateDiscussion={(d) => { setDiscussions((prev) => prev.map((x) => x.id === d.id ? d : x)); }}
                  toast={toast}
                />
              ) : null}

              {!anonymousViewer && tab === 'submissions' ? (
                submissionList.failed && !submissionList.submissions.length ? (
                  <RequestFailure resource="提交记录" error={submissionList.error} retry={submissionList.forceRefresh} />
                ) : submissionList.loading && !submissionList.submissions.length ? <Skeleton layout="list" /> :
                <SubmissionListPanel
                  problemNo={problemNo}
                  solved={solved}
                  contextStatus={usesContextStatus ? contextStatus : undefined}
                  hasHiddenSubmission={usesContextStatus && Boolean(envelope?.myState?.hasHiddenContextSubmission)}
                  latestSubmission={latestSubmission}
                  bestScore={bestScore}
                  submissions={submissionList.submissions}
                  onRowClick={openSubmissionDetail}
                  onReuse={async (submission) => {
                    try {
                      const code = await api.getSubmissionCode(submission.id);
                      replaceCode(code);
                      setRightTab('editor');
                      setHistorySubmission(null);
                      toast('success', '已复用该次提交代码');
                    } catch (error) {
                      toast('error', actionError(error, '无法查看代码'));
                    }
                  }}
                  toast={toast}
                />
              ) : null}

              {tab === 'submissionDetail' ? (
                (streaming.lastSubmission ?? streaming.placeholderSubmission) ? (
                  <>
                    {streaming.activeSubmissionId && (streaming.stopReason || streaming.recovery !== 'idle') && (
                      <div role="status" className="receipt-status">
                        {streaming.stopReason || (streaming.recovery === 'paused' ? <>
                          暂未取得结果，无需重新提交。
                          <Button className="btn-soft" onClick={streaming.retry}>查询原提交</Button>
                          <button onClick={() => setTab('submissions')}>查看提交记录</button>
                        </> : '正在恢复连接，已保存提交，无需重新提交。')}
                      </div>
                    )}
                    {!streaming.stopReason && (
                      <SubmissionDetailPanel
                        key={(streaming.lastSubmission ?? streaming.placeholderSubmission)!.id}
                        submission={streaming.lastSubmission ?? streaming.placeholderSubmission!}
                        problemNo={problemNo}
                        title="提交详情"
                        code={streaming.lastSubmissionCode ?? undefined}
                        problem={problem}
                        onReuse={async () => {
                          try {
                            const id = (streaming.lastSubmission ?? streaming.placeholderSubmission)!.id;
                            const source = streaming.lastSubmissionCode ?? await api.getSubmissionCode(id);
                            replaceCode(source);
                            setRightTab('editor');
                            toast('success', '已复用该次提交代码');
                          } catch (error) {
                            toast('error', actionError(error, '无法查看代码'));
                          }
                        }}
                      />
                    )}
                  </>
                ) : (
                  <EmptyState title="暂无提交详情" detail="提交代码后会在这里展示判题状态和逐点结果。" />
                )
              ) : null}
            </div>
          </div>
        </section>

        {/* ── gutter ── */}
        <div
          className={`gutter ${resizing ? 'dragging' : ''}`}
          role="separator"
          aria-label="调整题面宽度"
          tabIndex={0}
          aria-valuemin={28}
          aria-valuemax={68}
          aria-valuenow={Math.round(leftWidth)}
          onPointerDown={startResize}
          onDoubleClick={() => setLeftWidth(44)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') setLeftWidth((value) => Math.max(28, value - 4));
            if (event.key === 'ArrowRight') setLeftWidth((value) => Math.min(68, value + 4));
          }}
        />

        {/* ── 右侧面板（编辑器 / 历史提交详情） ── */}
        <section className="right">
          <div className="pane editor-shell" ref={editorShellRef}>
            <div className="ed-top">
              <div className="right-doc-tabs">
                <button className={rightTab === 'editor' ? 'active' : ''} onClick={() => { setRightTab('editor'); setHistorySubmission(null); }}>
                  {isBlank ? <NotebookPen /> : <Code2 />}{isBlank ? '填空作答' : '代码'}
                </button>
                {historySubmission ? (
                  <button className={rightTab === 'submissionDetail' ? 'active' : ''} onClick={() => setRightTab('submissionDetail')}>
                    <CircleCheck />提交详情
                    <span
                      className="tab-close"
                      role="button"
                      tabIndex={0}
                      onClick={(event) => { event.stopPropagation(); setHistorySubmission(null); setRightTab('editor'); }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.stopPropagation();
                          setHistorySubmission(null);
                          setRightTab('editor');
                        }
                      }}
                    ><X /></span>
                  </button>
                ) : null}
              </div>
              {rightTab === 'editor' && !isBlank ? (
                <>
                  <SelectMenu
                    className="compact"
                    value={toJudgerKey(language)}
                    options={allowedLanguages.map((key) => ({ value: key, label: toDisplayKey(key) }))}
                    onChange={(key) => updateLanguage(toDisplayKey(key))}
                  />
                  <div className="theme-toggle" aria-label="编辑器主题">
                    <button className={theme === 'dark' ? 'active' : ''} onClick={() => setTheme('dark')}>深色</button>
                    <button className={theme === 'light' ? 'active' : ''} onClick={() => setTheme('light')}>浅色</button>
                  </div>
                </>
              ) : null}
              <div className="sp" />
              {rightTab === 'submissionDetail' && historySubmission ? null : isBlank ? (
                <button className="ed-tool" title="清空作答" onClick={() => { replaceCode(''); toast('info', '答案已清空'); }}><RotateCcw /></button>
              ) : (
                <>
                  <button className="ed-tool" title="格式化" onClick={() => { replaceCode((old) => old.split('\n').map((l) => l.trimEnd()).join('\n'), true); toast('success', '代码已格式化'); }}><AlignLeft /></button>
                  <button className="ed-tool" title="重置代码" onClick={() => {
                    if (problem?.type === 'function' && problem.functionTemplates) {
                      const tmpl = problem.functionTemplates[toJudgerKey(language)];
                      replaceCode(tmpl ? tmpl.skeleton : defaultCode(language));
                    } else {
                      replaceCode(defaultCode(language));
                    }
                    toast('info', '代码已重置');
                  }}><RotateCcw /></button>
                  <button className="ed-tool" title="设置" onClick={() => setSettingsOpen(true)}><Settings2 /></button>
                </>
              )}
              <button className="ed-tool" title={focusMode ? '退出专注模式' : '专注模式'} onClick={() => setFocusMode((v) => !v)}>
                {focusMode ? <Minimize2 /> : <Maximize2 />}
              </button>
            </div>

            {rightTab === 'editor' ? (
              <div className={`editor ${theme}`}>
                {contestEndedForParticipant ? (
                  <div className="editor-notice contest-ended">
                    <ShieldAlert />
                    <span>比赛已结束，当前代码仍会保留，但不能再提交本场正式成绩。</span>
                  </div>
                ) : null}
                {isBlank ? (
                  <textarea
                    key={`blank-editor-${problemId}-${editorBootKey}`}
                    ref={blankAnswerRef}
                    className="blank-answer-editor"
                    value={code}
                    onChange={(event) => {
                      markEdited();
                      codeRef.current = event.target.value;
                      setCode(event.target.value);
                    }}
                    placeholder="在这里输入答案"
                  />
                ) : (
                  <>
                {isFunction ? (
                  <div className="editor-notice function-mode">
                    <Info />
                    <span>函数题模式：请实现标记为 <code>TODO</code> 的函数，评测时会自动补充 main 函数和头文件完成输入输出。</span>
                  </div>
                ) : null}
                <Editor
                  loading={editorLoading}
                  key={`solve-editor-${problemId}-${editorBootKey}`}
                  height="100%"
                  language={editorLanguage}
                  defaultValue={code}
                  onChange={(value) => { if (value !== codeRef.current) markEdited(); codeRef.current = value ?? ''; }}
                  theme={theme === 'dark' ? 'vs-dark' : 'edu-light'}
                  options={editorOptions}
                  beforeMount={(monaco) => {
                    monaco.editor.defineTheme('edu-light', {
                      base: 'vs',
                      inherit: true,
                      rules: [
                        { token: 'keyword', foreground: 'c678dd' },
                        { token: 'type', foreground: '56b6c2' },
                        { token: 'function', foreground: '61afef' },
                        { token: 'string', foreground: '98c379' },
                        { token: 'comment', foreground: '5c6370', fontStyle: 'italic' },
                        { token: 'number', foreground: 'd19a66' },
                      ],
                      colors: {
                        'editor.background': '#ffffff',
                        'editor.foreground': '#2b3138',
                        'editorLineNumber.foreground': '#5a6473',
                        'editorLineNumber.activeForeground': '#4b4fd6',
                        'editor.lineHighlightBackground': '#f7f8ff',
                      },
                    });
                  }}
                  onMount={(editor, monaco) => {
                    monacoEditorRef.current = editor;
                    editor.onDidDispose(() => {
                      if (monacoEditorRef.current !== editor) return;
                      monacoEditorRef.current = null;
                      setEditorReady(false);
                    });
                    if (editor.getValue() !== codeRef.current) editor.setValue(codeRef.current);
                    if (theme === 'light') monaco.editor.setTheme('edu-light');
                    setEditorReady(true);
                    (window as unknown as { __editor?: MonacoEditorInstance }).__editor = editor;
                  }}
                />
                  </>
                )}
              </div>
            ) : (
              <div className="editor-detail-pane">
                {historyDetail.failed ? (
                  <SubmissionFailure error={historyDetail.error} retry={historyDetail.retry} />
                ) : historySubmission && !historyDetail.detail ? (
                  <Skeleton layout="submission" label="正在加载历史提交" />
                ) : historyDetail.detail ? (
                  <SubmissionDetailPanel
                    key={historyDetail.detail.id}
                    submission={historyDetail.detail}
                    problemNo={problemNo}
                    title="历史提交详情"
                    code={historyCode}
                    codeError={historyDetail.codeError}
                    onRetryCode={historyDetail.retryCode}
                    problem={problem}
                    onReuse={() => {
                      if (!historyCode) return toast('error', '无法查看代码');
                      replaceCode(historyCode);
                      setRightTab('editor');
                      setHistorySubmission(null);
                      toast('success', '已复用该次提交代码');
                    }}
                  />
                ) : (
                  <EmptyState title="未打开历史提交" detail="从左侧提交记录点击详情后会在这里展示。" />
                )}
              </div>
            )}

            {rightTab === 'editor' && consoleOpen ? (
              <>
                <ConsoleResizeHandle
                  resizingV={resizingV}
                  onPointerDown={startResizeConsole}
                  onDoubleClick={() => setConsoleHeight(clampH(CONSOLE_DEFAULT_HEIGHT))}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowUp') { event.preventDefault(); setConsoleHeight((h) => clampH(h + 24)); }
                    if (event.key === 'ArrowDown') { event.preventDefault(); setConsoleHeight((h) => clampH(h - 24)); }
                  }}
                />
                <div className="console" style={{ height: consoleHeight, flex: 'none' }}>
                  <div className="ctabs">
                    {isBlank ? null : (
                      <button className={`ctab ${consoleTab === 'cases' ? 'active' : ''}`} onClick={() => setConsoleTab('cases')}><SquareTerminal />测试用例</button>
                    )}
                    <button className={`ctab ${consoleTab === 'result' ? 'active' : ''}`} onClick={() => setConsoleTab('result')}><CircleCheck />{isBlank ? streaming.lastSubmission?.verdict === 'SUBMITTED' ? '提交状态' : '判分结果' : '测试结果'}</button>
                    <div className="sp" />
                    <button className="ed-tool" title="收起" onClick={() => setConsoleOpen(false)}><ChevronDown /></button>
                  </div>
                  <div className="cbody">
                    {isBlank ? (
                      streaming.lastSubmission ? (
                        <BlankVerdict submission={streaming.lastSubmission} />
                      ) : (
                        <div className="console-empty compact">
                          <NotebookPen />
                          <b>尚未提交</b>
                          <span>输入答案后点击"提交"查看结果</span>
                        </div>
                      )
                    ) : (
                      <RunConsolePanelWrapper
                        run={run}
                        consoleTab={consoleTab}
                        running={run.runningSample}
                        cases={consoleCases}
                        activeCase={activeConsoleCase}
                        onSelectCase={setActiveCase}
                        summary={runSummary}
                      />
                    )}
                  </div>
                </div>
              </>
            ) : null}

            {rightTab === 'editor' ? (
              <div className="ed-foot">
                <span className={`note ${solveMode}`}><ShieldAlert />{isAdminTest ? '验题提交不会计入比赛榜单、题目统计或选手提交记录。' : submitRejectReason ?? problemContextNote(solveMode)}</span>
                <div className="sp" />
                {!anonymousViewer && autoSave && draftState !== 'idle' && (
                  <span className="draft-status" role="status">
                    {draftState === 'failed' ? draftError || <button onClick={markEdited}>未同步，重试</button>
                      : draftState === 'pending' ? '保存中…' : '已同步'}
                  </span>
                )}
                {!consoleOpen ? <Button className="btn-ghost" icon={<Terminal />} onClick={() => setConsoleOpen(true)}>控制台</Button> : null}
                {isBlank ? null : (
                  <Button
                    className="btn-ghost"
                    disabled={actionsDisabled}
                    icon={<Play />}
                    onClick={() => {
                      if (anonymousViewer) {
                        sessionStorage.setItem('auth_redirect_after_login', currentAppRoute());
                        navigate('/login');
                        return;
                      }
                      if (!canSubmitInContext) {
                        toast('info', submitRejectReason ?? '当前场景不可运行');
                        return;
                      }
                      void run.runSample();
                    }}
                  >
                    {anonymousViewer ? '登录后运行' : run.runningSample ? '运行中' : '运行'}
                  </Button>
                )}
                <Button className="btn-primary" disabled={actionsDisabled} icon={<Upload />} onClick={wrappedSubmit}>
                  {anonymousViewer ? '登录后提交' : streaming.submitting ? (isBlank ? '判分中' : '评测中') : isAdminTest ? '验题提交' : '提交'}
                </Button>
              </div>
            ) : null}
          </div>
        </section>
      </div>

      <EditorSettingsModal
        open={settingsOpen}
        autoSave={autoSave}
        vimMode={vimMode}
        fontSize={fontSize}
        language={language}
        allowedLanguages={allowedLanguages}
        onChangeAutoSave={setAutoSave}
        onChangeVimMode={setVimMode}
        onChangeFontSize={setFontSize}
        onChangeLanguage={updateLanguage}
        onClose={() => setSettingsOpen(false)}
        onSave={() => {}}
        toast={toast}
      />

      <Modal
        title="确认交卷"
        open={handInOpen}
        onClose={() => { if (!handInBusy) setHandInOpen(false); }}
        footer={(
          <>
            <Button className="btn-ghost" disabled={handInBusy} onClick={() => setHandInOpen(false)}>继续答题</Button>
            <Button className="btn-danger" disabled={handInBusy} onClick={() => {
              if (!contextId || !problem) return;
              // 与心跳同键：课程考试 contextId=assignment id，须用活动 id 避免生成第二个客户端身份
              const storageKey = `contest-exam-client:${examContextId}`;
              const clientInstanceId = localStorage.getItem(storageKey) || crypto.randomUUID();
              localStorage.setItem(storageKey, clientInstanceId);
              setHandInBusy(true);
              api.handInContestExam(examContextId!, {
                clientInstanceId,
                currentProblemId: String(problem.id).replace(/^P/i, ''),
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                language: navigator.language,
                screen: { width: window.screen.width, height: window.screen.height },
              }).then(() => {
                examSessionEndedNotified.current = true; // 手动交卷已提示，跳过自动收卷提示
                setExamSessionEnded(true);
                setHandInOpen(false);
                toast('success', '已交卷，考试会话已结束');
                navigate(contextListHref);
              }).catch((error) => {
                toast('error', error instanceof Error ? error.message : '交卷失败');
              }).finally(() => setHandInBusy(false));
            }}>确认交卷</Button>
          </>
        )}
      >
        <p className="muted">交卷后将无法继续作答或再次进入本场考试工作台。请确认所有题目均已提交。</p>
      </Modal>
    </div>
  );
}

// ── 子组件（solvePage 特有，局部复用） ──

function ConsoleResizeHandle(props: {
  resizingV: boolean;
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onDoubleClick: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      className={`v-resize-handle ${props.resizingV ? 'dragging' : ''}`}
      role="separator"
      aria-label="调整控制台高度"
      tabIndex={0}
      onPointerDown={props.onPointerDown}
      onDoubleClick={props.onDoubleClick}
      onKeyDown={props.onKeyDown}
    />
  );
}

function RunConsolePanelWrapper(props: {
  run: ReturnType<typeof useRunConsole>;
  consoleTab: 'result' | 'cases';
  running: boolean;
  cases: import('../../shared/types').TestcaseResult[];
  activeCase?: import('../../shared/types').TestcaseResult;
  onSelectCase: (tcIndex: number) => void;
  summary: { timeMs?: number; memoryKb?: number; passed: number; total: number } | null;
}) {
  const { run, consoleTab, running, cases, activeCase, onSelectCase, summary } = props;

  // 正在连接 SSE 流：提示连接中
  if (run.expired) return <div role="status" className="card-pad">运行结果已过期，可重新运行样例。</div>;
  if (run.subView?.isConnecting && !run.lastRun && !run.streamingResult) {
    return (
      <div className="console-empty">
        <Loader className="spin" />
        <b>连接判题流...</b>
        <span>正在接收实时运行结果。</span>
      </div>
    );
  }
  // 优先展示 streaming final → lastRun → null
  const display = run.streamingResult ?? run.lastRun;
  return (
    <RunConsolePanel
      tab={consoleTab}
      running={running}
      result={display}
      cases={display?.testcaseResults?.length ? display.testcaseResults : cases}
      activeCase={activeCase}
      onSelectCase={onSelectCase}
      summary={display ? resultSummary(display) : summary}
    />
  );
}

function BlankVerdict({ submission }: { submission: Submission }) {
  if (submission.verdict === 'SUBMITTED') {
    return (
      <>
        <div className="verdict pe">
          <CircleCheck />
          <span className="big">已提交</span>
          <span className="sub">封榜期间，结果将在解封后显示</span>
        </div>
        <div className="runstat">
          <div className="it">结果<b>暂不公开</b></div>
          <div className="it">得分<b>- 分</b></div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className={`verdict ${submission.verdict === 'AC' ? 'ok' : 'bad'}`}>
        <CircleCheck />
        <span className="big">{submission.verdict === 'AC' ? '通过' : '未通过'}</span>
        <span className="sub">字符串比对 · {submission.score} 分</span>
      </div>
      <div className="runstat">
        <div className="it">结果<b>{submission.verdict === 'AC' ? '答案正确' : '答案错误'}</b></div>
        <div className="it">得分<b>{submission.score} 分</b></div>
      </div>
    </>
  );
}

function FileText() {
  return <FileTextSvg />;
}

function FileTextSvg() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ verticalAlign: '-2px' }}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /><polyline points="10 9 9 9 8 9" />
    </svg>
  );
}

function Lightbulb() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ verticalAlign: '-2px' }}>
      <path d="M9 18h6" /><path d="M10 22h4" /><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14" />
    </svg>
  );
}

// ── 纯函数 helper ──

function toEditorLanguage(display: string, problemType?: string) {
  if (problemType === 'blank') return 'plaintext';
  if (display.includes('C++')) return 'cpp';
  if (display === 'C') return 'c';
  if (display.includes('Java')) return 'java';
  if (display.includes('Python')) return 'python';
  if (display === 'Go') return 'go';
  return 'plaintext';
}

function buildEditorOptions(fontSize: number, problemType?: string) {
  const blank = problemType === 'blank';
  return {
    fontSize,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    automaticLayout: true,
    tabSize: 4,
    wordWrap: blank ? 'on' : 'off',
    lineNumbers: blank ? 'off' : 'on',
    renderLineHighlight: blank ? 'none' : 'all',
    padding: { top: 16, bottom: 16 },
    scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
    quickSuggestions: !blank,
    suggestOnTriggerCharacters: !blank,
    parameterHints: { enabled: !blank },
    folding: !blank,
    glyphMargin: !blank,
  } as const;
}

