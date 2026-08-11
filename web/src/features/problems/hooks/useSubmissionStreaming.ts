import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../shared/api';
import type { AckView, Problem, Submission, TestcaseResult } from '../../../shared/types';
import { useJudgeStreamView } from '../stream/useJudgeStream';
import { JUDGER_KEY_MAP } from '../utils/code';
import type { ProblemMode } from '../utils/routing';
import { mergeCasePlaceholders } from '../utils/submission';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/**
 * 提交 + SSE 实时判题流。
 * - 提交成功 → 立刻构造 placeholder Submission（judgeStatus=running）进入加载动画
 * - 流式 case pill 随 testcase event 更新
 * - finalEvent 到达 → 固化最终 Submission + 拉代码 + 刷新提交列表 + toast
 *
 * 暴露 setSubmissions 让调用方在 final 后更新列表（避免 effect 重跑）。
 */
export function useSubmissionStreaming(opts: {
  problem: Problem | null;
  user: { id: string };
  solveMode: ProblemMode;
  contextId?: string;
  language: string;
  getCode: () => string;
  toast: ToastFn;
  /** 刷新提交列表回调 */
  onRefreshSubmissions: () => void;
  onUpsertSubmission?: (submission: Submission) => void;
}) {
  const { problem, user, solveMode, contextId, language, getCode, toast, onRefreshSubmissions, onUpsertSubmission } = opts;

  const [submitting, setSubmitting] = useState(false);
  const [lastSubmission, setLastSubmission] = useState<Submission | null>(null);
  const [lastSubmissionCode, setLastSubmissionCode] = useState<string | null>(null);
  const [placeholderSubmission, setPlaceholderSubmission] = useState<Submission | null>(null);
  const [activeSubmissionId, setActiveSubmissionId] = useState<string | null>(null);
  const [runState, setRunState] = useState<'idle' | 'running' | 'passed' | 'failed'>('idle');

  const streamingCasesRef = useRef<Map<number, TestcaseResult>>(new Map());
  const lastActiveSubmissionIdRef = useRef<string | null>(null);

  // 切题：清空提交流与详情，避免旧题提交/判题态串题
  useEffect(() => {
    setSubmitting(false);
    setLastSubmission(null);
    setLastSubmissionCode(null);
    setPlaceholderSubmission(null);
    setActiveSubmissionId(null);
    setRunState('idle');
    streamingCasesRef.current = new Map();
    lastActiveSubmissionIdRef.current = null;
  }, [problem?.id]);

  const subView = useJudgeStreamView({
    targetId: activeSubmissionId ?? '',
    kind: 'submit',
    enabled: !!activeSubmissionId,
  });

  // 流式 status/case 累积到 placeholderSubmission，并同步提交记录列表。
  useEffect(() => {
    if (!activeSubmissionId) return;
    if (subView.judgeStatus === 'queued' || subView.judgeStatus === 'compiling' || subView.judgeStatus === 'running') {
      setPlaceholderSubmission(prev => {
        const base = prev ?? {
          id: activeSubmissionId,
          userId: user.id,
          problemId: problem?.id ?? '',
          contextType: solveMode,
          contextId,
          language,
          codeLength: 0,
          verdict: 'PENDING',
          score: 0,
          judgeStatus: subView.judgeStatus,
          problemVersionNo: problem?.versionNo ?? 1,
          testdataVersion: problem?.testcaseVersion ?? 1,
          ip: '127.0.0.1',
          submittedAt: new Date().toISOString(),
          testcaseResults: [],
        };
        const received = subView.testcaseEvents.map(tc => ({
          tcIndex: tc.tcIndex,
          verdict: tc.verdict,
          score: tc.score,
          timeMs: tc.timeMs,
          memoryKb: tc.memoryKb,
          isSample: tc.isSample,
          input: tc.input,
          expected: tc.expected,
          output: tc.output,
          error: tc.error,
        }));
        streamingCasesRef.current = new Map(received.map((item) => [item.tcIndex, item]));
        const total = subView.total || received.length || base.testcaseResults?.length || 0;
        const next = { ...base, judgeStatus: subView.judgeStatus, testcaseResults: mergeCasePlaceholders(total, received) };
        onUpsertSubmission?.(next);
        return next;
      });
    }
  }, [subView.testcaseEvents, subView.judgeStatus, subView.total, activeSubmissionId, user.id, problem?.id, problem?.versionNo, problem?.testcaseVersion, solveMode, contextId, language, onUpsertSubmission]);

  // finalEvent → 固化最终 Submission + 拉代码 + 刷新列表 + toast
  useEffect(() => {
    if (!subView.finalEvent || !activeSubmissionId) return;
    if (lastActiveSubmissionIdRef.current === activeSubmissionId) return;
    lastActiveSubmissionIdRef.current = activeSubmissionId;
    const fe = subView.finalEvent;
    const finalCases = mergeCasePlaceholders(
      subView.total || fe.testcases?.length || streamingCasesRef.current.size,
      fe.testcases ?? Array.from(streamingCasesRef.current.values()),
      placeholderSubmission?.testcaseResults ?? [],
    );
    const submission: Submission = {
      id: activeSubmissionId,
      userId: user.id,
      problemId: problem?.id ?? '',
      contextType: solveMode,
      contextId,
      language,
      codeLength: 0,
      verdict: (fe.verdict === 'PENDING' ? 'SUBMITTED' : fe.verdict) as Submission['verdict'],
      score: fe.score ?? 0,
      timeMs: fe.totalTimeMs,
      memoryKb: fe.maxMemoryKb,
      compileOutput: fe.compileOutput,
      judgeStatus: 'finished',
      problemVersionNo: problem?.versionNo ?? 1,
      testdataVersion: problem?.testcaseVersion ?? 1,
      judgeNodeId: fe.judgeNodeId,
      ip: '127.0.0.1',
      submittedAt: placeholderSubmission?.submittedAt ?? new Date().toISOString(),
      judgedAt: fe.finishedAt,
      testcaseResults: finalCases.map((tc) => ({
        tcIndex: tc.tcIndex,
        verdict: tc.verdict,
        score: tc.score,
        timeMs: tc.timeMs,
        memoryKb: tc.memoryKb,
        isSample: tc.isSample,
        input: tc.input,
        expected: tc.expected,
        output: tc.output,
        error: tc.error,
      })),
    };
    setLastSubmission(submission);
    onUpsertSubmission?.(submission);
    setPlaceholderSubmission(null);
    streamingCasesRef.current = new Map();
    onRefreshSubmissions();
    api.getSubmissionCode(activeSubmissionId).then(setLastSubmissionCode).catch(() => setLastSubmissionCode(null));
    setActiveSubmissionId(null);
  }, [subView.finalEvent, activeSubmissionId, user.id, problem?.id, problem?.versionNo, problem?.testcaseVersion, solveMode, contextId, language, placeholderSubmission?.submittedAt, onRefreshSubmissions, onUpsertSubmission]);

  /** 提交代码 */
  const submitCode = useCallback(async (): Promise<boolean> => {
    if (!problem) return false;
    const currentCode = getCode();
    if (problem.type === 'blank' && !currentCode.trim()) {
      toast('error', '请先在作答区填写答案');
      return false;
    }
    setSubmitting(true);
    setRunState('running');
    streamingCasesRef.current = new Map();
    lastActiveSubmissionIdRef.current = null;
    setLastSubmission(null);
    setLastSubmissionCode(currentCode);
    setActiveSubmissionId(null);
    const localSubmittedAt = new Date().toISOString();
    const localPlaceholder: Submission = {
      id: `local-${localSubmittedAt}`,
      userId: user.id,
      problemId: problem.id,
      contextType: solveMode,
      contextId,
      language,
      codeLength: currentCode.length,
      verdict: 'PENDING',
      score: 0,
      judgeStatus: 'queued',
      problemVersionNo: problem.versionNo ?? 1,
      testdataVersion: problem.testcaseVersion ?? 1,
      ip: '127.0.0.1',
      submittedAt: localSubmittedAt,
      testcaseResults: [],
    };
    setPlaceholderSubmission(localPlaceholder);
    try {
      const result = await api.submit(
        problem.id,
        solveMode,
        contextId,
        problem.type === 'blank' ? undefined : JUDGER_KEY_MAP[language] || language,
        problem.type === 'blank' ? undefined : currentCode,
        problem.type === 'blank' ? currentCode : undefined,
      );
      if ('streamToken' in result && 'streamEndpoint' in result) {
        const ack = result as AckView;
        const placeholder: Submission = {
          id: ack.targetId!,
          userId: user.id,
          problemId: problem?.id ?? '',
          contextType: solveMode,
          contextId,
          language,
          codeLength: 0,
          verdict: 'PENDING',
          score: 0,
          judgeStatus: ack.judgeStatus,
          problemVersionNo: problem?.versionNo ?? 1,
          testdataVersion: problem?.testcaseVersion ?? 1,
          ip: '127.0.0.1',
          submittedAt: localSubmittedAt,
          testcaseResults: [],
        };
        setPlaceholderSubmission(placeholder);
        onUpsertSubmission?.(placeholder);
        setActiveSubmissionId(ack.targetId!);
        api.getSubmissionCode(ack.targetId!).then(setLastSubmissionCode).catch(() => {});
        return true;
      }
      // 同步短路径（如 blank 题）
      const submission = result as Submission;
      setRunState(submission.verdict === 'AC' ? 'passed' : 'failed');
      setLastSubmission(submission);
      setPlaceholderSubmission(null);
      api.getSubmissionCode(submission.id).then(setLastSubmissionCode).catch(() => setLastSubmissionCode(null));
      onRefreshSubmissions();
      return true;
    } catch (error) {
      setRunState('failed');
      setPlaceholderSubmission(null);
      toast('error', error instanceof Error ? error.message : '提交失败');
      return false;
    } finally {
      setSubmitting(false);
    }
  }, [problem, solveMode, contextId, language, user.id, getCode, toast, onRefreshSubmissions, onUpsertSubmission]);

  return {
    submitting,
    runState,
    lastSubmission,
    lastSubmissionCode,
    setLastSubmissionCode,
    placeholderSubmission,
    activeSubmissionId,
    subView,
    submitCode,
    // 暴露内部 ref 以便有使用场景
    streamingCasesRef,
  };
}
