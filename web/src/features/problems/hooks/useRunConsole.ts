import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../shared/api';
import type { AckView, Problem, RunResult, TestcaseResult } from '../../../shared/types';
import { useJudgeStreamView } from '../stream/useJudgeStream';
import { JUDGER_KEY_MAP } from '../utils/code';
import { mergeCasePlaceholders, visibleSampleCases, resultSummary } from '../utils/submission';
import type { ProblemMode } from '../utils/routing';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 前端显示名 → 后端 judger key（包装便于上层直传） */
function toJudgerKey(display: string): string {
  return JUDGER_KEY_MAP[display] || display;
}

/**
 * 运行样例 + SSE 流判题。
 * - 后端返回同步 RunResult → 直接落 lastRun / lastVerdict
 * - 后端返回 AckView → 通过 SSE (/api/run/{id}/stream) 接收实时 case event、final 落结果
 *
 * 运行不落库、不进提交历史；只用于显示样例运行结果。
 */
export function useRunConsole(
  problem: Problem | null,
  language: string,
  getCode: () => string,
  toast: ToastFn,
  opts?: { onSetConsoleTab?: (tab: 'result' | 'cases') => void; solveMode?: ProblemMode; contextId?: string },
) {
  const [lastRun, setLastRun] = useState<RunResult | null>(null);
  const [runningSample, setRunningSample] = useState(false);
  const [runVerdict, setRunVerdict] = useState<'idle' | 'running' | 'passed' | 'failed'>('idle');
  const [activeCase, setActiveCase] = useState(1);
  const [consoleTab, setConsoleTabState] = useState<'result' | 'cases'>('cases');
  const [consoleOpen, setConsoleOpen] = useState(true);
  const setConsoleTab = useCallback((t: 'result' | 'cases') => {
    setConsoleTabState(t);
    opts?.onSetConsoleTab?.(t);
  }, [opts]);

  // 当前 stream 对应的 run id（null 表示无激活流）
  const [runTargetId, setRunTargetId] = useState<string | null>(null);
  const streamFinalizedFor = useRef<string | null>(null);

  // 切题：清空运行结果与流，避免旧题控制台残留
  useEffect(() => {
    setLastRun(null);
    setRunningSample(false);
    setRunVerdict('idle');
    setActiveCase(1);
    setConsoleTabState('cases');
    setRunTargetId(null);
    streamFinalizedFor.current = null;
  }, [problem?.id]);

  const runView = useJudgeStreamView({
    targetId: runTargetId ?? '',
    kind: 'run',
    enabled: !!runTargetId,
  });

  // 累积 SSE testcase 事件 → 构造一个假 RunResult（在 stream 到达 final 前给 UI 渲染）
  const streamingResult = useMemo<RunResult | null>(() => {
    if (!runTargetId) return null;
    const received: TestcaseResult[] = runView.testcaseEvents.map((tc) => ({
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
    const seedCases = problem ? visibleSampleCases(problem) : [];
    const cases = mergeCasePlaceholders(runView.total || seedCases.length || received.length, received, seedCases);
    const verdict: RunResult['verdict'] = runView.finalEvent
      ? runView.finalEvent.verdict
      : 'PENDING';
    return {
      runId: runTargetId,
      problemId: problem?.id ?? '',
      language,
      verdict,
      timeMs: runView.finalEvent?.totalTimeMs ?? Math.max(0, ...cases.map((c) => c.timeMs || 0)),
      memoryKb: runView.finalEvent?.maxMemoryKb ?? Math.max(0, ...cases.map((c) => c.memoryKb || 0)),
      compileOutput: runView.finalEvent?.compileOutput,
      testcaseResults: cases,
    };
  }, [runTargetId, runView.testcaseEvents, runView.total, runView.judgeStatus, runView.finalEvent, problem, language]);

  const runSample = useCallback(async () => {
    if (!problem) return;
    const currentCode = getCode();
    if (!currentCode.trim()) {
      toast('error', '请先输入代码');
      return;
    }
    setRunningSample(true);
    setRunVerdict('running');
    setConsoleOpen(true);
    setConsoleTab('result');
    setLastRun(null);
    setActiveCase(1);
    setRunTargetId(null);
    let streamingStarted = false;
    try {
      const result = await api.runCode(problem.id, toJudgerKey(language), currentCode, opts?.solveMode, opts?.contextId);
      if ('streamToken' in result && 'streamEndpoint' in result) {
        // AckView：后端异步路径，设置 runTargetId 触发 SSE 订阅
        const ack = result as AckView;
        streamingStarted = true;
        setRunTargetId(ack.targetId ?? null);
        setActiveCase(1);
        return;
      }
      // 同步路径
      const rr = result as RunResult;
      setLastRun(rr);
      setActiveCase(rr.testcaseResults?.[0]?.tcIndex ?? 1);
      setRunVerdict(rr.verdict === 'AC' ? 'passed' : 'failed');
    } catch (error) {
      setRunVerdict('failed');
      toast('error', error instanceof Error ? error.message : '运行失败');
    } finally {
      if (!streamingStarted) setRunningSample(false);
    }
  }, [problem, language, getCode, toast]);

  // SSE 流 final 到达 → 固化 streamingResult 到 lastRun 并清理 targetId
  useEffect(() => {
    if (!runView.finalEvent || !runTargetId) return;
    if (streamFinalizedFor.current === runTargetId) return;
    streamFinalizedFor.current = runTargetId;
    const fe = runView.finalEvent;
    setLastRun(streamingResult ?? {
      runId: runTargetId,
      problemId: problem?.id ?? '',
      language,
      verdict: fe.verdict,
      timeMs: fe.totalTimeMs,
      memoryKb: fe.maxMemoryKb,
      compileOutput: fe.compileOutput,
      testcaseResults: [],
    });
    setActiveCase(streamingResult?.testcaseResults?.[0]?.tcIndex ?? 1);
    setRunVerdict(fe.verdict === 'AC' ? 'passed' : 'failed');
    setRunningSample(false);
    setRunTargetId(null);
  }, [runView.finalEvent, runTargetId, streamingResult, problem?.id, language]);

  const sampleCases = useMemo(() => (problem ? visibleSampleCases(problem) : []), [problem]);
  const consoleCases = lastRun?.testcaseResults?.length ? lastRun.testcaseResults : sampleCases;
  const activeConsoleCase = consoleCases.find((item) => item.tcIndex === activeCase) ?? consoleCases[0];
  const summary = lastRun ? resultSummary(lastRun) : null;

  return {
    lastRun,
    runningSample,
    runVerdict,
    activeCase,
    setActiveCase,
    consoleTab,
    setConsoleTab,
    consoleOpen,
    setConsoleOpen,
    runSample,
    streamingResult,
    consoleCases,
    activeConsoleCase,
    sampleCases,
    subView: runView,
  };
}
