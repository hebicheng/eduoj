import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Clock,
  Copy,
  HardDrive,
  Loader,
  Send,
  ShieldAlert,
  Timer,
  X,
} from 'lucide-react';
import type { Problem, Submission, User } from '../../../shared/types';
import { Badge, Button, verdictTone } from '../../../shared/ui';
import { displayName } from '../../../shared/lib/userIdentity';
import { formatDate, judgeStatusName, verdictClass } from '../utils/format';
import { resultSummary, testcaseVerdictLabel, VERDICT_LABEL } from '../utils/submission';

/** 头部 verdict 图标映射 */
function DetailHeadIcon({ verdict, judgeStatus }: { verdict: string; judgeStatus?: Submission['judgeStatus'] }) {
  const common = { width: 22, height: 22 };
  if (judgeStatus === 'queued' || judgeStatus === 'compiling' || judgeStatus === 'running') return <Loader style={common} />;
  if (verdict === 'AC') return <CheckCircle2 style={common} />;
  if (verdict === 'PE') return <AlertTriangle style={common} />;
  if (verdict === 'PA') return <AlertCircle style={common} />;
  if (verdict === 'CE') return <ShieldAlert style={common} />;
  if (verdict === 'PENDING') return <Loader style={common} />;
  if (verdict === 'SUBMITTED') return <Send style={common} />;
  return <X style={common} />;
}

