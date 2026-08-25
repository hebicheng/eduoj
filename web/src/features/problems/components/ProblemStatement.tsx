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
import { memo } from 'react';
import type { Problem } from '../../../shared/types';
import { RichText, TagLabel } from '../../../shared/ui';
import { diffName } from '../../../shared/ui';
import { formatSubmissionCount } from '../utils/format';

/** 题目描述 tab */
export const ProblemStatement = memo(function ProblemStatement({ problem, problemNo }: { problem: Problem; problemNo: string }) {
  const isBlank = problem.type === 'blank';
  const samples = problem.samples;
  const hints = problem.hints;
  // 约束按富文本解析（同题面 statement）：把"一行一条"的存量数据转成 Markdown 硬换行，
  // 保留换行展示的同时支持加粗/公式/列表等 Markdown 语法。
  const constraintsMarkdown = (problem.constraints ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/([^\n])\n(?!\n)/g, '$1  \n');

  return (
    <>
      <h1><span className="pid">{problemNo}.</span>{problem.title}</h1>
      <div className="meta-row">
        <TagLabel difficulty={problem.difficulty}>{diffName(problem.difficulty)}</TagLabel>
        {isBlank ? <TagLabel variant="brand">填空题</TagLabel> : null}
        {problem.tags.map((tagName) => <TagLabel variant="brand" key={tagName}>{tagName}</TagLabel>)}
      </div>
      {isBlank ? (
        <div className="stat-line">
          <span className="seg"><CheckCircle2 />通过率 <b>{problem.acceptance}%</b></span>
          <span className="seg"><Send />提交 <b>{formatSubmissionCount(problem.submissions)}</b></span>
          <span className="seg"><NotebookPen />直接填写答案</span>
          {problem.source ? <span className="seg">来源 <b>{problem.source}</b></span> : null}
        </div>
      ) : (
        <div className="stat-line">
          <span className="seg"><CheckCircle2 />通过率 <b>{problem.acceptance}%</b></span>
          <span className="seg"><Send />提交 <b>{formatSubmissionCount(problem.submissions)}</b></span>
          <span className="seg"><Timer />时限 <b>{problem.timeLimitMs}ms</b></span>
          <span className="seg"><HardDrive />内存 <b>{problem.memoryLimitMb}MB</b></span>
          {problem.source ? <span className="seg">来源 <b>{problem.source}</b></span> : null}
        </div>
      )}

      <div className="desc">
        <RichText text={problem.statement || ''} />

        {(samples && samples.length > 0) ? (
          samples.filter((s) => s.input || s.output).map((sample, i) => (
            <div className="eg" key={i}>
              <div className="lbl"><Terminal />示例 {i + 1}</div>
              <pre>
                <span className="k">输入：</span>{'\n'}
                {sample.input || problem.sampleInput}
                {'\n'}<span className="k">输出：</span>{'\n'}
                {sample.output || problem.sampleOutput}
                {sample.explanation ? <>{'\n'}<span className="k">解释：</span>{'\n'}{sample.explanation}</> : null}
              </pre>
            </div>
          ))
        ) : (problem.sampleInput || problem.sampleOutput) ? (
          <div className="eg">
            <div className="lbl"><Terminal />示例</div>
            <pre>
              {problem.sampleInput ? <><span className="k">输入：</span>{'\n'}{problem.sampleInput}{'\n'}</> : null}
              {problem.sampleOutput ? <><span className="k">输出：</span>{'\n'}{problem.sampleOutput}</> : null}
            </pre>
          </div>
        ) : null}

        {constraintsMarkdown.trim() ? (
          <div className="constraints">
            <div className="sec-title">约束</div>
            <RichText text={constraintsMarkdown} />
          </div>
        ) : null}

        {hints && hints.length > 0 ? (
          <>
            <div className="sec-title">分级提示</div>
            {hints.map((hint, i) => (
              <details className="hint" key={i} open>
                <summary><Lightbulb />提示 {i + 1}{hint.title ? ` · ${hint.title}` : ''}<ChevronRight className="arw" /></summary>
                <div className="body"><RichText text={hint.body || ''} /></div>
              </details>
            ))}
          </>
        ) : null}
      </div>
    </>
  );
});
