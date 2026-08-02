import {
  BadgeCheck,
  CheckCircle2,
  HardDrive,
  Loader,
  ShieldAlert,
  Timer,
} from 'lucide-react';
import type { RunResult, TestcaseResult } from '../../../shared/types';
import { Badge, verdictTone } from '../../../shared/ui';
import type { SummaryLike } from './types';
import { testcaseVerdictLabel } from '../utils/submission';

/** 运行样例结果 / 测试用例查看面板（控制台 result/cases tab 内容） */
export function RunConsolePanel(props: {
  tab: 'result' | 'cases';
  running: boolean;
  result: RunResult | null | undefined;
  cases: TestcaseResult[];
  activeCase?: TestcaseResult;
  onSelectCase: (tcIndex: number) => void;
  summary: SummaryLike | null;
}) {
  const { tab, running, result, cases, activeCase, onSelectCase, summary } = props;

  if (tab === 'result') {
    if (running && !result) {
      return (
        <div className="console-empty">
          <Loader className="spin" />
          <b>运行中...</b>
          <span>正在使用题目可见样例执行代码。</span>
        </div>
      );
    }
    if (!result) {
      return (
        <div className="console-empty">
          <CheckCircle2 />
          <b>暂无测试结果</b>
          <span>点击运行后会在这里显示样例执行结果。</span>
        </div>
      );
    }
    const pending = result.verdict === 'PENDING';
    return (
      <>
        <div className={`verdict ${pending ? 'pending' : result.verdict === 'AC' ? 'ok' : 'bad'}`}>
          {pending ? <Loader className="spin" /> : <BadgeCheck />}
          <span className="big">{pending ? '运行中' : result.verdict === 'AC' ? '通过' : result.verdict}</span>
          <span className="sub">
            样例运行 · 语言 <b>{result.language || '-'}</b>
          </span>
        </div>

        {result.verdict === 'CE' && result.compileOutput ? (
          <div className="ce-error-card">
            <div className="ce-error-head">
              <ShieldAlert style={{ width: 16, height: 16, color: 'var(--wa)' }} />
              <b>编译失败</b>
              <span className="muted t-xs">代码未通过编译</span>
            </div>
            <pre className="ce-error-body">{result.compileOutput}</pre>
          </div>
        ) : null}

        {result.verdict !== 'CE' && result.error ? (
          <div className="io-block">
            <div className="k">错误信息</div>
            <pre style={{ color: 'var(--wa)' }}>{result.error}</pre>
          </div>
        ) : null}

        <div className="runstat">
          <div className="it">
            执行用时<b>{summary?.timeMs ?? '--'} ms</b>
          </div>
          <div className="it">
            内存消耗<b>{summary?.memoryKb ? `${(summary.memoryKb / 1024).toFixed(1)} MB` : '--'}</b>
          </div>
          <div className="it">
            通过样例<b>{summary ? `${summary.passed} / ${summary.total}` : '--'}</b>
          </div>
        </div>
        <SampleCaseViewer cases={cases} activeCase={activeCase} onSelectCase={onSelectCase} mode="result" />
      </>
    );
  }

  return <SampleCaseViewer cases={cases} activeCase={activeCase} onSelectCase={onSelectCase} mode="input" />;
}

/** 测试用例 pill + IO 展示（被 RunConsolePanel 复用） */
export function SampleCaseViewer({
  cases,
  activeCase,
  onSelectCase,
  mode,
}: {
  cases: TestcaseResult[];
  activeCase?: TestcaseResult;
  onSelectCase: (tcIndex: number) => void;
  mode: 'input' | 'result';
}) {
  if (!cases.length) {
    return (
      <div className="io-block">
        <div className="k">状态</div>
        暂无可见样例
      </div>
    );
  }
  const tc = activeCase ?? cases[0];
  const output = tc.output ?? tc.actualOutput;
  const expected = tc.expected ?? tc.expectedOutput;

  return (
    <>
      <div className="case-tabs">
        {cases.map((item) => {
          const tcTone = verdictTone(item.verdict);
          const isActive = activeCase?.tcIndex === item.tcIndex;
          if (mode === 'result') {
            return (
              <button
                key={item.tcIndex}
                className={`case-pill ${isActive ? 'active' : ''} tone-${tcTone}`}
                onClick={() => onSelectCase(item.tcIndex)}
              >
                <span className="case-pill-top">
                  <span className="mini">
                    <Badge tone={tcTone}>{testcaseVerdictLabel(item.verdict)}</Badge>
                  </span>
                  <span className="case-pill-idx">Case {item.tcIndex}</span>
                </span>
                <span className="case-pill-stats">
                  <span>
                    <Timer style={{ width: 11, height: 11, verticalAlign: '-1px' }} />
                    {item.timeMs != null ? `${item.timeMs}ms` : '--'}
                  </span>
                  <span className="dot-sep" />
                  <span>
                    <HardDrive style={{ width: 11, height: 11, verticalAlign: '-1px' }} />
                    {item.memoryKb != null ? `${(item.memoryKb / 1024).toFixed(1)}MB` : '--'}
                  </span>
                </span>
              </button>
            );
          }
          return (
            <button
              key={item.tcIndex}
              className={`console-case-pill ${isActive ? 'active' : ''}`}
              onClick={() => onSelectCase(item.tcIndex)}
            >
              <span className="dot-ok" />
              Case {item.tcIndex}
            </button>
          );
        })}
      </div>
      <div className="io-block">
        <div className="k">输入</div>
        <pre>{tc.input || '-'}</pre>
      </div>
      {mode === 'result' ? (
        <div className="io-block">
          <div className="k">你的输出</div>
          <pre>{output ?? '-'}</pre>
        </div>
      ) : null}
      <div className="io-block">
        <div className="k">期望输出</div>
        <pre>{expected ?? '-'}</pre>
      </div>
      {mode === 'result' ? (
        <>
          {tc.stderr ? (
            <div className="io-block">
              <div className="k">标准错误</div>
              <pre>{tc.stderr}</pre>
            </div>
          ) : null}
          {tc.error ? (
            <div className="io-block">
              <div className="k">错误信息</div>
              <pre>{tc.error}</pre>
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );
}