/** 提交详情面板（提交 SSE 流式 / 历史提交复用） */
export function SubmissionDetailPanel(props: {
  submission: Submission;
  problemNo: string;
  title: string;
  onReuse?: () => void;
  code?: string | null;
  /** 代码加载失败/无权限时展示的错误提示（有值时优先于 code 展示） */
  codeError?: string | null;
  problem?: Problem | null;
  user?: User | null;
}) {
  const { submission, problemNo, title, onReuse, code, codeError, problem, user } = props;
  const summary = resultSummary(submission);
  const firstCase = summary.cases[0];
  const [selectedCase, setSelectedCase] = useState(firstCase?.tcIndex ?? 1);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSelectedCase(firstCase?.tcIndex ?? 1);
  }, [submission.id, firstCase?.tcIndex]);

  useEffect(() => {
    setReady(false);
    const timer = setTimeout(() => setReady(true), 220);
    return () => clearTimeout(timer);
  }, [submission.id]);

  const activeCase = summary.cases.find((item) => item.tcIndex === selectedCase) ?? firstCase;
  const isCE = submission.verdict === 'CE';
  const isResultHidden = submission.verdict === 'SUBMITTED';
  const isBlank = submission.language === 'blank';
  const vClass = verdictClass(submission.verdict);
  const vTone = verdictTone(submission.verdict);
  const isActiveJudge = submission.verdict === 'PENDING' || submission.judgeStatus === 'queued' || submission.judgeStatus === 'compiling' || submission.judgeStatus === 'running';
  const score = isActiveJudge ? undefined : submission.score;
  const headLabel = isResultHidden ? '已提交，结果待公布' : isActiveJudge ? judgeStatusName(submission.judgeStatus) : (VERDICT_LABEL[submission.verdict] ?? submission.verdict);
  const headTone = isActiveJudge ? 'pe' : vTone;
  const heading = problem?.title ?? title;

  return (
    <div className="submission-detail-panel">
      {!ready ? (
        <div className="submission-detail-skeleton">
          <div className="skel-block skel-hd" />
          <div className="skel-row">
            <div className="skel-block skel-kpi" />
            <div className="skel-block skel-kpi" />
            <div className="skel-block skel-kpi" />
            <div className="skel-block skel-kpi" />
            <div className="skel-block skel-kpi" />
          </div>
          <div className="skel-pills">
            <div className="skel-block skel-pill" />
            <div className="skel-block skel-pill" />
            <div className="skel-block skel-pill" />
          </div>
          <div className="skel-block skel-io" />
          <div className="skel-block skel-io" />
          <div className="skel-block skel-code" />
        </div>
      ) : (
        <div className="submission-detail-loaded">
          {/* 头部：图标 + verdict badge + 标题 + 元信息 + 复用 */}
          <div className={`submission-detail-head ${vClass}`}>
            <div className="detail-head-mark"><DetailHeadIcon verdict={submission.verdict} judgeStatus={submission.judgeStatus} /></div>
            <div className="detail-head-info">
              <div className="detail-head-row">
                <h1>{problemNo ? <span className="pid">{problemNo}.</span> : null}{heading}</h1>
                <Badge tone={headTone}>{headLabel}</Badge>
              </div>
              <div className="detail-head-meta">
                <span className="mono">#{submission.id}</span>
                <span className="dot-sep" />
                {user ? <span>{displayName(user)}</span> : null}
                {user ? <span className="dot-sep" /> : null}
                <span>{submission.language}</span>
                <span className="dot-sep" />
                <Clock style={{ width: 13, height: 13, color: 'var(--ink-4)' }} />
                <span>{formatDate(submission.submittedAt)}</span>
                {!isResultHidden && submission.judgedAt ? (
                  <><span className="dot-sep" /><span>评测于 {formatDate(submission.judgedAt)}</span></>
                ) : null}
                {!isResultHidden ? <><span className="dot-sep" /><span><b style={{ color: 'var(--ink)' }}>{score ?? '—'}</b> 分</span></> : null}
              </div>
            </div>
            {onReuse ? <Button className="btn-sm btn-soft" icon={<Copy />} onClick={onReuse}>复用</Button> : null}
          </div>

          {/* CE 编译错误 */}
          {!isResultHidden && isCE && submission.compileOutput ? (
            <div className="ce-error-card">
              <div className="ce-error-head">
                <ShieldAlert style={{ width: 18, height: 18, color: 'var(--wa)' }} />
                <b>编译失败</b>
                <span className="muted t-xs">代码未通过编译，未生成可执行文件</span>
              </div>
              <pre className="ce-error-body">{submission.compileOutput}</pre>
            </div>
          ) : null}

          {/* 非 CE 时的普通 compileOutput */}
          {!isResultHidden && !isCE && submission.compileOutput ? (
            <div className="io-block">
              <div className="k">编译输出</div>
              <pre style={{ color: 'var(--tle)' }}>{submission.compileOutput}</pre>
            </div>
          ) : null}

          {/* KPI */}
          {isResultHidden ? (
            <div className="submission-kpis">
              <div><span>提交状态</span><b>结果将在解封后显示</b></div>
              <div><span>语言</span><b className="lang">{submission.language}</b></div>
            </div>
          ) : isBlank ? (
            <div className="submission-kpis">
              <div><span>得分</span><b style={{ color: score == null ? 'var(--ink-2)' : score > 0 ? 'var(--ac)' : 'var(--wa)' }}>{score ?? '—'} 分</b></div>
              <div><span>评测结果</span><b>{submission.verdict === 'AC' ? '答案正确' : '答案错误'}</b></div>
            </div>
          ) : (
            <div className="submission-kpis">
              <div><span>运行时间</span><b>{isCE ? '--' : `${summary.timeMs ?? '--'} ms`}</b></div>
              <div><span>内存消耗</span><b>{isCE ? '--' : summary.memoryKb ? `${(summary.memoryKb / 1024).toFixed(1)} MB` : '--'}</b></div>
              <div>
                <span>通过测试点</span>
                <b style={{ color: summary.passed > 0 ? 'var(--ac)' : undefined }}>
                  {isCE ? '--' : summary.total ? `${summary.passed} / ${summary.total}` : '--'}
                </b>
              </div>
              <div><span>得分</span><b style={{ color: score == null ? 'var(--ink-2)' : score > 0 ? 'var(--ac)' : 'var(--wa)' }}>{score ?? '—'}</b></div>
              <div><span>语言</span><b className="lang">{submission.language}</b></div>
              <div><span>评测状态</span><b>{judgeStatusName(submission.judgeStatus)}</b></div>
            </div>
          )}

          {/* 单测试点详情 */}
          {!isResultHidden && !isBlank && summary.cases.length ? (
            <div className="submission-case-detail">
              <div className="case-tabs">
                {summary.cases.map((tc) => {
                  const tcTone = verdictTone(tc.verdict);
                  const isActive = activeCase?.tcIndex === tc.tcIndex;
                  return (
                    <button
                      key={tc.tcIndex}
                      className={`case-pill ${isActive ? 'active' : ''} tone-${tcTone}`}
                      onClick={() => setSelectedCase(tc.tcIndex)}
                    >
                      <span className="case-pill-top">
                        <span className="mini"><Badge tone={tcTone}>{testcaseVerdictLabel(tc.verdict)}</Badge></span>
                        <span className="case-pill-idx">Case {tc.tcIndex}</span>
                      </span>
                      <span className="case-pill-stats">
                        <span><Timer style={{ width: 11, height: 11, verticalAlign: '-1px' }} />{tc.timeMs != null ? `${tc.timeMs}ms` : '--'}</span>
                        <span className="dot-sep" />
                        <span><HardDrive style={{ width: 11, height: 11, verticalAlign: '-1px' }} />{tc.memoryKb != null ? `${(tc.memoryKb / 1024).toFixed(1)}MB` : '--'}</span>
                        {tc.score != null ? (<><span className="dot-sep" /><span style={{ color: tc.verdict === 'AC' ? 'var(--ac)' : 'var(--ink-4)' }}>{tc.score}pts</span></>) : null}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeCase ? (
                <div className="case-active-panel">
                  <div className="case-active-head">
                    <Badge tone={verdictTone(activeCase.verdict)}>{testcaseVerdictLabel(activeCase.verdict)}</Badge>
                    <div className="case-active-stats">
                      <span><Timer style={{ width: 12, height: 12 }} /> {activeCase.timeMs != null ? `${activeCase.timeMs} ms` : '--'}</span>
                      <span className="dot-sep" />
                      <span><HardDrive style={{ width: 12, height: 12 }} /> {activeCase.memoryKb != null ? `${(activeCase.memoryKb / 1024).toFixed(1)} MB` : '--'}</span>
                      {activeCase.score != null ? (
                        <>
                          <span className="dot-sep" />
                          <span>
                            得分 <b style={{ color: activeCase.verdict === 'AC' ? 'var(--ac)' : 'var(--wa)' }}>{activeCase.verdict === 'AC' ? activeCase.score : 0}</b> / {activeCase.score}
                          </span>
                        </>
                      ) : null}
                    </div>
                  </div>
                  {activeCase.verdict !== 'AC' && activeCase.isSample ? <div className="io-block"><div className="k">输入</div><pre>{activeCase.input ?? '-'}</pre></div> : null}
                  {activeCase.verdict !== 'AC' && activeCase.isSample ? <div className="io-block"><div className="k">你的输出</div><pre>{activeCase.output ?? activeCase.actualOutput ?? '-'}</pre></div> : null}
                  {activeCase.verdict !== 'AC' && activeCase.isSample ? <div className="io-block"><div className="k">期望输出</div><pre>{activeCase.expected ?? activeCase.expectedOutput ?? '-'}</pre></div> : null}
                  {activeCase.verdict === 'SKIPPED' ? (
                    <div className="io-block"><div className="k">测试点 #{activeCase.tcIndex}</div><pre className="muted">遇错中断 · 未执行该测试点</pre></div>
                  ) : !activeCase.isSample ? (
                    <div className="io-block"><div className="k">测试点 #{activeCase.tcIndex}</div><pre className="muted">隐藏测试点 · 仅展示样例</pre></div>
                  ) : null}
                  {activeCase.stderr ? <div className="io-block"><div className="k">标准错误</div><pre>{activeCase.stderr}</pre></div> : null}
                  {activeCase.error ? <div className="io-block"><div className="k">错误信息</div><pre>{activeCase.error}</pre></div> : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {code !== undefined ? (
            <div className="submitted-code">
              <div className="k">提交代码</div>
              {codeError ? (
                <div className="code-denied"><ShieldAlert style={{ width: 15, height: 15 }} />{codeError}</div>
              ) : (
                <pre>{code ?? '正在加载代码...'}</pre>
              )}
            </div>
          ) : null}

          {/* 仅用于类型 narrowing 标记（占位，不影响渲染） */}
          <span data-problem-type={problem?.type ?? 'program'} style={{ display: 'none' }} />
        </div>
      )}
    </div>
  );
}
