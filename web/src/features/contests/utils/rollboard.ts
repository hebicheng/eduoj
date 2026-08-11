import type { ContestRollboard, ContestStandingRow } from '../../../shared/types';

/**
 * ACM 滚榜引擎（纯函数，无 DOM/React 依赖，便于单测）。
 *
 * 机制（业界标准）：
 * - 初始榜单 = 封榜时刻榜单（rollboard.rows）
 * - 封榜后有提交的格子显示角标 = 该题封榜后提交数
 * - 每次操作揭示一条提交：定位「当前榜单排名最低且仍有未揭示提交的选手」，
 *   该选手按题目顺序（A→B→C）取第一道仍有未揭示提交的题，揭示下一条
 * - 揭示后增量重算该选手行并重排；名次上升的行由 UI 做跃升动画
 */

export type RollVerdict = string | null;

export interface RollSubmission {
  submissionId: string;
  verdict: RollVerdict;
  submitMinutes: number;
}

export interface RevealGroup {
  userId: string;
  problemLabel: string;
  problemIndex: number;
  frozenWrong: number;
  firstBlood: boolean;
  submissions: RollSubmission[];
  /** 已揭示条数（该题出现 AC 后停止） */
  revealed: number;
  /** 该题是否已揭示完毕（出现 AC 或全部提交揭完） */
  done: boolean;
}

export type RollCellState =
  | { state: 'empty'; revealTotal: number; revealed: number }
  | { state: 'wa'; tries: number; revealTotal: number; revealed: number }
  | { state: 'ac'; tm: number; wrong: number; first: boolean; revealTotal: number; revealed: number };

export interface RollRow {
  userId: string;
  name: string;
  cls: string;
  tone: string;
  avatar: string;
  avatarUrl?: string;
  solved: number;
  penalty: number;
  scoreTimeMs: number | null;
  virtual: boolean;
  rank: number;
  cells: RollCellState[];
}

export interface RollboardState {
  rows: RollRow[];
  groups: Map<string, RevealGroup>; // key: `${userId}:${problemLabel}`
  penaltyMinutes: number;
  ceCountsPenalty: boolean;
  totalReveals: number;
  revealedCount: number;
  done: boolean;
  /** 题目 label 顺序（与榜单列顺序一致），供引擎按题目顺序定位 */
  problemLabels: string[];
}

const TONES = ['g5', 'g3', 'g4', 'g2'];

function isAc(v: RollVerdict) {
  return v != null && v.toUpperCase() === 'AC';
}

/** 罚时计数：CE 仅在 ceCountsPenalty 时计入（与后端 computeAcmCell 一致） */
function countsAsWrong(v: RollVerdict, ceCountsPenalty: boolean) {
  if (v == null) return false;
  const up = v.toUpperCase();
  if (up === 'AC' || up === 'PENDING' || up === 'JUDGING' || up === 'QUEUED' || up === 'RUNNING') return false;
  if (up === 'CE' && !ceCountsPenalty) return false;
  return true;
}

function displayName(row: ContestStandingRow) {
  return row.realName || row.handle || row.username || row.userId;
}

function cellFromFrozen(raw: unknown): { state: 'empty' | 'wa' | 'ac'; tries: number; tm: number; wrong: number } {
  if (!raw || typeof raw !== 'object') return { state: 'empty', tries: 0, tm: 0, wrong: 0 };
  const cell = raw as Record<string, unknown>;
  const state = String(cell.state || 'empty');
  if (state === 'ac') {
    return { state: 'ac', tries: 0, tm: Number(cell.time ?? 0), wrong: Number(cell.wrong ?? 0) };
  }
  if (state === 'wa') {
    return { state: 'wa', tries: Number(cell.tries ?? 0), tm: 0, wrong: 0 };
  }
  return { state: 'empty', tries: 0, tm: 0, wrong: 0 };
}

