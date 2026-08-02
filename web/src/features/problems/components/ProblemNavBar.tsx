import {
  Braces,
  ChevronLeft,
  ChevronRight,
  List,
  Timer,
} from 'lucide-react';
import type { Problem, ProblemSolveEnvelope, User } from '../../../shared/types';
import { navigate } from '../../../shared/lib/router';
import { Badge } from '../../../shared/ui';
import {
  problemHref,
  problemListHref,
  getProblemTopContext,
  problemContextNote,
  type ProblemMode,
} from '../utils/routing';
import { ProblemContextStatusBadge } from './ProblemContextStatusBadge';

/** 顶部导航条（题名 + 上下题 + 身份 + context pill） */
export function ProblemNavBar(props: {
  user: User;
  problem: Problem | null;
  problemNo: string;
  solveMode: ProblemMode;
  contextId?: string;
  courseId?: string;
  solved: boolean;
  tried?: boolean;
  submitted?: boolean;
  hasHiddenSubmission?: boolean;
  envelope: ProblemSolveEnvelope | null;
  contextNow?: number;
  contestPhase?: 'waiting' | 'running' | 'ended';
  examMode?: boolean;
}) {
  const { user, problem, problemNo, solveMode, contextId, courseId, solved, tried = false, submitted = false, hasHiddenSubmission = false, envelope, contextNow, contestPhase, examMode = false } = props;
  const topContext = getProblemTopContext(solveMode, contextId, envelope?.context, contextNow, contestPhase);
  const TopIcon = topContext?.icon ?? null;

  // 优先使用 envelope.navigation 的真实相邻题 ID（阶段 0 已打通）
  const prevId = envelope?.navigation?.prevProblemId;
  const nextId = envelope?.navigation?.nextProblemId;
  const listHref = envelope?.navigation?.listHref ?? problemListHref(solveMode, contextId, courseId);

  return (
    <nav className="pnav">
      {!examMode ? <><a className="home" href="/"><span className="mark"><Braces /></span><span className="name">Edu<span>OJ</span></span></a><div className="sep" /></> : null}
      <div className="pswitch">
        <button className="btn btn-icon btn-sm btn-ghost" title="上一题" disabled={!prevId} onClick={() => { if (prevId) navigate(problemHref(solveMode, prevId, contextId, courseId)); }}><ChevronLeft /></button>
        {!examMode ? <a href={listHref} className="btn btn-icon btn-sm btn-ghost" title="题目列表"><List /></a> : null}
        <button className="btn btn-icon btn-sm btn-ghost" title="下一题" disabled={!nextId} onClick={() => { if (nextId) navigate(problemHref(solveMode, nextId, contextId, courseId)); }}><ChevronRight /></button>
      </div>
      <span className="pname">{problemNo}. {problem?.title ?? ''}</span>
      <ProblemContextStatusBadge
        solved={solved}
        tried={tried}
        submitted={submitted}
        hasHiddenSubmission={hasHiddenSubmission}
      />
      <div className="sp" />
      {topContext ? (
        <>
          <div className={`ctx-pill ${topContext.tone}`}><span className="dot" />{TopIcon ? <TopIcon /> : null}{topContext.label}</div>
          {topContext.timer ? <div className="timerbox"><Timer />{topContext.timerLabel} <span className="t">{topContext.timer}</span></div> : null}
          {solveMode === 'contest' && contestPhase ? (
            <Badge tone={contestPhase === 'running' ? 'ac' : contestPhase === 'ended' ? 'gray' : 'tle'}>
              {contestPhase === 'running' ? '进行中' : contestPhase === 'ended' ? '已结束' : '未开始'}
            </Badge>
          ) : null}
          <div className="sep" />
        </>
      ) : null}
      {examMode || solveMode === 'exam' ? (
        <span className="identity-pill" title="考试模式下身份仅用于监考记录"><span className="avatar sm">{user.avatarText}</span><span>{user.realName}</span></span>
      ) : (
        <a className="identity-pill" href="/profile" title="进入个人主页"><span className="avatar sm">{user.avatarText}</span><span>{user.realName}</span></a>
      )}
    </nav>
  );
}

// 纯导出防 tree-shaking 掉
export { problemContextNote };
