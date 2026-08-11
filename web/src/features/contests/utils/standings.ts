import type { ContestStandingBoard, ContestStandingCell, ContestStandingRow, ContextProblemRef } from '../../../shared/types';

export type CellState =
  | { state: 'ac'; tm: number; wrong: number; first?: boolean }
  | { state: 'wa'; tries: number }
  | { state: 'score'; score: number; fullScore: number; tm?: number }
  | { state: 'pend'; hiddenCount?: number }
  | { state: 'empty' };

export type StandingRow = {
  id: string;
  name: string;
  cls: string;
  tone: string;
  avatar: string;
  avatarUrl?: string;
  solved: number;
  penalty: number;
  totalScore: number;
  scoreTimeMs?: number | null;
  me: boolean;
  virtual?: boolean;
  rank?: number | null;
  cells: CellState[];
};

const TONES = ['g5', 'g3', 'g4', 'g2'];

function cellFromApi(cell: ContestStandingCell | undefined): CellState {
  if (!cell || typeof cell !== 'object') return { state: 'empty' };
  const state = String((cell as { state?: string }).state || 'empty');
  if (state === 'ac') {
    return {
      state: 'ac',
      tm: Number((cell as { time?: number }).time ?? 0),
      wrong: Number((cell as { wrong?: number }).wrong ?? 0),
      first: Boolean((cell as { first?: boolean }).first),
    };
  }
  if (state === 'wa') {
    return { state: 'wa', tries: Number((cell as { tries?: number }).tries ?? 0) };
  }
  if (state === 'score') {
    return {
      state: 'score',
      score: Number((cell as { score?: number }).score ?? 0),
      fullScore: Number((cell as { fullScore?: number }).fullScore ?? 100),
      tm: Number((cell as { time?: number }).time ?? 0),
    };
  }
  if (state === 'pend') {
    return { state: 'pend', hiddenCount: Number((cell as { hiddenCount?: number }).hiddenCount ?? 1) };
  }
  return { state: 'empty' };
}

function displayName(row: ContestStandingRow) {
  return row.realName || row.handle || row.username || row.userId;
}

/** 将后端权威榜单映射为前端表格行模型 */
export function mapStandingBoard(board: ContestStandingBoard | null | undefined, problems: ContextProblemRef[]): StandingRow[] {
  if (!board?.rows?.length) return [];
  return board.rows.map((row, index) => {
    const cells = problems.map((problem) => cellFromApi(row.cells?.[problem.label]));
    return {
      id: row.userId,
      name: displayName(row),
      cls: row.className || '',
      tone: TONES[index % TONES.length],
      avatar: row.avatarText || displayName(row).slice(0, 1) || '?',
      avatarUrl: row.avatarUrl || undefined,
      solved: row.solved ?? 0,
      penalty: row.penalty ?? 0,
      totalScore: row.totalScore ?? 0,
      scoreTimeMs: row.scoreTimeMs ?? null,
      me: Boolean(row.me),
      virtual: Boolean(row.virtual),
      rank: row.rank,
      cells,
    };
  });
}

export type ProblemStatMap = { firstRowIndex: number; solvedCount: number }[];

/**
 * 复用后端 problemStats（solvedCount / firstBlood），替代前端逐题重算一血与 AC 人数。
 * firstRowIndex 为 oneblood 选手在榜单 rows 中的索引（不在榜/无记录为 -1）。
 */
export function mapProblemStats(board: ContestStandingBoard | null | undefined, problems: ContextProblemRef[]): ProblemStatMap {
  const stats = board?.problemStats ?? [];
  const rowIndexById = new Map((board?.rows ?? []).map((r, i) => [r.userId, i]));
  return problems.map((p) => {
    const st = stats.find((s) => s.problemId != null && s.problemId === p.problemId)
      ?? stats.find((s) => s.label === p.label);
    const firstUserId = st?.firstBlood?.userId;
    return {
      firstRowIndex: firstUserId != null && rowIndexById.has(firstUserId) ? rowIndexById.get(firstUserId)! : -1,
      solvedCount: st?.solvedCount ?? 0,
    };
  });
}

/** @deprecated 演示数据生成器已退役，保留空实现避免旧引用炸裂 */
export function buildStandings(_probs: ContextProblemRef[], _frozen: boolean): StandingRow[] {
  return [];
}
