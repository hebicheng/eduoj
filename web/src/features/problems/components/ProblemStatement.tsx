import {
  CheckCircle2,
  ChevronRight,
  HardDrive,
  Lightbulb,
  NotebookPen,
  Send,
  Terminal,
  Timer,
} from 'lucide-react';
import type { Problem } from '../../../shared/types';
import { RichText, TagLabel } from '../../../shared/ui';
import { diffName } from '../../../shared/ui';
import { formatSubmissionCount } from '../utils/format';

/** 题目描述 tab */
export function ProblemStatement({ problem, problemNo }: { problem: Problem; problemNo: string }) {
  const isBlank = problem.type === 'blank';
  const samples = problem.samples;
  const hints = problem.hints;
  const constraintsLines = (problem.constraints ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  return (
    <>
      <h1><span className="pid">{problemNo}.</span>{problem.title}</h1>
      <div className="meta-row">
        <TagLabel difficulty={problem.difficulty}>{diffName(problem.difficulty)}</TagLabel>
        {isBlank ? <TagLabel variant="brand">填空题</TagLabel> : null}
        {problem.tags.map((tagName) => <TagLabel variant="brand" key={tagName}>{tagName}</TagLabel>)}
        {problem.source ? <span className="muted t-xs">{problem.source}</span> : null}
      </div>
      {isBlank ? (
        <div className="stat-line">
          <span className="seg"><CheckCircle2 />通过率 <b>{problem.acceptance}%</b></span>
          <span className="seg"><Send />提交 <b>{formatSubmissionCount(problem.submissions)}</b></span>
          <span className="seg"><NotebookPen />直接填写答案</span>
        </div>
      ) : (
        <div className="stat-line">
          <span className="seg"><CheckCircle2 />通过率 <b>{problem.acceptance}%</b></span>
          <span className="seg"><Send />提交 <b>{formatSubmissionCount(problem.submissions)}</b></span>
          <span className="seg"><Timer />时限 <b>{problem.timeLimitMs}ms</b></span>
          <span className="seg"><HardDrive />内存 <b>{problem.memoryLimitMb}MB</b></span>
        </div>
      )}

      <div className="desc">
        <RichText text={problem.statement || ''} />

        {(samples && samples.length > 0) ? (
          samples.filter((s) => s.input || s.output).map((sample, i) => (
            <div className="eg" key={i}>
              <div className="lbl"><Terminal />示例 {i + 1}</div>
              <pre>
                <span className="k">输入：</span>{sample.input || problem.sampleInput}
                {'\n'}<span className="k">输出：</span>{sample.output || problem.sampleOutput}
                {sample.explanation ? <>{'\n'}<span className="k">解释：</span>{sample.explanation}</> : null}
              </pre>
            </div>
          ))
        ) : (problem.sampleInput || problem.sampleOutput) ? (
          <div className="eg">
            <div className="lbl"><Terminal />示例</div>
            <pre>
              {problem.sampleInput ? <><span className="k">输入：</span>{problem.sampleInput}{'\n'}</> : null}
              {problem.sampleOutput ? <><span className="k">输出：</span>{problem.sampleOutput}</> : null}
            </pre>
          </div>
        ) : null}

        {constraintsLines.length > 0 ? (
          <>
            <div className="sec-title">约束</div>
            <ul className="constraints">
              {constraintsLines.map((line, i) => <li key={i}>{line}</li>)}
            </ul>
          </>
        ) : null}

        {hints && hints.length > 0 ? (
          <>
            <div className="sec-title">分级提示</div>
            {hints.map((hint, i) => (
              <details className="hint" key={i}>
                <summary><Lightbulb />提示 {i + 1}{hint.title ? ` · ${hint.title}` : ''}<ChevronRight className="arw" /></summary>
                <div className="body"><RichText text={hint.body || ''} /></div>
              </details>
            ))}
          </>
        ) : null}
      </div>
    </>
  );
}
