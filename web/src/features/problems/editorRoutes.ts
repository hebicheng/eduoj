export type ProblemEditorScope = 'teacher' | 'admin' | 'super';

export type ProblemEditorRoute = {
  scope: ProblemEditorScope;
  problemId: string | null;
  manageScope?: 'teacher' | 'admin';
  createContext?: {
    kind: 'asset' | 'context';
    sourceContextType?: 'contest' | 'homework' | 'exam' | 'course' | 'practice';
    sourceContextId?: string;
    /** 课程上下文：作业/考试所属课程（用于返回课程编辑页） */
    courseId?: string;
    displayIndex?: string;
    practiceMode?: 'acm' | 'oi';
  };
};

function trimPath(route: string) {
  return route.split('?')[0].replace(/\/+$/, '');
}

function routeSearch(route: string) {
  return route.split('?')[1] ?? '';
}

export function contestEditPath(scope: 'admin' | 'super', contestId: string) {
  return `/${scope}/contests/${contestId}/edit?tab=problems`;
}

export function buildProblemEditPath(scope: ProblemEditorScope, problemId: string) {
  return `/${scope}/problems/${problemId}/edit`;
}

export function buildProblemCreatePath(scope: 'teacher' | 'admin') {
  return `/${scope}/problems/new`;
}

export function buildContestProblemCreatePath(scope: 'admin' | 'super', contestId: string, displayIndex?: string, practiceMode?: 'acm' | 'oi') {
  const params = new URLSearchParams();
  if (displayIndex) params.set('label', displayIndex);
  if (practiceMode) params.set('mode', practiceMode);
  const search = params.size > 0 ? `?${params.toString()}` : '';
  return `/${scope}/contests/${contestId}/problems/new${search}`;
}

export function buildContestProblemEditPath(scope: 'admin' | 'super', contestId: string, problemId: string) {
  return `/${scope}/contests/${contestId}/problems/${problemId}/edit`;
}

/** 作业/考试内新建题目（课程上下文，对齐比赛 buildContestProblemCreatePath） */
export function buildAssignmentProblemCreatePath(
  scope: 'teacher' | 'super',
  courseId: string,
  assignmentId: string,
  type: 'homework' | 'exam',
  displayIndex?: string,
  practiceMode: 'acm' | 'oi' = 'oi',
) {
  const params = new URLSearchParams();
  params.set('type', type);
  if (displayIndex) params.set('label', displayIndex);
  if (practiceMode) params.set('mode', practiceMode);
  return `/${scope}/courses/${courseId}/assignments/${assignmentId}/problems/new?${params.toString()}`;
}

/** 作业/考试内编辑题目（课程上下文） */
export function buildAssignmentProblemEditPath(
  scope: 'teacher' | 'super',
  courseId: string,
  assignmentId: string,
  problemId: string,
  type: 'homework' | 'exam',
) {
  return `/${scope}/courses/${courseId}/assignments/${assignmentId}/problems/${problemId}/edit?type=${type}`;
}

/** 练习管理页路径（docs/23 §7）：题单配置 tab */
export function practiceEditPath(scope: 'admin' | 'super', practiceId: string) {
  return `/${scope}/practices/${practiceId}/edit?tab=problems`;
}

/** 练习内新建题目（对齐比赛 buildContestProblemCreatePath，docs/23 §3.4/§7） */
export function buildPracticeProblemCreatePath(
  scope: 'admin' | 'super',
  practiceId: string,
  displayIndex?: string,
  practiceMode: 'acm' | 'oi' = 'acm',
) {
  const params = new URLSearchParams();
  if (displayIndex) params.set('label', displayIndex);
  if (practiceMode) params.set('mode', practiceMode);
  const search = params.size > 0 ? `?${params.toString()}` : '';
  return `/${scope}/practices/${practiceId}/problems/new${search}`;
}

/** 练习内编辑题目 */
export function buildPracticeProblemEditPath(scope: 'admin' | 'super', practiceId: string, problemId: string) {
  return `/${scope}/practices/${practiceId}/problems/${problemId}/edit`;
}

