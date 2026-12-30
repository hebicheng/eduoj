import { Skeleton } from '../../../../shared/ui/Skeleton';
import { AppLink } from '../../../../shared/ui/AppLink';
import { Expand, Info, Lock, Medal, RefreshCw, Trophy, UserRound } from 'lucide-react';
import { Avatar, Button, Card, CardHeader, EmptyState } from '../../../../shared/ui';
import type { Contest } from '../../../../shared/types';
import { profileHref } from '../../../../shared/lib/router';
import { BalloonIcon } from '../../components/BalloonIcon';
import { BOARD_COL, fmtMin } from '../../utils/contest';
import type { StandingRow } from '../../utils/standings';

export function StandingTab({
  contest, probLabels, standings, frozen, firstBy, solveCount, pageFull, onToggleFull, onRefresh, loading, updatedAt, format,
  view = 'all', onViewChange,
  canRoll = false, onRoll,
  balloonColors, showOnBoard, probIdByLabel,
}: {
  contest: Contest;
  probLabels: string[];
  standings: StandingRow[];
  frozen: boolean;
  firstBy: number[];
  solveCount: (i: number) => number;
  pageFull: boolean;
  onToggleFull: () => void;
  onRefresh?: () => void;
  loading?: boolean;
  updatedAt?: string | null;
  format?: string;
  /** 榜单视角：all 全部 / official 正式 / virtual 虚拟（仅展示隔离，不影响成绩） */
  view?: 'all' | 'official' | 'virtual';
  onViewChange?: (value: 'all' | 'official' | 'virtual') => void;
  /** 是否可滚榜（管理员 + 比赛已结束 + ACM 已封榜） */
  canRoll?: boolean;
  onRoll?: () => void;
  /** 每题气球颜色（problemId -> hex）；题头显示用 */
  balloonColors?: Record<string, string>;
  /** 题头是否显示气球（ACM 配置开关；undefined 视为不显示） */
  showOnBoard?: boolean;
  /** 题号 -> problemId 映射（取气球颜色用；缺失时回退题号） */
  probIdByLabel?: Record<string, string>;
}) {
  const isIoi = (format || contest.format) === 'OI';

  return (
    <div className="board-standalone">
      {frozen ? (
        <div className="freeze-bar">
          <span className="badge tle"><Lock />已封榜</span>
          <span className="freeze-tip">封榜后的提交结果暂不公开，最终排名以赛后解封为准。管理员始终可查看 live 榜。</span>
        </div>
      ) : null}

      <Card>
        <CardHeader
          title={frozen ? '排行榜已封榜' : '实时排行榜'}
          icon={<Trophy style={{ color: 'var(--brand)' }} />}
          action={(
            <div className="flex items-center gap-8">
              {/* 虚拟行与正式行分开物化/排名，视角切换只是展示隔离；虚拟参赛只能赛后发起 */}
              {contest.allowVirtual && contest.status === 'ended' ? (
                <div className="segmented" style={{ margin: 0 }}>
                  {([['all', '全部'], ['official', '正式'], ['virtual', '虚拟']] as const).map(([key, label]) => (
                    <button key={key} className={view === key ? 'active' : ''} onClick={() => onViewChange?.(key)}>{label}</button>
                  ))}
                </div>
              ) : null}
              {updatedAt ? <span className="muted t-xs">更新于 {new Date(updatedAt).toLocaleTimeString('zh-CN')}</span> : null}
              {onRefresh ? (
                <Button className="btn-ghost btn-sm" icon={<RefreshCw />} disabled={loading} onClick={onRefresh}>
                  {loading ? '刷新中' : '刷新'}
                </Button>
              ) : null}
              {/* 滚榜入口：管理员 + 比赛结束后可见；与刷新按钮同款样式，置于其右侧 */}
              {canRoll ? (
                <Button className="btn-ghost btn-sm" onClick={onRoll} disabled={loading}>
                  <Trophy style={{ width: 14, height: 14 }} />滚榜
                </Button>
              ) : null}
              {!pageFull ? (
                <button className="btn btn-ghost btn-sm btn-icon" onClick={onToggleFull} title="全屏榜单">
                  <Expand style={{ width: 15, height: 15 }} />
                </button>
              ) : null}
            </div>
          )}
        />
        <div className="board-legend" aria-label="榜单格子颜色说明">
          <span className="board-legend-label">格子说明</span>
          {isIoi ? (
            <>
              <span className="lg"><span className="sw" style={{ background: 'var(--ac-board)' }} />满分</span>
              <span className="lg"><span className="sw" style={{ background: 'var(--pe-soft)', border: '1px solid var(--pe)' }} />部分分</span>
              <span className="lg"><span className="sw" style={{ background: 'var(--wa-soft)', border: '1px solid #f4c6c8' }} />0 分</span>
            </>
          ) : (
            <>
              <span className="lg"><span className="sw" style={{ background: 'var(--ac-board)' }} />已通过</span>
              <span className="lg"><span className="sw" style={{ background: 'var(--wa-soft)', border: '1px solid #f4c6c8' }} />未通过</span>
            </>
          )}
          {frozen ? <span className="lg"><span className="sw" style={{ background: 'var(--tle-soft)', border: '1px solid #f3dcae' }} />封榜待定</span> : null}
          <span className="lg"><span className="sw empty" />未提交</span>
        </div>
        {view === 'all' && contest.allowVirtual && contest.status === 'ended' ? (
          <div className="muted t-xs" style={{ padding: '8px 14px 0' }}>
            <Info style={{ width: 13, height: 13, verticalAlign: -2 }} /> 全部视角为正式与虚拟统一混排；虚拟成绩按各自虚拟窗口计分（相对正式比赛起点），带「· 虚拟」标记。
          </div>
        ) : null}
        {standings.length === 0 ? (
          <div className="card-pad">
            {loading ? <Skeleton layout="table" label="正在加载榜单" /> : (
              <EmptyState title="暂无榜单数据" detail="选手提交后，榜单会自动更新。" icon={<Medal />} />
            )}
          </div>
        ) : (
          <div className="scroll-x">
            <table className="board">
              <thead>
                <tr>
                  <th style={{ width: BOARD_COL.rank }}>排名</th>
                  <th className="lft" style={{ minWidth: 200 }}>选手</th>
                  <th style={{ width: BOARD_COL.solved }}>{isIoi ? '总分' : '解题'}</th>
                  <th style={{ width: BOARD_COL.penalty }}>{isIoi ? '用时' : '罚时'}</th>
                  {probLabels.map((label, i) => (
                    <th key={label || i} style={{ width: BOARD_COL.problem }}>
                      <span className="board-problem-head">
                        {showOnBoard && balloonColors?.[probIdByLabel?.[label] ?? label] ? (
                          <BalloonIcon color={balloonColors[probIdByLabel?.[label] ?? label]} size={13} title={`气球 ${balloonColors[probIdByLabel?.[label] ?? label]}`} />
                        ) : null}
                        {label}
                      </span>
                      <span className="pacc">{solveCount(i)} {isIoi ? '得分' : 'AC'}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {standings.map((r, ri) => (
                  <tr key={r.id} className={r.me ? 'me' : ''}>
                    <td className="rk">
                      <span className={ri < 3 ? `rank r${ri + 1}` : 'rank'}>
                        {ri < 3 ? <Medal style={{ width: 18, height: 18 }} /> : (r.rank ?? ri + 1)}
                      </span>
                    </td>
                    <td className="player">
                      <div className="pwrap">
                        {r.avatarUrl ? (
                          <Avatar name={r.name} avatarUrl={r.avatarUrl} size="sm" />
                        ) : (
                          <span className={`avatar sm ${r.tone}`}>{r.avatar}</span>
                        )}
                        <div>
                          {profileHref(r.id) ? (
                            <AppLink className="board-player-name" href={profileHref(r.id)!}>{r.name}</AppLink>
                          ) : (
                            <b>{r.name}</b>
                          )}
                          {r.virtual ? ' · 虚拟' : ''}
                        </div>
                        {r.me ? <span className="tag-me" style={{ marginLeft: 4 }}><UserRound style={{ width: 12, height: 12 }} />我</span> : null}
                      </div>
                    </td>
                    <td className="solved" style={{ color: (isIoi ? r.totalScore : r.solved) > 0 ? 'var(--ac-board)' : 'var(--ink)' }}>
                      {isIoi ? r.totalScore : r.solved}
                    </td>
                    <td className="pen">{isIoi ? (r.scoreTimeMs == null ? '—' : fmtMin(r.scoreTimeMs / 60_000)) : fmtMin(r.penalty)}</td>
                    {r.cells.map((c, ci) => {
                      if (c.state === 'ac') {
                        const isFirst = Boolean(c.first) || firstBy[ci] === ri;
                        return (
                          <td key={ci}>
                            <span className={`pcell ac ${isFirst ? 'first' : ''}`}>
                              <span className="tm">{fmtMin(c.tm)}</span>
                              {c.wrong > 0 ? <span className="tries">+{c.wrong}</span> : null}
                            </span>
                          </td>
                        );
                      }
                      if (c.state === 'score') {
                        const tone = c.score <= 0 ? 'score-zero' : c.score >= c.fullScore ? 'score-full' : 'score-partial';
                        return (
                          <td key={ci}>
                            <span className={`pcell ${tone}`} title={`${c.score} / ${c.fullScore} 分`}>
                              <span className="tm">{c.score}</span>
                            </span>
                          </td>
                        );
                      }
                      if (c.state === 'wa') return <td key={ci}><span className="pcell wa"><span className="tm">-{c.tries}</span></span></td>;
                      if (c.state === 'pend') return <td key={ci}><span className="pcell pend"><Lock style={{ width: 13, height: 13 }} /><span className="tries">待出结果</span></span></td>;
                      return <td key={ci}><span className="pcell empty">·</span></td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="board-rule">
          <Info style={{ width: 14, height: 14, flex: 'none', color: 'var(--ink-3)' }} />
          {isIoi
            ? 'OI 榜单按总分降序；同分按达到该分数的更早时刻优先。'
            : 'ACM 榜单按解题数降序、总罚时升序、最后 AC 时刻升序。每次错误提交在通过该题后计罚时。'}
        </div>
      </Card>
    </div>
  );
}
