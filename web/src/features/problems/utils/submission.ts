import type { Problem, RunResult, Submission, TestcaseResult } from '../../../shared/types';

/**
 * 题目可见样例 → TestcaseResult 列表（运行页"测试用例"tab 用）。
 * 命题 samples 优先于单字段 sampleInput/sampleOutput。
 */
export function visibleSampleCases(problem: Problem): TestcaseResult[] {
  const samples = problem.samples?.length
    ? problem.samples
    : (problem.sampleInput || problem.sampleOutput)
      ? [{ input: problem.sampleInput, output: problem.sampleOutput }]
      : [];

  return samples
    .filter((s) => s.input || s.output)
    .map((sample, index) => ({
      tcIndex: index + 1,
    verdict: 'PENDING',
      timeMs: 0,
      memoryKb: 0,
      isSample: true,
      input: sample.input,
      expected: sample.output,
    }));
}

/** 聚合 RunResult / Submission 摘要（用例列表头部、KPI 卡片） */
export function resultSummary(result: Pick<RunResult, 'verdict' | 'timeMs' | 'memoryKb' | 'testcaseResults'> | Submission) {
  const cases = result.testcaseResults ?? [];
  return {
    cases,
    passed: cases.filter((item) => item.verdict === 'AC').length,
    total: cases.length,
    timeMs: result.timeMs,
    memoryKb: result.memoryKb,
  };
}

export function makePendingCases(total: number, seeds: TestcaseResult[] = []): TestcaseResult[] {
  const seedByIndex = new Map(seeds.map((item) => [item.tcIndex, item]));
  return Array.from({ length: Math.max(0, total) }, (_, index) => {
    const tcIndex = index + 1;
    return {
      ...seedByIndex.get(tcIndex),
      tcIndex,
      verdict: 'PENDING',
      timeMs: 0,
      memoryKb: 0,
    };
  });
}

export function mergeCasePlaceholders(total: number, received: TestcaseResult[], seeds: TestcaseResult[] = []) {
  const maxIndex = Math.max(total, ...received.map((item) => item.tcIndex), ...seeds.map((item) => item.tcIndex), 0);
  const byIndex = new Map<number, TestcaseResult>();
  makePendingCases(maxIndex, seeds).forEach((item) => byIndex.set(item.tcIndex, item));
  received.forEach((item) => byIndex.set(item.tcIndex, { ...byIndex.get(item.tcIndex), ...item }));
  return Array.from(byIndex.values()).sort((a, b) => a.tcIndex - b.tcIndex);
}

/** 提交详情头部 verdict 图标 */
export function detailHeadIcon(verdict: string) {
  if (verdict === 'AC') return 'check';
  if (verdict === 'PE') return 'triangle';
  if (verdict === 'PA') return 'circle-alert';
  if (verdict === 'CE') return 'shield';
  if (verdict === 'PENDING' || verdict === 'SUBMITTED') return 'loader';
  return 'x';
}

export function testcaseVerdictLabel(verdict: string) {
  if (verdict === 'PENDING') return '等待中';
  if (verdict === 'SUBMITTED') return '已提交';
  if (verdict === 'SKIPPED') return '已取消';
  return verdict;
}

/** verdict 枚举 → 中文标签（提交详情头部 badge 下） */
export const VERDICT_LABEL: Record<string, string> = {
  AC: '通过', PE: '格式错误', CE: '编译错误', WA: '答案错误', TLE: '超时',
  MLE: '超内存', OLE: '输出超限', RE: '运行错误', SE: '系统错误', PENDING: '评测中', SUBMITTED: '已提交', SKIPPED: '已取消',
};
