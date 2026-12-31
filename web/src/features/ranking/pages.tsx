import { RequestFailure } from '../../shared/components/RequestFailure';
import { Skeleton } from '../../shared/ui/Skeleton';
import { AppLink } from '../../shared/ui/AppLink';
import { useEffect, useState } from 'react';
import { Medal, TrendingUp, Trophy, Users } from 'lucide-react';
import { api } from '../../shared/api';
import { Avatar, Badge, Card, CardHeader, EmptyState, Pagination } from '../../shared/ui';
import { profileHref } from '../../shared/lib/router';
import type { RankingBoard, RankingRow, User } from '../../shared/types';

function tierTone(tier?: string): 'gray' | 'green' | 'brand' | 'purple' | 'orange' {
  switch (tier) {
    case 'pupil': return 'green';
    case 'specialist': return 'brand';
    case 'expert': return 'purple';
    case 'master': return 'orange';
    default: return 'gray';
  }
}

function tierLabel(tier?: string) {
  switch (tier) {
    case 'pupil': return '进阶';
    case 'specialist': return '熟练';
    case 'expert': return '专家';
    case 'master': return '大师';
    default: return '新手';
  }
}

const SCOPES: Array<[string, string]> = [
  ['course', '课程'],
  ['weekly', '周榜'],
  ['monthly', '月榜'],
  ['total', '总榜'],
  ['rating', 'Rating'],
];

