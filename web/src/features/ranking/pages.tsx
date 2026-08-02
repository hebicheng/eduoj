import { useEffect, useState } from 'react';
import { Medal, Trophy, Users } from 'lucide-react';
import { api } from '../../shared/api';
import { Badge, Card, EmptyState } from '../../shared/ui';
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

export function RankingPage({ user }: { user: User | null }) {
  const [scope, setScope] = useState('global');
  const [period, setPeriod] = useState('all');
  const [sort, setSort] = useState<'rating' | 'solved'>('rating');
  const [board, setBoard] = useState<RankingBoard | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    api.getRanking({ scope, period, sort, limit: 50 })
      .then(setBoard)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
  }, [scope, period, sort]);

  const rows = board?.rows ?? [];
  const my = board?.myPosition;

  return (
    <div className="grid">
      <div className="page-head">
        <div className="copy">
          <h2>排行榜</h2>
          <p>{board?.meta?.scopeLabel || '全站'} · {board?.meta?.memberCount ?? 0} 人 · {board?.meta?.updatedAt ? new Date(board.meta.updatedAt).toLocaleString() : '实时'}</p>
        </div>
      </div>
      <div className="toolbar">
        <div className="segmented">
          {[['class', '班级'], ['course', '课程'], ['school', '全校'], ['global', '全球 Rating']].map(([key, label]) => (
            <button key={key} className={scope === key ? 'active' : ''} onClick={() => setScope(key)}>{label}</button>
          ))}
        </div>
        <div className="segmented">
          {[['week', '周榜'], ['month', '月榜'], ['all', '总榜']].map(([key, label]) => (
            <button key={key} className={period === key ? 'active' : ''} onClick={() => setPeriod(key)}>{label}</button>
          ))}
        </div>
        <div className="segmented">
          {([['rating', '排序:Rating'], ['solved', '排序:通过题数']] as const).map(([key, label]) => (
            <button key={key} className={sort === key ? 'active' : ''} onClick={() => setSort(key)}>{label}</button>
          ))}
        </div>
      </div>

      {error ? <EmptyState title="排行榜加载失败" detail={error} /> : null}
      {loading && !board ? <EmptyState title="正在加载排行榜" /> : null}

      <div className="split">
        <Card>
          {rows.length === 0 && !loading ? (
            <EmptyState title="暂无排行数据" detail="完成 rated 比赛终榜结算后会生成 Rating 记录。" />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>排名</th>
                  <th>用户</th>
                  <th>Rating</th>
                  <th>已通过</th>
                  <th>近期变化</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.userId} style={user && String(user.id) === String(row.userId) ? { background: 'color-mix(in oklab, var(--brand) 8%, transparent)' } : undefined}>
                    <td className="mono">#{row.rank}</td>
                    <td>
                      <b>{row.realName || row.username}</b>
                      <div className="muted t-xs">{row.className || row.department || row.username}</div>
                    </td>
                    <td className="num">
                      <Badge tone={tierTone(row.tier)}>{row.rating}</Badge>
                      <div className="muted t-xs">{tierLabel(row.tier)}</div>
                    </td>
                    <td className="num">{row.solved}</td>
                    <td className="num">{(row.delta ?? 0) > 0 ? `+${row.delta}` : (row.delta ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <div className="stack gap-12">
          {board?.podium?.length ? (
            <Card className="card-pad">
              <div className="row gap-8" style={{ alignItems: 'center' }}><Medal style={{ color: 'var(--brand)' }} /><b>领奖台</b></div>
              <div className="stack gap-8 mt-12">
                {board.podium.map((row: RankingRow, idx: number) => (
                  <div key={row.userId} className="row gap-8" style={{ alignItems: 'center' }}>
                    <Badge tone={idx === 0 ? 'orange' : idx === 1 ? 'gray' : 'brand'}>#{row.rank}</Badge>
                    <div className="sp">
                      <b>{row.realName || row.username}</b>
                      <div className="muted t-xs">Rating {row.rating} · 通过 {row.solved}</div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {user ? (
            <Card className="card-pad">
              <Trophy style={{ color: 'var(--brand)' }} />
              <h3 className="mt-12">我的位置</h3>
              {my ? (
                <>
                  <p className="muted mt-8">{my.realName || user.realName} · 第 <b>{my.rank}</b> 名</p>
                  <p className="muted t-sm mt-4">{my.hint || `Rating ${my.rating}`}</p>
                </>
              ) : (
                <p className="muted mt-8">当前范围暂无你的名次</p>
              )}
              <a href="/profile" className="btn btn-soft btn-block mt-16"><Users />查看个人主页</a>
            </Card>
          ) : null}

          {board?.weeklyMovers?.length ? (
            <Card className="card-pad">
              <b>本周冲榜</b>
              <div className="stack gap-6 mt-10">
                {board.weeklyMovers.map((row) => (
                  <div key={`m-${row.userId}`} className="row gap-8">
                    <span className="sp">{row.realName || row.username}</span>
                    <b className="num">{(row.delta ?? 0) > 0 ? `+${row.delta}` : (row.delta ?? 0)}</b>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
