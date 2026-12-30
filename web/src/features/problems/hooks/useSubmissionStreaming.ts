import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../shared/api';
import { ApiError } from '../../../shared/api/http';
import type { AckView, Problem, Submission } from '../../../shared/types';
import { useJudgeStreamView } from '../stream/useJudgeStream';
import { toJudgerKey } from '../utils/code';
import type { ProblemMode } from '../utils/routing';
import { mergeCasePlaceholders } from '../utils/submission';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;
type Receipt = { submission: Submission; ticket?: string };
const stopReasons: Record<number, string> = {
  401: '登录已过期，请重新登录后查看',
  403: '当前无权查看这次提交',
  404: '未找到这次提交',
};

export function useSubmissionStreaming(opts: {
  problem: Problem | null;
  user: { id: string };
  solveMode: ProblemMode;
  contextId?: string;
  language: string;
  getCode: () => string;
  toast: ToastFn;
  onRefreshSubmissions: () => void;
  onUpsertSubmission?: (submission: Submission) => void;
}) {
  const { problem, user, solveMode, contextId, language, getCode, toast } = opts;
  const callbacks = useRef(opts);
  callbacks.current = opts;
  const [submitting, setSubmitting] = useState(false);
  const [lastSubmission, setLastSubmission] = useState<Submission | null>(null);
  const [lastSubmissionCode, setLastSubmissionCode] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [recovery, setRecovery] = useState<'idle' | 'checking' | 'paused'>('idle');
  const [stopReason, setStopReason] = useState('');
  const [runState, setRunState] = useState<'idle' | 'running' | 'passed' | 'failed'>('idle');
  const generation = useRef(0);
  const active = useRef<string | null>(null);
  const busy = useRef(false);
  const uncertain = useRef<{ code: string; language: string; requestId: string } | null>(null);
  const id = receipt?.submission.id;

  useLayoutEffect(() => {
    setSubmitting(false);
    setLastSubmission(null);
    setLastSubmissionCode(null);
    setReceipt(null);
    setRecovery('idle');
    setStopReason('');
    setRunState('idle');
    return () => {
      generation.current++;
      uncertain.current = null;
      busy.current = false;
      active.current = null;
    };
  }, [problem?.id, user.id, solveMode, contextId]);

  const stream = useJudgeStreamView({
    targetId: id ?? '', kind: 'submit', initialTicket: receipt?.ticket,
    enabled: !!id && !stopReason && recovery !== 'paused',
  });
  const placeholderSubmission = useMemo(() => {
    if (!receipt) return null;
    if (stopReason) return receipt.submission;
    return {
      ...receipt.submission, judgeStatus: stream.judgeStatus,
      testcaseResults: mergeCasePlaceholders(stream.total || stream.testcaseEvents.length, stream.testcaseEvents),
    };
  }, [receipt, stopReason, stream.judgeStatus, stream.total, stream.testcaseEvents]);

  useEffect(() => {
    if (placeholderSubmission && active.current === id && !stream.hasFinal) {
      callbacks.current.onUpsertSubmission?.(placeholderSubmission);
    }
  }, [placeholderSubmission, id, stream.hasFinal]);

  const finish = useCallback((result: Submission) => {
    if (active.current !== result.id) return;
    active.current = null;
    setReceipt(null);
    setRecovery('idle');
    setRunState(result.verdict === 'SUBMITTED' ? 'idle' : result.verdict === 'AC' ? 'passed' : 'failed');
    setLastSubmission(result);
    callbacks.current.onUpsertSubmission?.(result);
    callbacks.current.onRefreshSubmissions();
  }, []);

  useEffect(() => {
    const final = stream.finalEvent;
    if (!receipt || !final?.verdict || stopReason) return;
    const base = { ...receipt.submission, judgeStatus: 'finished' };
    if (final.verdict === 'PENDING' || final.verdict === 'SUBMITTED') {
      finish({ ...base, verdict: 'SUBMITTED', testcaseResults: [] });
      return;
    }
    finish({
      ...base, verdict: final.verdict, score: final.score, timeMs: final.totalTimeMs,
      memoryKb: final.maxMemoryKb, compileOutput: final.compileOutput,
      judgeNodeId: final.judgeNodeId, judgedAt: final.finishedAt,
      testcaseResults: final.testcases ?? stream.testcaseEvents,
    });
  }, [receipt, stream.finalEvent, stream.testcaseEvents, stopReason, finish]);

  // SSE 与详情共用一个终态入口。断流立即补查，连接无进展时也能收敛。
  useEffect(() => {
    if (!id || stopReason || recovery !== 'idle' || stream.hasFinal) return;
    const check = () => { if (active.current === id) setRecovery('checking'); };
    if (stream.state === 'backoff' || stream.state === 'fatal') { check(); return; }
    const resume = () => { if (!document.hidden) check(); };
    const timer = window.setTimeout(check, 12000);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, [id, stopReason, recovery, stream.hasFinal, stream.state, stream.done, stream.testcaseEvents]);

  useEffect(() => {
    if (!id || recovery !== 'checking' || stopReason) return;
    const controller = new AbortController();
    let timer: number | undefined;
    let inFlight = false;
    let attempts = 0;
    const current = () => !controller.signal.aborted && active.current === id;
    const check = async () => {
      if (!current() || inFlight || document.hidden) return;
      window.clearTimeout(timer);
      inFlight = true;
      try {
        const result = await api.getSubmission(id, controller.signal);
        if (!current()) return;
        if (result?.id === id && result.verdict && result.verdict !== 'PENDING') {
          finish(result);
          return;
        }
      } catch (error) {
        if (!current()) return;
        if (error instanceof ApiError && stopReasons[error.status]) {
          active.current = null;
          setStopReason(stopReasons[error.status]);
          setLastSubmissionCode(null);
          setRecovery('idle');
          callbacks.current.onRefreshSubmissions();
          return;
        }
      } finally {
        inFlight = false;
      }
      if (++attempts >= 10) { setRecovery('paused'); return; }
      const delay = Math.min(15000, 1000 * 2 ** attempts);
      timer = window.setTimeout(check, delay + Math.random() * 300);
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    void check();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
    };
  }, [id, recovery, stopReason, finish]);

  const submitCode = useCallback(async (): Promise<boolean | undefined> => {
    if (!problem || busy.current) return;
    const code = getCode();
    const blank = problem.type === 'blank';
    if (blank && !code.trim()) { toast('error', '请先在作答区填写答案'); return false; }
    const seq = ++generation.current;
    busy.current = true;
    active.current = null;
    setSubmitting(true);
    setReceipt(null);
    setStopReason('');
    setRecovery('idle');
    setRunState('running');
    setLastSubmission(null);
    setLastSubmissionCode(code);
    const submittedAt = new Date().toISOString();
    try {
      const previous = uncertain.current;
      const requestId = previous && previous.code === code && previous.language === language
        ? previous.requestId : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
      uncertain.current = { code, language, requestId };
      const result = await api.submit(problem.id, solveMode, contextId, blank ? undefined : toJudgerKey(language),
        blank ? undefined : code, blank ? code : undefined, requestId);
      if (generation.current !== seq) return;
      const ack = result as AckView;
      const target = ack.targetId ?? ack.submissionId;
      if (target) {
        active.current = target;
        setReceipt({ ticket: ack.streamToken, submission: {
          id: target, userId: user.id, problemId: problem.id, contextType: solveMode, contextId,
          language, codeLength: code.length, submittedAt, verdict: 'PENDING',
          judgeStatus: ack.judgeStatus ?? 'queued', testcaseResults: [],
          problemVersionNo: problem.versionNo, testdataVersion: problem.testcaseVersion,
        } });
      } else {
        const submission = result as Submission;
        if (!submission.id) throw new Error('回执不完整，请先查看提交记录');
        active.current = submission.id;
        finish(submission);
      }
      uncertain.current = null;
      return true;
    } catch (error) {
      if (generation.current !== seq) return;
      if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408) uncertain.current = null;
      setRunState('failed');
      toast('error', error instanceof Error ? error.message : '提交失败');
      return false;
    } finally {
      if (generation.current === seq) { busy.current = false; setSubmitting(false); }
    }
  }, [problem, solveMode, contextId, language, user.id, getCode, toast, finish]);

  return {
    submitting, runState, lastSubmission, lastSubmissionCode, setLastSubmissionCode, placeholderSubmission,
    activeSubmissionId: id, subView: stream, submitCode, recovery, stopReason,
    retry: () => setRecovery('checking'),
  };
}