export function RankingPage({ user }: { user: User | null }) {
  const [scope, setScope] = useState('total');
  const [sort, setSort] = useState<'rating' | 'solved'>('rating');
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [board, setBoard] = useState<RankingBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<Error | null>(null);

  // 周/月/总榜可切换排序；Rating 固定按 Rating；课程固定按课程加权均分
  const canSort = scope === 'weekly' || scope === 'monthly' || scope === 'total';
  const isCourse = scope === 'course';

  useEffect(() => { setPage(1); }, [scope, sort]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api.getRanking({
      scope,
      sort: canSort ? sort : undefined,
      pageNo: page,
      pageSize,
    })
      .then(data => { if (active) setBoard(data); })
      .catch((e) => { if (active) { setBoard(null); setError(e); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [scope, sort, page, canSort, attempt]);

  const rows = board?.rows ?? [];
  const my = board?.myPosition;
  const podium = board?.podium ?? [];
  const movers = board?.weeklyMovers ?? [];
  const total = board?.meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const isSolved = canSort && sort === 'solved';

  // 列头：主分列名 + 是否显示"变化"列
  const scoreLabel = isCourse ? '课程加权均分' : isSolved ? '通过题数' : 'Rating';
  const showDelta = !isCourse && !(scope === 'total' && isSolved);
  const scoreUnit = isCourse ? ' 分' : isSolved ? ' 题' : '';

  return (
    <div className="grid">
      <div className="page-head">
        <div className="copy">
          <h2>排行榜</h2>
          <p>{board?.meta?.scopeLabel || '全站'} · {board?.meta?.memberCount ?? 0} 人
            {board?.meta?.updatedAt ? ` · ${new Date(board.meta.updatedAt).toLocaleString()}` : ' · 实时'}
            {isCourse ? ' · 课程加权均分 = 所有课程已发布成绩考试的加权得分率' : ''}</p>
        </div>
      </div>

      <div className="toolbar wrap gap-8">
        <div className="segmented tab-hscroll">
          {SCOPES.map(([key, label]) => (
            <button key={key} className={scope === key ? 'active' : ''} onClick={() => setScope(key)}>{label}</button>
          ))}
        </div>

        {canSort ? (
          <div className="segmented tab-hscroll">
            <button className={!isSolved ? 'active' : ''} onClick={() => setSort('rating')}>按 Rating</button>
            <button className={isSolved ? 'active' : ''} onClick={() => setSort('solved')}>按通过题数</button>
          </div>
        ) : null}
      </div>

      {error ? <RequestFailure resource="排行榜" error={error} retry={() => setAttempt(n => n + 1)} /> : null}

      <div className="split">
        <div className="stack gap-12">
          <Card>
            <CardHeader title="榜单" icon={<Medal style={{ color: 'var(--brand)' }} />} />
            {!board && loading ? <Skeleton layout="table" label="正在加载排行榜" /> : !board && error ? null : !rows.length ? (
              <EmptyState
                title={isCourse ? '暂无课程排行数据' : '暂无排行数据'}
                detail={isCourse ? '完成已发布成绩的考试后，按跨课程加权得分率展示课程能力排行。' : '完成 rated 比赛终榜结算后会生成 Rating 记录。'}
                icon={<Medal />}
              />
            ) : (
            <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 64 }}>排名</th>
                  <th>用户</th>
                  <th className="num">{scoreLabel}</th>
                  <th className="num">已通过</th>
                  {showDelta ? <th className="num">{scope === 'total' ? '累计变化' : scope === 'weekly' ? '近 7 天' : '近 30 天'}</th> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.userId} style={user && String(user.id) === String(row.userId) ? { background: 'color-mix(in oklab, var(--brand) 8%, transparent)' } : undefined}>
                    <td className="mono">#{row.rank}</td>
                    <td>
                      {profileHref(row.userId) ? (
                        <AppLink className="rank-name" href={profileHref(row.userId)!}>{row.realName || row.username}</AppLink>
                      ) : <b>{row.realName || row.username}</b>}
                      <div className="muted t-xs">{row.className || row.department || tierLabel(row.tier)}</div>
                    </td>
                    <td className="num">
                      {isCourse ? (
                        <Badge tone="brand">{row.score}<small style={{ fontSize: 11, marginLeft: 2 }}>分</small></Badge>
                      ) : (
                        <span className="num">{row.score}{scoreUnit ? <small className="muted">{scoreUnit}</small> : null}</span>
                      )}
                    </td>
                    <td className="num">{row.solved}</td>
                    {showDelta ? <td className="num">{(row.delta ?? 0) > 0 ? `+${row.delta}` : (row.delta ?? 0)}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
          </Card>
          {total > 0 ? (
            <Pagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onChange={setPage} />
          ) : null}
        </div>

        <div className="stack gap-12">
          {/* 排行侧栏（一张卡）：领奖台 + 我的位置 + 冲榜先锋 */}
          {podium.length || user || (!isCourse && movers.length) ? (
            <Card className="card-pad rank-side">
              {podium.length ? (
                <div className="rank-side-sec">
                  <div className="rank-side-hd"><Medal style={{ color: 'var(--brand)' }} />领奖台</div>
                  <div className="podium-grid">
                    {/* 经典台阶布局：第 2、第 1、第 3（第一名居中最高），头像大小分级形成台阶；
                        不足 3 人时缺失名次渲染空占位，保证第一名始终居中、名次位置不错位 */}
                    {[1, 0, 2].map((idx) => {
                      const row = podium[idx];
                      const size = idx === 0 ? 'lg' : idx === 1 ? '' : 'sm';
                      return (
                        <div key={idx} className={`podium-col ${row ? (idx === 0 ? 'g1' : idx === 1 ? 'g2' : 'g3') : 'empty'}`}>
                          {row ? (
                            <>
                              <span className="podium-avatar">
                                <Avatar name={row.realName || row.username} avatarText={row.avatarText} avatarUrl={row.avatarUrl} size={size} />
                                <span className={`podium-medal ${idx === 0 ? 'g1' : idx === 1 ? 'g2' : 'g3'}`}>{idx + 1}</span>
                              </span>
                              {profileHref(row.userId) ? (
                                <AppLink className="podium-name" href={profileHref(row.userId)!}>{row.realName || row.username}</AppLink>
                              ) : <b className="podium-name">{row.realName || row.username}</b>}
                              <span className="podium-score">{isCourse ? `${row.score} 分` : row.score}</span>
                            </>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {user ? (
                <div className="rank-side-sec">
                  <div className="rank-side-hd"><Trophy style={{ color: 'var(--brand)' }} />我的位置</div>
                  {my ? (
                    <div className="my-rank mt-12">
                      <div className="my-rank-num">#{my.rank}</div>
                      <div className="my-rank-body">
                        <b>{my.realName || my.username || user.realName || user.username}</b>
                        <div className="muted t-sm mt-4">{isCourse ? `课程加权均分 ${my.score}` : `Rating ${my.rating} · 通过 ${my.solved}`}</div>
                        {my.hint ? <div className="muted t-xs mt-6">{my.hint}</div> : null}
                      </div>
                    </div>
                  ) : (
                    <p className="muted mt-12">当前范围暂无你的名次</p>
                  )}
                  <AppLink href="/profile" className="btn btn-soft btn-sm btn-block mt-12"><Users />查看个人主页</AppLink>
                </div>
              ) : null}

              {!isCourse && movers.length ? (
                <div className="rank-side-sec">
                  <div className="rank-side-hd"><TrendingUp style={{ color: 'var(--ac)' }} />{scope === 'weekly' ? '近 7 天冲榜' : scope === 'monthly' ? '近 30 天冲榜' : '冲榜先锋'}</div>
                  <div className="stack mt-12">
                    {movers.map((row) => {
                      const delta = row.delta ?? 0;
                      const maxDelta = Math.max(1, movers[0]?.delta ?? 1);
                      const pct = Math.min(100, Math.round((Math.abs(delta) / maxDelta) * 100));
                      return (
                        <div key={`m-${row.userId}`} className="movers-item">
                          <Avatar name={row.realName || row.username} avatarText={row.avatarText} avatarUrl={row.avatarUrl} size="sm" />
                          {profileHref(row.userId) ? (
                            <AppLink className="sp movers-name" href={profileHref(row.userId)!}>{row.realName || row.username}</AppLink>
                          ) : <span className="sp movers-name">{row.realName || row.username}</span>}
                          <span className="movers-bar"><i style={{ width: `${pct}%` }} /></span>
                          <b className="movers-up">+{delta}</b>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