/** 从后端数据构建初始滚榜状态 */
export function buildRollboardState(roll: ContestRollboard, problems: string[]): RollboardState {
  const penaltyMinutes = roll.penaltyMinutes ?? 20;
  const ceCountsPenalty = Boolean(roll.ceCountsPenalty);
  const groups = new Map<string, RevealGroup>();
  const byUser = new Map<string, Map<string, RevealGroup>>();
  let totalReveals = 0;
  for (const g of roll.reveals ?? []) {
    const problemIndex = problems.indexOf(g.problemLabel);
    if (problemIndex < 0) continue;
    const group: RevealGroup = {
      userId: g.userId,
      problemLabel: g.problemLabel,
      problemIndex,
      frozenWrong: g.frozenWrong ?? 0,
      firstBlood: Boolean(g.firstBlood),
      submissions: (g.submissions ?? []).map((s) => ({
        submissionId: s.submissionId,
        verdict: s.verdict ?? null,
        submitMinutes: s.submitMinutes ?? 0,
      })),
      revealed: 0,
      done: false,
    };
    groups.set(`${g.userId}:${g.problemLabel}`, group);
    if (!byUser.has(g.userId)) byUser.set(g.userId, new Map());
    byUser.get(g.userId)!.set(g.problemLabel, group);
    // 一次按键揭示一个格子的全部提交（按格子计 1，而非按提交条数）
    totalReveals += 1;
  }

  const rows: RollRow[] = (roll.rows ?? []).map((row, index) => {
    const cells = problems.map((label) => {
      const frozen = cellFromFrozen(row.cells?.[label]);
      const group = byUser.get(row.userId)?.get(label);
      const revealTotal = group ? group.submissions.length : 0;
      if (frozen.state === 'ac') {
        const first = Boolean((row.cells?.[label] as Record<string, unknown> | undefined)?.first);
        return { state: 'ac' as const, tm: frozen.tm, wrong: frozen.wrong, first, revealTotal, revealed: 0 };
      }
      if (frozen.state === 'wa') return { state: 'wa' as const, tries: frozen.tries, revealTotal, revealed: 0 };
      return { state: 'empty' as const, revealTotal, revealed: 0 };
    });
    return {
      userId: row.userId,
      name: displayName(row),
      cls: row.className || '',
      tone: TONES[index % TONES.length],
      avatar: row.avatarText || displayName(row).slice(0, 1) || '?',
      avatarUrl: row.avatarUrl || undefined,
      solved: row.solved ?? 0,
      penalty: row.penalty ?? 0,
      scoreTimeMs: row.scoreTimeMs ?? null,
      virtual: Boolean(row.virtual),
      rank: row.rank ?? index + 1,
      cells,
    };
  });
  // 榜单名次从上往下递增：以 rank 升序兜底排序（后端权威榜已有序，这里防御异常顺序）
  rows.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));

  const state: RollboardState = {
    rows,
    groups,
    penaltyMinutes,
    ceCountsPenalty,
    totalReveals,
    revealedCount: 0,
    done: totalReveals === 0,
    problemLabels: problems,
  };
  return state;
}

export interface RevealTarget {
  rowIndex: number;
  userId: string;
  problemIndex: number;
  problemLabel: string;
  group: RevealGroup;
  /** 本次揭示的提交 */
  submission: RollSubmission;
}

/**
 * 定位下一次要揭示的目标：
 * 扫描当前榜单（从最后一名开始），找到排名最低且仍有未揭示提交的选手；
 * 该选手按题目顺序取第一道仍有未揭示提交的题。
 */
export function locateNextReveal(state: RollboardState): RevealTarget | null {
  for (let i = state.rows.length - 1; i >= 0; i--) {
    const row = state.rows[i];
    const userGroups = new Map<string, RevealGroup>();
    for (const [key, g] of state.groups) {
      if (g.userId === row.userId) userGroups.set(g.problemLabel, g);
    }
    if (userGroups.size === 0) continue;
    for (let p = 0; p < row.cells.length; p++) {
      const label = state.problemLabels[p];
      const group = userGroups.get(label);
      if (!group || group.done) continue;
      const submission = group.submissions[group.revealed];
      if (!submission) {
        group.done = true;
        continue;
      }
      return { rowIndex: i, userId: row.userId, problemIndex: p, problemLabel: label, group, submission };
    }
  }
  return null;
}

/** 只读版定位下一个待揭示目标（不修改任何 state，用于 UI 预告聚焦） */
export function peekNextReveal(state: RollboardState): RevealTarget | null {
  for (let i = state.rows.length - 1; i >= 0; i--) {
    const row = state.rows[i];
    let foundGroup: RevealGroup | null = null;
    for (const g of state.groups.values()) {
      if (g.userId === row.userId && !g.done) {
        const submission = g.submissions[g.revealed];
        if (submission) {
          foundGroup = g;
          break;
        }
      }
    }
    if (!foundGroup) continue;
    const p = state.problemLabels.indexOf(foundGroup.problemLabel);
    if (p < 0) continue;
    return {
      rowIndex: i,
      userId: row.userId,
      problemIndex: p,
      problemLabel: foundGroup.problemLabel,
      group: foundGroup,
      submission: foundGroup.submissions[foundGroup.revealed],
    };
  }
  return null;
}

