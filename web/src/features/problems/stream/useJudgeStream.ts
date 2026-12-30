import { BASE_URL } from '../../../shared/api/http';
/**
 * useJudgeStream — subscribe to the backend's SSE judge-progress stream for one submission/run.
 *
 * Flow:
 *   1. POST /api/submissions/{id}/stream-token (or {runId}/stream-token) → ticket
 *   2. GET  /api/submissions/{id}/stream?ticket=xxx  → EventSource SSE
 *
 * On first connect, the backend sends "catchup" testcase events for any already-judged
 * points (so reconnect doesn't lose progress), then streams live updates until "final".
 *
 * Reconnect: exponential backoff (1s, 2s, 4s, 8s, 16s capping at 30s). No more than 5 retries in a row,
 * after which we surface a fatal error onSurface and let the caller decide (typically the caller
 * falls back to polling the GET /api/submissions/:id endpoint).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FinalEvent, StatusEvent, TestcaseEvent } from '../../../shared/types';
import { api } from '../../../shared/api/endpoints';

export type JudgeStreamEvent =
  | { kind: 'status';  data: StatusEvent }
  | { kind: 'testcase'; data: TestcaseEvent }
  | { kind: 'final';   data: FinalEvent }
  | { kind: 'error';   error: Error }
  | { kind: 'comment'; comment: string };

export interface UseJudgeStreamOpts {
  /** submissionId or runId */
  targetId: string;
  /** 'submit' | 'run' (which endpoint to use) */
  kind: 'submit' | 'run';
  /** disabled (don't subscribe yet) */
  enabled?: boolean;
  initialTicket?: string;
  /** invoked for every SSE event, in arrival order */
  onEvent?: (e: JudgeStreamEvent) => void;
  /** fatal (exhausted retries, 401/403 ticket invalid, etc.) */
  onError?: (err: Error) => void;
  /** connection established / re-established */
  onOpen?: () => void;
}

const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30_000;
const MAX_RETRIES = 5;

/**
 * Hook 返回值。
 * <ul>
 *   <li>subscribe() — 启动（自动在 enabled + targetId 变化时调用）</li>
 *   <li>close()    — 立刻关闭 SSE 连接（不再重连）</li>
 *   <li>state      — 'idle' | 'connecting' | 'open' | 'backoff' | 'closed' | 'fatal'</li>
 *   <li>retries    — 已连续重连次数（用于 UI 显示）</li>
 * </ul>
 */
