import type { LucideIcon } from 'lucide-react';
import {
  Presentation,
  NotebookPen,
  Target,
  Trophy,
  ShieldAlert,
} from 'lucide-react';
import type { Submission } from '../../../shared/types';
import { normalizeProblemIdLike } from '../../../shared/lib/problemIdentity';

export type ProblemMode = 'public' | 'course' | 'homework' | 'contest' | 'exam' | 'practice';

/** url 字符串 → 'public' | 'course' | 'homework' | 'contest' | 'exam' | 'practice' */
export function normalizeProblemMode(value?: string): ProblemMode {
  return value === 'course' || value === 'homework' || value === 'contest' || value === 'exam' || value === 'practice' ? value : 'public';
}

export type ProblemTopContext = {
  tone: string;
  label: string;
  icon: LucideIcon;
  timerLabel?: string;
  timer?: string;
};

function formatRemain(targetAt?: string | null, now = Date.now()) {
  if (!targetAt) return undefined;
  const ms = new Date(targetAt).getTime() - now;
  if (!Number.isFinite(ms)) return undefined;
  if (ms <= 0) return '00:00:00';
  const totalSec = Math.floor(ms / 1000);
  const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

/** 顶栏 context pill：优先使用 solve envelope 的真实上下文，避免演示硬编码 */
export function getProblemTopContext(
  mode: ProblemMode,
  contextId?: string,
  envelopeContext?: {
    contextTitle?: string | null;
    virtual?: boolean | null;
    timeWindowStart?: string | null;
    timeWindowEnd?: string | null;
  } | null,
  now?: number,
  contestPhase?: 'waiting' | 'running' | 'ended',
): ProblemTopContext | null {
  if (mode === 'public') return null;

  const realTitle = envelopeContext?.contextTitle?.trim();
  const remain = formatRemain(envelopeContext?.timeWindowEnd, now);
  const virtualLike = Boolean(envelopeContext?.virtual);

  if (mode === 'course') {
    return {
      tone: 'course',
      label: realTitle || (contextId ? `课程题单 · ${contextId}` : '课程题单'),
      icon: Presentation,
    };
  }
  if (mode === 'homework') {
    return {
      tone: 'homework',
      label: realTitle || (contextId ? `作业 · ${contextId}` : '作业'),
      icon: NotebookPen,
      timerLabel: remain ? '截止' : undefined,
      timer: remain,
    };
  }
  if (mode === 'contest') {
    const timer = contestPhase === 'waiting'
      ? formatRemain(envelopeContext?.timeWindowStart, now)
      : contestPhase === 'ended'
        ? undefined
        : remain;
    return {
      tone: 'contest',
      label: realTitle || (contextId ? `比赛 · ${contextId}` : '比赛'),
      icon: Trophy,
      timerLabel: timer ? (contestPhase === 'waiting' ? '距开始' : (virtualLike ? '虚拟' : '剩余')) : undefined,
      timer,
    };
  }
  if (mode === 'practice') {
    // 练习：无时间倒计时心智，不显示 timer
    return {
      tone: 'practice',
      label: realTitle || (contextId ? `练习 · ${contextId}` : '练习'),
      icon: Target,
    };
  }
  return {
    tone: 'exam',
    label: realTitle || (contextId ? `考试 · ${contextId}` : '考试'),
    icon: ShieldAlert,
    timerLabel: remain ? '剩余' : undefined,
    timer: remain,
  };
}

/** 作答区底部小提示语 */
export function problemContextNote(mode: ProblemMode) {
  if (mode === 'homework') return '作业模式：提交会计入课程作业进度和教师统计。';
  if (mode === 'contest') return '比赛模式：提交会计入本场比赛榜单和罚时统计。';
  if (mode === 'course') return '课程题单：提交会同步到课程章节进度。';
  if (mode === 'exam') return '考试模式：切屏、复制粘贴和提交记录会被监考审计。';
  if (mode === 'practice') return '练习模式：提交只计入本练习进度，不影响比赛与课程成绩。';
  return '普通刷题：提交只计入个人练习记录。';
}

/**
 * 单题跳转 URL（path 路由）
 * @param courseId 可选, homework/exam 模式下用于构建 /courses/:cid/homework/:hid/problems/:pid 形式
 */
/** 前端 route mode → 后端 API contextType。课程考试路径 mode=exam，实际复用 contest 引擎。 */
export function apiContextType(mode: ProblemMode): ProblemMode | undefined {
  if (mode === 'public') return undefined;
  // 课程考试由 course 模块 CourseProblemSolveContextHandler 承接（docs/16），不再映射为 contest
  return mode;
}

export function problemHref(mode: ProblemMode, problemId: string, contextId?: string, courseId?: string) {
  const normalized = normalizeProblemIdLike(problemId);
  if (mode === 'contest' && contextId) return `/contest/${contextId}/problems/${normalized}`;
  if (mode === 'practice' && contextId) return `/practice/${contextId}/problems/${normalized}`;
  if (mode === 'homework' && contextId && courseId) return `/courses/${courseId}/homework/${contextId}/problems/${normalized}`;
  if (mode === 'course' && contextId) return `/course/${contextId}/problems/${normalized}`;
  if (mode === 'exam' && contextId && courseId) return `/courses/${courseId}/exam/${contextId}/problems/${normalized}`;
  if (mode === 'homework' && contextId) return `/homework/${contextId}/problems/${normalized}`;
  if (mode === 'exam' && contextId) return `/exam/${contextId}/problems/${normalized}`;
  return `/problems/${normalized}`;
}

/** 列表页跳转 URL */
export function problemListHref(mode: ProblemMode, contextId?: string, courseId?: string) {
  if (mode === 'contest' && contextId) return `/contests/${contextId}?tab=problems`;
  if (mode === 'practice' && contextId) return `/practices/${contextId}?tab=problems`;
  if (mode === 'homework' && contextId && courseId) return `/courses/${courseId}/homework/${contextId}`;
  if (mode === 'course' && contextId) return `/course/${contextId}`;
  if (mode === 'exam' && contextId && courseId) return `/courses/${courseId}/exam/${contextId}`;
  if (mode === 'homework' && contextId) return `/homework/${contextId}`;
  if (mode === 'exam' && contextId) return `/exam/${contextId}`;
  return '/problems';
}

/** 提交所属题目的跳转 URL */
export function submissionProblemHref(submission: Submission) {
  const problemId = normalizeProblemIdLike(submission.problemId);
  if (submission.contextType === 'contest' && submission.contextId) return `/contest/${submission.contextId}/problems/${problemId}`;
  if (submission.contextType === 'practice' && submission.contextId) return `/practice/${submission.contextId}/problems/${problemId}`;
  if (submission.contextType === 'homework' && submission.contextId) return `/homework/${submission.contextId}/problems/${problemId}`;
  if (submission.contextType === 'course' && submission.contextId) return `/course/${submission.contextId}/problems/${problemId}`;
  if (submission.contextType === 'exam' && submission.contextId) return `/exam/${submission.contextId}/problems/${problemId}`;
  return `/problems/${problemId}`;
}
