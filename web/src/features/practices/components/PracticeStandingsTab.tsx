import { AppLink } from '../../../shared/ui/AppLink';
import { TrendingUp } from 'lucide-react';
import { Avatar, Badge, Card, CardHeader, EmptyState } from '../../../shared/ui';
import { profileHref } from '../../../shared/lib/router';
import type { PracticeStanding } from '../../../shared/types';

/** 练习进度榜（docs/23 §8）：排名 · 用户 · 已通过 · 每题格（✓ 通过 / ✗ 尝试 / · 未做）。 */
export function PracticeStandingsTab({ standing, showMine }: { standing: PracticeStanding; showMine: boolean }) {
  const labels = standing.labels ?? [];
  const rows = standing.rows;
  return (
    <Card className="mt-16">
      <CardHeader title="进度" icon={<TrendingUp style={{ color: 'var(--brand)' }} />} />
      <div className="card-bd table-wrap">
        {rows.length ? (
          <div className="practice-tbl">
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 60 }}>排名</th>
                <th>用户</th>
                <th style={{ width: 80 }}>已通过</th>
                {labels.map((label) => (
                  <th key={label} className="center" style={{ width: 40 }}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.userId} className={row.me ? 'row-me' : ''}>
                  <td className={row.rank === 1 ? 'rank-top' : ''}>{row.rank}</td>
                  <td>
                    <AppLink className="flex items-center gap-8" href={profileHref(row.userId) ?? undefined}>
                      <Avatar name={row.realName || row.username || '?'} avatarText={row.avatarText ?? undefined} avatarUrl={row.avatarUrl ?? undefined} size="sm" />
                      <span>{row.realName || row.username || '匿名'}</span>
                      {row.me ? <Badge tone="brand">我</Badge> : null}
                    </AppLink>
                  </td>
                  <td><b>{row.solved}</b></td>
                  {(row.cells ?? []).map((cell, index) => (
                    <td key={index} className="center">
                      {cell === 'accepted' ? <span className="ac-cell">✓</span>
                        : cell === 'tried' ? <span className="try-cell">✗</span>
                          : <span className="muted">·</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        ) : (
          <EmptyState title="暂无进度数据" detail="练习者通过题目后，这里会按通过题数展示练习进度。" icon={<TrendingUp />} />
        )}
        {!showMine ? <p className="muted t-xs mt-12">进度仅展示有通过记录的练习者。</p> : null}
      </div>
    </Card>
  );
}