export interface RevealResult {
  state: RollboardState;
  target: RevealTarget | null;
  /** 本次揭示是否产生 AC */
  acHappened: boolean;
  /** 揭示选手揭示前后名次（-1 表示未变/不可用） */
  prevRank: number;
  nextRank: number;
}

/**
 * 揭示一个格子的全部提交（一次按键 = 一个格子）并重算/重排。
 * 返回新的 state（原地修改 rows/groups，为便于 React 引用稳定性，建议调用方克隆）。
 */
export function revealNext(state: RollboardState, target: RevealTarget): RevealResult {
  const { problemIndex, group } = target;
  const row = state.rows[target.rowIndex];
  const prevRank = row.rank;
  // 该格子是否 AC：取第一个 AC 提交（该题只要最终通过即为 AC）
  const acIndex = group.submissions.findIndex((s) => isAc(s.verdict));
  const isAccepted = acIndex >= 0;

  // 一次揭示该格子全部提交
  group.revealed = group.submissions.length;
  group.done = true;
  state.revealedCount += 1;

  // 重算该选手所有格子（从已揭示提交推导该题最终状态）
  const cells = row.cells;
  for (let p = 0; p < cells.length; p++) {
    const label = state.problemLabels[p];
    const g = state.groups.get(`${row.userId}:${label}`);
    if (!g) continue;
    const revealedSubs = g.submissions.slice(0, g.revealed);
    const gAcIndex = revealedSubs.findIndex((s) => isAc(s.verdict));
    if (gAcIndex >= 0) {
      const acSub = revealedSubs[gAcIndex];
      let afterWrong = 0;
      for (let k = 0; k < gAcIndex; k++) {
        if (countsAsWrong(revealedSubs[k].verdict, state.ceCountsPenalty)) afterWrong += 1;
      }
      cells[p] = {
        state: 'ac',
        tm: acSub.submitMinutes,
        wrong: g.frozenWrong + afterWrong,
        first: g.firstBlood,
        revealTotal: g.submissions.length,
        revealed: g.revealed,
      };
    } else {
      let wrong = g.frozenWrong;
      for (const s of revealedSubs) {
        if (countsAsWrong(s.verdict, state.ceCountsPenalty)) wrong += 1;
      }
      cells[p] = { state: 'wa', tries: wrong, revealTotal: g.submissions.length, revealed: g.revealed };
    }
  }

  // 重算该选手行 solved / penalty / scoreTimeMs
  let solved = 0;
  let penalty = 0;
  let scoreTimeMs: number | null = null;
  for (const c of cells) {
    if (c.state === 'ac') {
      solved += 1;
      penalty += c.tm + c.wrong * state.penaltyMinutes;
      const ms = c.tm * 60_000;
      if (scoreTimeMs == null || ms > scoreTimeMs) scoreTimeMs = ms;
    }
  }
  row.solved = solved;
  row.penalty = penalty;
  row.scoreTimeMs = scoreTimeMs;

  // 重排（与后端 acmComparator 一致：solved 降序 → penalty 升序 → scoreTimeMs 升序 → userId 升序）
  state.rows.sort(acmCompare);
  for (let i = 0; i < state.rows.length; i++) state.rows[i].rank = i + 1;
  const nextRank = state.rows.findIndex((r) => r.userId === row.userId) + 1;

  if (state.revealedCount >= state.totalReveals) state.done = true;
  return { state, target, acHappened: isAccepted, prevRank, nextRank };
}

function acmCompare(a: RollRow, b: RollRow): number {
  if (b.solved !== a.solved) return b.solved - a.solved;
  if (a.penalty !== b.penalty) return a.penalty - b.penalty;
  const at = a.scoreTimeMs ?? Number.MAX_SAFE_INTEGER;
  const bt = b.scoreTimeMs ?? Number.MAX_SAFE_INTEGER;
  if (at !== bt) return at - bt;
  return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
}

/** 格子角标剩余数（未揭示条数）；已 AC 或无剩余返回 0（不显示） */
export function revealBadge(cell: RollCellState): number {
  if (cell.state === 'ac') return 0;
  const left = cell.revealTotal - cell.revealed;
  return left > 0 ? left : 0;
}
