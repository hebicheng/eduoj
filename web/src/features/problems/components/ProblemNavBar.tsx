import { AppLink } from '../../../shared/ui/AppLink';
import { useEffect, useState } from 'react';
import {
  Braces,
  ChevronLeft,
  ChevronRight,
  List,
  Timer,
} from 'lucide-react';
import type { Problem, ProblemSolveEnvelope, User } from '../../../shared/types';
import { navigate } from '../../../shared/lib/router';
import { splitBrand } from '../../../shared/lib/siteBrand';
import { useSiteInfo } from '../../../shared/lib/useSiteInfo';
import { Avatar, Badge } from '../../../shared/ui';
import { FavoriteButton } from '../../../shared/components/FavoriteButton';
import { displayName } from '../../../shared/lib/userIdentity';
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
  toast?: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const { user, problem, problemNo, solveMode, contextId, courseId, solved, tried = false, submitted = false, hasHiddenSubmission = false, envelope, contextNow, contestPhase, examMode = false, toast } = props;
  const topContext = getProblemTopContext(solveMode, contextId, envelope?.context, contextNow, contestPhase);
  const TopIcon = topContext?.icon ?? null;
  const siteInfo = useSiteInfo();
  const brandParts = splitBrand(siteInfo?.siteName?.trim() || 'EduOJ');

  // 优先使用 envelope.navigation 的真实相邻题 ID（阶段 0 已打通）
  const prevId = envelope?.navigation?.prevProblemId;
  const nextId = envelope?.navigation?.nextProblemId;
  const listHref = envelope?.navigation?.listHref ?? problemListHref(solveMode, contextId, courseId);

  return (
    <nav className="pnav">
      {!examMode ? <><AppLink className="home" href="/"><span className="mark">{siteInfo?.logoUrl ? <img src={siteInfo.logoUrl} alt="logo" /> : <Braces />}</span>{siteInfo === undefined ? <span className="brand-skeleton" aria-hidden /> : <span className="name">{brandParts.accent ? <><span>{brandParts.prefix}</span><span>{brandParts.accent}</span></> : brandParts.prefix}</span>}</AppLink><div className="sep" /></> : null}
      <div className="pswitch">
        <button className="btn btn-icon btn-sm btn-ghost" title="上一题" disabled={!prevId} onClick={() => { if (prevId) navigate(problemHref(solveMode, prevId, contextId, courseId)); }}><ChevronLeft /></button>
        {!examMode ? <AppLink href={listHref} className="btn btn-icon btn-sm btn-ghost" title="题目列表"><List /></AppLink> : null}
        <button className="btn btn-icon btn-sm btn-ghost" title="下一题" disabled={!nextId} onClick={() => { if (nextId) navigate(problemHref(solveMode, nextId, contextId, courseId)); }}><ChevronRight /></button>
      </div>
      <span className="pname">{problem ? problemNo + '. ' + problem.title : '正在加载题目…'}</span>
      {/* 题库题收藏（仅题库场景 public；比赛/作业引用题不显示，避免非公开题收藏后跳转 404） */}
      {problem && !examMode && solveMode === 'public'
        ? <FavoriteButton type="problem" targetId={String(problem.idInt ?? problem.id)} favorited={problem.favorited} toast={toast} />
        : null}
      {typeof envelope?.context?.score === 'number' ? <Badge tone="info">{envelope.context.score} 分</Badge> : null}
      {problem && <ProblemContextStatusBadge
        solved={solved}
        tried={tried}
        submitted={submitted}
        hasHiddenSubmission={hasHiddenSubmission}
      />}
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
        <span className="identity-pill" title="考试模式下身份仅用于监考记录"><Avatar size="sm" name={user.realName || user.username} avatarText={user.avatarText} avatarUrl={user.avatarUrl} /><span>{displayName(user)}</span></span>
      ) : (
        <AppLink className="identity-pill" href="/profile" title="进入个人主页"><Avatar size="sm" name={user.realName || user.username} avatarText={user.avatarText} avatarUrl={user.avatarUrl} /><span>{displayName(user)}</span></AppLink>
      )}
    </nav>
  );
}

// 纯导出防 tree-shaking 掉
export { problemContextNote };
