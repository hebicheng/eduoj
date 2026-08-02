export type ProblemEditorScope = 'teacher' | 'admin' | 'super';

export type ProblemEditorRoute = {
  scope: ProblemEditorScope;
  problemId: string | null;
  manageScope?: 'teacher' | 'admin';
  createContext?: {
    kind: 'asset' | 'context';
    sourceContextType?: 'contest';
    sourceContextId?: string;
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

  return null;
}