export function useJudgeStream(opts: UseJudgeStreamOpts) {
  const { targetId, kind, enabled = true, onEvent, onError, onOpen } = opts;

  const [state, setState] = useState<'idle' | 'connecting' | 'open' | 'backoff' | 'closed' | 'fatal'>('idle');
  const [retries, setRetries] = useState(0);

  // Refs to always read the latest value inside setInterval/setTimeout / EventSource handlers
  const onEventRef = useRef(onEvent);
  const onErrorRef  = useRef(onError);
  const onOpenRef   = useRef(onOpen);
  onEventRef.current = onEvent;
  onErrorRef.current  = onError;
  onOpenRef.current   = onOpen;

  const esRef = useRef<EventSource | null>(null);
  const retriesRef = useRef(0);
  const closedByUserRef = useRef(false);
  const backoffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const streamSeqRef = useRef(0);
  const startRef = useRef<() => Promise<void>>(async () => {});
  const ticketUsedFor = useRef<string | null>(null);

  /** 工具：发出事件给外部回调 */
  const emitEvent = useCallback((e: JudgeStreamEvent) => {
    onEventRef.current?.(e);
  }, []);

  /** 立刻关闭 SSE 资源和重连定时器。 */
  const close = useCallback(() => {
    streamSeqRef.current += 1;
    closedByUserRef.current = true;
    if (backoffTimerRef.current) { clearTimeout(backoffTimerRef.current); backoffTimerRef.current = null; }
    if (esRef.current) { esRef.current.close(); esRef.current = null; }
    setState('closed');
  }, []);

  /** 后退重连 */
  const scheduleReconnect = useCallback(() => {
    if (closedByUserRef.current) return;
    if (retriesRef.current >= MAX_RETRIES) {
      setState('fatal');
      onErrorRef.current?.(new Error('SSE 连接失败，已达重连上限'));
      return;
    }
    const backoff = Math.min(INITIAL_BACKOFF_MS * (1 << retriesRef.current), MAX_BACKOFF_MS);
    retriesRef.current += 1;
    setRetries(retriesRef.current);
    setState('backoff');
    backoffTimerRef.current = setTimeout(() => {
      backoffTimerRef.current = null;
      if (!closedByUserRef.current) void startRef.current();
    }, backoff);
  }, []);

  /** 核心：先拿 ticket，再开 EventSource。 */
  const start = useCallback(async () => {
    if (!targetId) return;
    if (closedByUserRef.current) return;
    const streamSeq = streamSeqRef.current + 1;
    streamSeqRef.current = streamSeq;
    if (backoffTimerRef.current) { clearTimeout(backoffTimerRef.current); backoffTimerRef.current = null; }
    if (esRef.current) { esRef.current.close(); esRef.current = null; }
    setState('connecting');

    let ticket = '';
    try {
      if (opts.initialTicket && ticketUsedFor.current !== targetId) {
        ticketUsedFor.current = targetId;
        ticket = opts.initialTicket;
      } else ticket = kind === 'submit'
        ? await api.issueSubmissionStreamToken(targetId)
        : await api.issueRunStreamToken(targetId);
    } catch (e) {
      if (closedByUserRef.current || streamSeqRef.current !== streamSeq) return;
      const err = e instanceof Error ? e : new Error('签发 stream ticket 失败');
      emitEvent({ kind: 'error', error: err });
      setState('fatal');
      onErrorRef.current?.(err);
      return;
    }
    if (closedByUserRef.current || streamSeqRef.current !== streamSeq) return;

    const url = kind === 'submit'
      ? `/api/submissions/${targetId}/stream?ticket=${encodeURIComponent(ticket)}&catchup=true`
      :     `/api/run/${targetId}/stream?ticket=${encodeURIComponent(ticket)}`;

    let es: EventSource;
    try {
      es = new EventSource(BASE_URL + url);
    } catch (e) {
      if (closedByUserRef.current || streamSeqRef.current !== streamSeq) return;
      const err = e instanceof Error ? e : new Error('EventSource 初始化失败');
      emitEvent({ kind: 'error', error: err });
      scheduleReconnect();
      return;
    }
    esRef.current = es;

    es.onopen = () => {
      if (closedByUserRef.current || streamSeqRef.current !== streamSeq) return;
      setState('open');
      onOpenRef.current?.();
    };

    // Note: SSE 事件名 = status / testcase / final；未指定名称的默认走 onmessage（跳过）
    es.addEventListener('status', (ev) => {
      if (closedByUserRef.current || streamSeqRef.current !== streamSeq) return;
      try { emitEvent({ kind: 'status',  data: JSON.parse((ev as MessageEvent).data) }); } catch { /* skip */ }
    });
    es.addEventListener('testcase', (ev) => {
      if (closedByUserRef.current || streamSeqRef.current !== streamSeq) return;
      try { emitEvent({ kind: 'testcase', data: JSON.parse((ev as MessageEvent).data) }); } catch { /* skip */ }
    });
    es.addEventListener('final', (ev) => {
      if (closedByUserRef.current || streamSeqRef.current !== streamSeq) return;
      try {
        const data = JSON.parse((ev as MessageEvent).data) as FinalEvent;
        if (!data?.verdict) throw new Error('判题结果不完整');
        emitEvent({ kind: 'final', data });
      } catch {
        es.close();
        scheduleReconnect();
        return;
      }
      // 后端发 final 后即 complete emitter；浏览器不会自动 re-open EventSource
      close();
    });

    es.onerror = () => {
      // EventSource 的 onerror 在断线时触发；浏览器的默认行为是自动重连（会被 ticket 已消费拦截），
      // 所以我们主动 close，再走后退重连 + 重新拿 ticket 的流程
      es.close();
      if (esRef.current === es) esRef.current = null;
      if (closedByUserRef.current || streamSeqRef.current !== streamSeq) return;
      scheduleReconnect();
    };
  }, [targetId, kind, close, emitEvent, scheduleReconnect, opts.initialTicket]);
  startRef.current = start;

  useEffect(() => {
    if (state !== 'open' || !retries) return;
    const timer = window.setTimeout(() => {
      retriesRef.current = 0;
      setRetries(0);
    }, 15000);
    return () => window.clearTimeout(timer);
  }, [state, retries, targetId]);

  // 当 enabled / targetId 变化：关闭旧连接，再开新的
  useEffect(() => {
    if (!enabled || !targetId) { close(); return; }
    closedByUserRef.current = false;
    retriesRef.current = 0;
    setRetries(0);
    void startRef.current();
    return () => { close(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, targetId, kind]);

  return { subscribe: start, close, state, retries, sse: esRef.current };
}

/** 暴露内部 EventSource ref，以便调用方 stop/replace */
export type UseJudgeStreamReturn = ReturnType<typeof useJudgeStream>;

/**
 * 响应式的"最近 N 条 testcaseEvents + status"聚合器（用于 UI 渲染）：
 * 调用方通过 hook 传入 useJudgeStream 的 onEvent，然后 read testcases / status 状态。
 *
 * <p>这个 hook 是 useJudgeStream 的"视图模型"版本——维护 React state 给 UI 直接渲染用。
 */
export interface JudgeStreamViewState {
  judgeStatus: 'queued' | 'compiling' | 'running' | 'finished' | 'failed';
  done: number;
  total: number;
  testcaseEvents: TestcaseResultEventEx[];
  finalEvent: FinalEvent | null;
  hasFinal: boolean;
  isConnecting: boolean;
  reconnects: number;
  /** 第一个错误事件（ticket 无效/网络错误等） */
  fatalError: Error | null;
}

export interface TestcaseResultEventEx {
  tcIndex: number;
  verdict: string;
  score?: number;
  timeMs: number;
  memoryKb: number;
  isSample?: boolean;
  input?: string;
  expected?: string;
  output?: string;
  error?: string;
}

/**
 * 高级 hook：封装成{ view, refetch, close }，solvePage 直接用 view 渲染。
 */
export function useJudgeStreamView(opts: Omit<UseJudgeStreamOpts, 'onEvent' | 'onError' | 'onOpen'> & {
  onFatal?: (err: Error) => void;
}): JudgeStreamViewState & { close: () => void; state: string; } {
  const [judgeStatus, setJudgeStatus] = useState<JudgeStreamViewState['judgeStatus']>('queued');
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const [testcaseEvents, setTestcaseEvents] = useState<TestcaseResultEventEx[]>([]);
  const [finalEvent, setFinalEvent] = useState<FinalEvent | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);
  const [viewTarget, setViewTarget] = useState(opts.targetId);
  const testcaseMap = useRef<Map<number, TestcaseResultEventEx>>(new Map());
  const frame = useRef<number | null>(null);
  const flushCases = useCallback(() => {
    frame.current = null;
    setTestcaseEvents([...testcaseMap.current.values()].sort((a, b) => a.tcIndex - b.tcIndex));
  }, []);

  useEffect(() => {
    setViewTarget(opts.targetId);
    testcaseMap.current = new Map();
    setJudgeStatus('queued');
    setDone(0);
    setTotal(0);
    setTestcaseEvents([]);
    setFinalEvent(null);
    setFatalError(null);
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [opts.targetId, opts.kind]);

  const onEvent = useCallback((e: JudgeStreamEvent) => {
    if (e.kind === 'status') {
      setJudgeStatus(e.data.judgeStatus as JudgeStreamViewState["judgeStatus"]);
      setDone(e.data.done ?? 0);
      setTotal(e.data.total ?? 0);
    }
    else if (e.kind === 'testcase') {
      const existing = testcaseMap.current.get(e.data.tcIndex!);
      // 后到的事件覆盖（判题机的同一 testcase 帧不会重复，防重播保护）
      const merged = { ...existing, ...e.data } as TestcaseResultEventEx;
      testcaseMap.current.set(e.data.tcIndex!, merged);
      frame.current ??= requestAnimationFrame(flushCases);
    } else if (e.kind === 'final') {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      if (e.data.verdict === 'SUBMITTED' || e.data.verdict === 'PENDING') testcaseMap.current.clear();
      flushCases();
      setFinalEvent(e.data);
      setJudgeStatus('finished');
      const finalTotal = e.data.testcases?.length ?? testcaseMap.current.size;
      setDone(finalTotal);
      setTotal(finalTotal);
    } else if (e.kind === 'error') {
      setFatalError(e.error);
    }
  }, [flushCases]);

  const { close, state, retries } = useJudgeStream({
    ...opts,
    onEvent,
    onError: (err) => { setFatalError(err); opts.onFatal?.(err); },
  });

  return {
    judgeStatus: viewTarget === opts.targetId ? judgeStatus : 'queued',
    done: viewTarget === opts.targetId ? done : 0,
    total: viewTarget === opts.targetId ? total : 0,
    testcaseEvents: viewTarget === opts.targetId ? testcaseEvents : [],
    finalEvent: viewTarget === opts.targetId ? finalEvent : null,
    hasFinal: viewTarget === opts.targetId && finalEvent != null,
    isConnecting: state === 'connecting' || state === 'backoff',
    reconnects: retries,
    fatalError: viewTarget === opts.targetId ? fatalError : null,
    close,
    state: viewTarget === opts.targetId ? state : 'idle',
  };
}
