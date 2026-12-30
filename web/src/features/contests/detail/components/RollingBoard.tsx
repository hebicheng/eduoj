import { AppLink } from '../../../../shared/ui/AppLink';
import { ChevronLeft, ChevronRight, Maximize2, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ContestRollboard } from '../../../../shared/types';
import { Avatar } from '../../../../shared/ui';
import { profileHref } from '../../../../shared/lib/router';
import { BalloonIcon } from '../../components/BalloonIcon';
import { fmtMin } from '../../utils/contest';
import {
  buildRollboardState,
  locateNextReveal,
  peekNextReveal,
  revealBadge,
  revealNext,
  type RevealResult,
  type RevealTarget,
  type RollboardState,
  type RollCellState,
  type RollRow,
} from '../../utils/rollboard';

/** FLIP 跃升动画时长（ms） */
const FLIP_MS = 700;
/** 格子闪烁时长（ms）：先闪烁，闪烁结束后才出结果 */
const FLASH_MS = 2000;

/** 快照：用于回放 */
interface Snapshot {
  rows: RollRow[];
  revealed: Map<string, number>;
  done: Map<string, boolean>;
  revealedCount: number;
  stateDone: boolean;
}

function snapshotState(state: RollboardState): Snapshot {
  return {
    rows: state.rows.map((r) => ({
      ...r,
      cells: r.cells.map((c) => ({ ...c })),
    })),
    revealed: new Map([...state.groups].map(([k, g]) => [k, g.revealed])),
    done: new Map([...state.groups].map(([k, g]) => [k, g.done])),
    revealedCount: state.revealedCount,
    stateDone: state.done,
  };
}

function restoreSnapshot(state: RollboardState, snap: Snapshot) {
  state.rows = snap.rows;
  for (const [k, g] of state.groups) {
    g.revealed = snap.revealed.get(k) ?? 0;
    g.done = snap.done.get(k) ?? false;
  }
  state.revealedCount = snap.revealedCount;
  state.done = snap.stateDone;
}

/** 正在闪烁、结果尚未公开的格子 */
interface PendingReveal {
  userId: string;
  problemIndex: number;
}