export function parseProblemEditorRoute(route: string): ProblemEditorRoute | null {
  const parts = trimPath(route).split('/').filter(Boolean);
  const search = new URLSearchParams(routeSearch(route));
  if (parts.length < 3) return null;

  if ((parts[0] === 'teacher' || parts[0] === 'admin' || parts[0] === 'super') && parts[1] === 'problems') {
    if (parts[2] === 'new' && (parts[0] === 'teacher' || parts[0] === 'admin')) {
      return {
        scope: parts[0],
        problemId: null,
        manageScope: parts[0],
        createContext: { kind: 'asset' },
      };
    }
    if (parts[3] === 'edit') {
      return {
        scope: parts[0],
        problemId: parts[2],
        manageScope: parts[0] === 'teacher' || parts[0] === 'admin' ? parts[0] : undefined,
        createContext: { kind: 'asset' },
      };
    }
  }

  if ((parts[0] === 'admin' || parts[0] === 'super') && parts[1] === 'contests' && parts[3] === 'problems') {
    const scope = parts[0];
    const contestId = parts[2];
    if (parts[4] === 'new') {
      return {
        scope,
        problemId: null,
        manageScope: 'admin',
        createContext: {
          kind: 'context',
          sourceContextType: 'contest',
          sourceContextId: contestId,
          displayIndex: search.get('label') ?? undefined,
          practiceMode: search.get('mode') === 'oi' || search.get('mode') === 'ioi' ? 'oi' : 'acm',
        },
      };
    }
    if (parts[5] === 'edit') {
      return {
        scope,
        problemId: parts[4],
        manageScope: 'admin',
        createContext: {
          kind: 'context',
          sourceContextType: 'contest',
          sourceContextId: contestId,
          practiceMode: undefined,
        },
      };
    }
  }

  // 课程上下文：/teacher|super/courses/:cid/assignments/:aid/problems/(new|:pid/edit)
  if ((parts[0] === 'teacher' || parts[0] === 'super') && parts[1] === 'courses' && parts[3] === 'assignments' && parts[5] === 'problems') {
    const scope = parts[0];
    const courseId = parts[2];
    const assignmentId = parts[4];
    const type: 'homework' | 'exam' = search.get('type') === 'exam' ? 'exam' : 'homework';
    if (parts[6] === 'new') {
      return {
        scope,
        problemId: null,
        manageScope: scope === 'super' ? undefined : 'teacher',
        createContext: {
          kind: 'context',
          sourceContextType: type,
          sourceContextId: assignmentId,
          courseId,
          displayIndex: search.get('label') ?? undefined,
          practiceMode: search.get('mode') === 'oi' || search.get('mode') === 'ioi' ? 'oi' : 'acm',
        },
      };
    }
    if (parts[7] === 'edit') {
      return {
        scope,
        problemId: parts[6],
        manageScope: scope === 'super' ? undefined : 'teacher',
        createContext: {
          kind: 'context',
          sourceContextType: type,
          sourceContextId: assignmentId,
          courseId,
          practiceMode: undefined,
        },
      };
    }
  }

  // 练习上下文：/admin|super/practices/:pid/problems/(new|:problemId/edit)（docs/23 §3.4/§7）
  if ((parts[0] === 'admin' || parts[0] === 'super') && parts[1] === 'practices' && parts[3] === 'problems') {
    const scope = parts[0];
    const practiceId = parts[2];
    if (parts[4] === 'new') {
      return {
        scope,
        problemId: null,
        manageScope: 'admin',
        createContext: {
          kind: 'context',
          sourceContextType: 'practice',
          sourceContextId: practiceId,
          displayIndex: search.get('label') ?? undefined,
          practiceMode: search.get('mode') === 'oi' || search.get('mode') === 'ioi' ? 'oi' : 'acm',
        },
      };
    }
    if (parts[5] === 'edit') {
      return {
        scope,
        problemId: parts[4],
        manageScope: 'admin',
        createContext: {
          kind: 'context',
          sourceContextType: 'practice',
          sourceContextId: practiceId,
          practiceMode: undefined,
        },
      };
    }
  }

  return null;
}