export function RollingBoard({
  contestTitle,
  probLabels,
  roll,
  onClose,
  balloonColors,
  showOnBoard,
  probIdByLabel,
}: {
  contestTitle: string;
  probLabels: string[];
  roll: ContestRollboard;
  onClose: () => void;
  /** 每题气球颜色（problemId -> hex）；题头显示用 */
  balloonColors?: Record<string, string>;
  /** 题头是否显示气球（ACM 配置开关；undefined 视为不显示） */
  showOnBoard?: boolean;
  /** 题号 -> problemId 映射（取气球颜色用；缺失时回退题号） */
  probIdByLabel?: Record<string, string>;
}) {
  const [state, setState] = useState<RollboardState>(() => buildRollboardState(roll, probLabels));
  const [history, setHistory] = useState<Snapshot[]>([]);
  /** 正在闪烁、结果尚未公开的格子 */
  const [pendingReveal, setPendingReveal] = useState<PendingReveal | null>(null);
  /** 正在跃升的行（蓝标跟随）；动画结束后回到待揭示行 */
  const [jumpUserId, setJumpUserId] = useState<string | null>(null);
  const pendingTargetRef = useRef<RevealTarget | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const jumpTimerRef = useRef<number | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  // 下一个待揭示的行（蓝标默认位置）：随榜单重排自动跳到新的目标行
  const nextTarget = useMemo(() => peekNextReveal(state), [state]);
  // 蓝标位置：跃升期间跟随跃升行，否则落在待揭示行
  const focusedUserId = jumpUserId ?? nextTarget?.userId ?? null;

  // FLIP：记录上一帧每个 userId 行的 top（内容坐标）
  const prevTopRef = useRef<Map<string, number>>(new Map());
  const tableBodyRef = useRef<HTMLTableSectionElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // 卸载时清理定时器
  useEffect(() => () => {
    if (flashTimerRef.current != null) window.clearTimeout(flashTimerRef.current);
    if (jumpTimerRef.current != null) window.clearTimeout(jumpTimerRef.current);
  }, []);

  // 待揭示行始终聚焦视野：滚动到屏幕中间
  // 规则：任何时候都把目标行滚到视口中间；目标行在顶部区域时（targetTop 为负）clamp 到 0（即滚动条停在最上面）；
  // 底部由 scroller 的 padding-bottom 留白保证最后一行也能居中。跃升期间（jumpUserId 非空）不滚动。
  useLayoutEffect(() => {
    if (!nextTarget || jumpUserId) return;
    const scroller = scrollRef.current;
    const tr = tableBodyRef.current?.querySelector<HTMLTableRowElement>(`tr[data-uid="${nextTarget.userId}"]`);
    if (!scroller || !tr) return;
    const viewportH = scroller.clientHeight;
    // 行相对滚动容器内容顶部的偏移（内容坐标，滚动无关）
    const rowTop = tr.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    const rowH = tr.offsetHeight;
    const targetTop = rowTop - (viewportH - rowH) / 2;
    scroller.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  }, [nextTarget, jumpUserId]);

  // 全屏锁定滚动 + Esc/方向键
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      if (e.key === ' ') { e.preventDefault(); stepForward(); return; }
      if (e.key === 'Enter') { e.preventDefault(); stepForward(); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); stepForward(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); stepBackward(); return; }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stepForward = useCallback(() => {
    const s = stateRef.current;
    if (s.done || pendingTargetRef.current) return;
    const target = locateNextReveal(s);
    if (!target) {
      s.done = true;
      setState({ ...s });
      return;
    }
    // 阶段一：标记该格子开始闪烁，结果暂不公开
    pendingTargetRef.current = target;
    setPendingReveal({ userId: target.userId, problemIndex: target.problemIndex });
    // 阶段二：闪烁结束后才真正揭示结果并重排
    flashTimerRef.current = window.setTimeout(() => {
      const cur = stateRef.current;
      const t = pendingTargetRef.current;
      if (!t) return;
      const snap = snapshotState(cur);
      const result: RevealResult = revealNext(cur, t);
      setHistory((h) => [...h, snap]);
      pendingTargetRef.current = null;
      setPendingReveal(null);
      // 蓝标跟随跃升行，动画结束后回到新的待揭示行
      setJumpUserId(t.userId);
      jumpTimerRef.current = window.setTimeout(() => setJumpUserId(null), FLIP_MS);
      setState({ ...cur, rows: [...cur.rows], groups: cur.groups });
      void result;
    }, FLASH_MS);
  }, []);

  const stepBackward = useCallback(() => {
    const s = stateRef.current;
    // 若正在闪烁（结果未公开），先取消闪烁回到上一稳定状态
    if (pendingTargetRef.current) {
      if (flashTimerRef.current != null) window.clearTimeout(flashTimerRef.current);
      pendingTargetRef.current = null;
      setPendingReveal(null);
      return;
    }
    if (jumpTimerRef.current != null) window.clearTimeout(jumpTimerRef.current);
    setJumpUserId(null);
    setHistory((h) => {
      if (h.length === 0) return h;
      const next = [...h];
      const snap = next.pop()!;
      restoreSnapshot(s, snap);
      setState({ ...s, rows: [...s.rows] });
      return next;
    });
  }, []);

  // FLIP：行位置变化动画
  // 用"内容坐标"（rect.top + scrollTop）测量，避免滚动条位移被误判为行移动导致乱滚。
  useLayoutEffect(() => {
    const body = tableBodyRef.current;
    const scroller = scrollRef.current;
    if (!body || !scroller) return;
    const rows = body.querySelectorAll<HTMLTableRowElement>('tr[data-uid]');
    const currentTop = new Map<string, number>();
    rows.forEach((tr) => {
      const uid = tr.getAttribute('data-uid')!;
      // 内容坐标：视口位置 + 滚动偏移，与滚动条位置无关
      currentTop.set(uid, tr.getBoundingClientRect().top + scroller.scrollTop);
    });
    // 对每个行：oldTop - newTop 的差值作为位移
    for (const [uid, newTop] of currentTop) {
      const oldTop = prevTopRef.current.get(uid);
      if (oldTop === undefined || Math.abs(oldTop - newTop) < 0.5) continue;
      const tr = body.querySelector<HTMLTableRowElement>(`tr[data-uid="${uid}"]`);
      if (!tr) continue;
      const dy = oldTop - newTop;
      tr.style.transition = 'none';
      tr.style.transform = `translateY(${dy}px)`;
      // 强制 reflow
      void tr.getBoundingClientRect();
      tr.style.transition = `transform ${FLIP_MS}ms cubic-bezier(.22,.61,.36,1)`;
      tr.style.transform = 'translateY(0)';
    }
    prevTopRef.current = currentTop;
  }, [state]);

  const total = state.totalReveals;
  const progress = total === 0 ? 0 : Math.min(1, state.revealedCount / total);

  return (
    <div className="rollboard-overlay">
      <div className="rollboard-bar">
        <div className="rollboard-bar-info">
          <b className="rollboard-title">{contestTitle} · 滚榜</b>
          <span className="rollboard-count">
            已揭示 {state.revealedCount} / {total}
            <span className="rollboard-progress"><span style={{ width: `${progress * 100}%` }} /></span>
          </span>
        </div>
        <div className="rollboard-actions">
          <button className="btn btn-ghost btn-sm" onClick={stepBackward} disabled={history.length === 0 && !pendingReveal} title="后退（←）">
            <ChevronLeft style={{ width: 15, height: 15 }} />上一步
          </button>
          <button className="btn btn-ghost btn-sm" onClick={stepForward} disabled={state.done || Boolean(pendingReveal)} title="下一条（空格/→）">
            {state.done ? '已结束' : pendingReveal ? '揭示中…' : <><ChevronRight style={{ width: 15, height: 15 }} />下一条</>}
          </button>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={onClose} title="退出（Esc）">
            <X style={{ width: 15, height: 15 }} />
          </button>
        </div>
      </div>

      <div className="rollboard-body" ref={scrollRef}>
        <div className="scroll-x">
          <table className="board rollboard">
            <thead>
              <tr>
                <th style={{ width: 46 }}>排名</th>
                <th className="lft" style={{ minWidth: 200 }}>选手</th>
                <th style={{ width: 58 }}>解题</th>
                <th style={{ width: 70 }}>罚时</th>
                {probLabels.map((label) => (
                  <th key={label} style={{ width: 66 }}>
                    <span className="board-problem-head">
                      {showOnBoard && balloonColors?.[probIdByLabel?.[label] ?? label] ? (
                        <BalloonIcon color={balloonColors[probIdByLabel?.[label] ?? label]} size={13} title={`气球 ${balloonColors[probIdByLabel?.[label] ?? label]}`} />
                      ) : null}
                      {label}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody ref={tableBodyRef}>
              {state.rows.map((r, ri) => (
                <RollRowView
                  key={r.userId}
                  row={r}
                  index={ri}
                  focused={focusedUserId === r.userId}
                  pendingReveal={pendingReveal}
                  revealSeq={state.revealedCount}
                />
              ))}
            </tbody>
          </table>
        </div>
        {state.done ? (
          <div className="rollboard-done">
            <Maximize2 style={{ width: 16, height: 16 }} /> 全部提交已揭示，榜单已收敛为最终排名
          </div>
        ) : null}
      </div>

      <div className="rollboard-hint">
        <kbd>空格</kbd> / <kbd>→</kbd> 下一条 · <kbd>←</kbd> 上一步 · <kbd>Esc</kbd> 退出
      </div>
    </div>
  );
}

function RollRowView({
  row, index, focused, pendingReveal, revealSeq,
}: {
  row: RollRow;
  index: number;
  /** 是否为下一个待揭示行（蓝色聚焦标识） */
  focused: boolean;
  pendingReveal: PendingReveal | null;
  revealSeq: number;
}) {
  return (
    <tr data-uid={row.userId} className={focused ? 'rollboard-last' : ''}>
      <td className="rk"><span className="rank">{index + 1}</span></td>
      <td className="player">
        <div className="pwrap">
          {row.avatarUrl ? (
            <Avatar name={row.name} avatarUrl={row.avatarUrl} size="sm" />
          ) : (
            <span className={`avatar sm ${row.tone}`}>{row.avatar}</span>
          )}
          <div>
            {profileHref(row.userId) ? (
              <AppLink className="board-player-name" href={profileHref(row.userId)!}>{row.name}</AppLink>
            ) : (
              <b>{row.name}</b>
            )}
            {row.virtual ? ' · 虚拟' : ''}
          </div>
        </div>
      </td>
      <td className="solved" style={{ color: row.solved > 0 ? 'var(--ac-board)' : 'var(--ink)' }}>{row.solved}</td>
      <td className="pen">{fmtMin(row.penalty)}</td>
      {row.cells.map((c, ci) => (
        <RollCellView
          key={ci}
          cell={c}
          pending={Boolean(pendingReveal && pendingReveal.userId === row.userId && pendingReveal.problemIndex === ci)}
          revealSeq={revealSeq}
        />
      ))}
    </tr>
  );
}

function RollCellView({
  cell, pending, revealSeq,
}: {
  cell: RollCellState;
  pending: boolean;
  revealSeq: number;
}) {
  const remaining = revealBadge(cell);
  // 已 AC：一血加深绿（cell.first 由后端按"该题最早 AC"标记），与普通榜单一致，无文字标签
  if (cell.state === 'ac') {
    return (
      <td>
        <span className={`pcell ac ${cell.first ? 'first' : ''}`} key={pending ? `f${revealSeq}` : 'static'}>
          <span className="tm">{fmtMin(cell.tm)}</span>
          {cell.wrong > 0 ? <span className="tries">+{cell.wrong}</span> : null}
        </span>
      </td>
    );
  }
  // 还有封榜后未揭示提交：格子中间显示 +N（剩余次数）
  if (remaining > 0) {
    return (
      <td>
        <span className={`pcell roll-pending ${pending ? 'roll-flash' : ''}`} key={pending ? `f${revealSeq}` : 'static'}>
          <span className="tm">+{remaining}</span>
        </span>
      </td>
    );
  }
  // 全部揭示完毕仍未通过：红色 -N
  if (cell.state === 'wa') {
    return (
      <td>
        <span className={`pcell wa ${pending ? 'roll-flash' : ''}`} key={pending ? `f${revealSeq}` : 'static'}>
          <span className="tm">-{cell.tries}</span>
        </span>
      </td>
    );
  }
  // 未提交
  return (
    <td>
      <span className={`pcell empty ${pending ? 'roll-flash' : ''}`} key={pending ? `f${revealSeq}` : 'static'}>
        <span className="tm">·</span>
      </span>
    </td>
  );
}
