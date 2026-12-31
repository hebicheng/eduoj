import { RequestFailure } from '../../../../shared/components/RequestFailure';
import { useListRequest } from '../../../../shared/hooks/useListRequest';
import { Skeleton } from '../../../../shared/ui/Skeleton';
import { AppLink } from '../../../../shared/ui/AppLink';
import { Check, PartyPopper, SearchX, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../../../shared/api';
import { Avatar, Badge, Button, EmptyState, Pagination } from '../../../../shared/ui';
import { profileHref } from '../../../../shared/lib/router';
import { SelectMenu } from '../../../../shared/components/SelectMenu';
import { BalloonIcon } from '../../components/BalloonIcon';
import type { Contest, ContestBalloon, ContestProblemListItem } from '../../../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const PAGE_SIZE = 20;

export function BalloonsTab({ contest, problems, toast }: {
  contest: Contest;
  problems: ContestProblemListItem[];
  toast: ToastFn;
}) {
  const [balloons, setBalloons] = useState<ContestBalloon[]>([]);
  const { run, loading, failed, error, retry } = useListRequest(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'done'>('all');
  const [problemFilter, setProblemFilter] = useState('all');
  const [page, setPage] = useState(1);

  const load = useCallback(() => {
    run(() => api.listContestBalloons(contest.id), data => setBalloons(data ?? []));
  }, [contest.id, run]);

  useEffect(() => {
    void load();
  }, [load]);

  // 比赛进行中持续轮询，新 AC 实时进入待发列表
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void load();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const pendingCount = balloons.filter((b) => !b.confirmed).length;
  const doneCount = balloons.length - pendingCount;

  const filtered = useMemo(() => {
    let list = balloons;
    if (problemFilter !== 'all') list = list.filter((b) => b.problemLabel === problemFilter);
    if (statusFilter === 'pending') list = list.filter((b) => !b.confirmed);
    else if (statusFilter === 'done') list = list.filter((b) => b.confirmed);
    return list;
  }, [balloons, problemFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageItems = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const toggle = async (balloon: ContestBalloon, confirm: boolean) => {
    if (!balloon.id) return;
    setBusyId(String(balloon.id));
    try {
      if (confirm) await api.confirmContestBalloon(contest.id, String(balloon.id));
      else await api.unconfirmContestBalloon(contest.id, String(balloon.id));
      setBalloons((prev) => prev.map((item) => item.id === balloon.id ? { ...item, confirmed: confirm } : item));
      const who = balloon.realName || balloon.username || balloon.userId;
      toast('success', confirm ? `已确认 ${who} 的 ${balloon.problemLabel} 题气球` : `已取消 ${who} 的 ${balloon.problemLabel} 题确认`);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusyId(null);
    }
  };

  if (failed) return <RequestFailure resource="发气球列表" error={error} retry={retry} />;
  const problemOptions = problems.map((p) => ({ value: p.label, label: p.label }));

  return (
    <div>
      <div className="flex items-center justify-between wrap gap-8 balloon-toolbar">
        <div className="flex items-center gap-8">
          <span className="badge tle">待发 {pendingCount}</span>
          <span className="badge ac">已发 {doneCount}</span>
          <span className="muted t-xs">每用户每题只发一次（首次 AC）；一血以全场最早 AC 计。</span>
        </div>
        <div className="flex items-center gap-6">
          <SelectMenu
            value={problemFilter}
            onChange={(value) => { setProblemFilter(value); setPage(1); }}
            options={[{ value: 'all', label: '全部题目' }, ...problemOptions]}
            placeholder="全部题目"
          />
          <SelectMenu
            value={statusFilter}
            onChange={(value) => { setStatusFilter(value); setPage(1); }}
            options={[
              { value: 'all', label: '全部状态' },
              { value: 'pending', label: '待确认' },
              { value: 'done', label: '已确认' },
            ]}
            placeholder="全部状态"
          />
        </div>
      </div>

      {loading && !balloons.length ? (
        <div className="card-pad"><Skeleton layout="table" label="正在加载发气球列表" /></div>
      ) : pageItems.length === 0 ? (
        <div className="card-pad"><EmptyState title={balloons.length === 0 ? '暂无待发气球' : '没有匹配的记录'} detail={balloons.length === 0 ? '本场还没有选手通过题目，AC 后将自动出现在这里。' : '换一个筛选条件再看看。'} icon={balloons.length === 0 ? <PartyPopper /> : <SearchX />} /></div>
      ) : (
        <div className="scroll-x">
          <table className="table balloon-table">
            <thead>
              <tr>
                <th style={{ width: 60 }}>题号</th>
                <th className="lft" style={{ minWidth: 160 }}>选手</th>
                <th className="lft" style={{ minWidth: 110 }}>真实姓名</th>
                <th style={{ width: 120 }}>气球颜色</th>
                <th style={{ width: 70 }}>一血</th>
                <th className="lft" style={{ minWidth: 150 }}>AC 时间</th>
                <th style={{ width: 130 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((balloon) => (
                <tr key={balloon.id ?? `${balloon.userId}-${balloon.problemLabel}`} className={balloon.confirmed ? 'done' : ''}>
                  <td>
                    <span className="flex items-center gap-6">
                      {balloon.color
                        ? <BalloonIcon color={balloon.color} size={13} title={balloon.color} />
                        : <span className="balloon-empty-dot" title="未配置颜色" />}
                      <b>{balloon.problemLabel}</b>
                    </span>
                  </td>
                  <td>
                    <span className="flex items-center gap-8">
                      <Avatar name={balloon.realName || balloon.username || undefined} avatarUrl={balloon.avatarUrl} size="sm" />
                      {profileHref(balloon.userId) ? (
                        <AppLink className="balloon-username" href={profileHref(balloon.userId)!}>{balloon.username || `ID ${balloon.userId}`}</AppLink>
                      ) : <span>{balloon.username || `ID ${balloon.userId}`}</span>}
                    </span>
                  </td>
                  <td>
                    {profileHref(balloon.userId) ? (
                      <AppLink className="balloon-username" href={profileHref(balloon.userId)!}>{balloon.realName || balloon.username || '—'}</AppLink>
                    ) : <span>{balloon.realName || balloon.username || '—'}</span>}
                  </td>
                  <td>
                    {balloon.color ? (
                      <span className="flex items-center gap-6">
                        <BalloonIcon color={balloon.color} size={13} />
                        <span className="mono t-xs">{balloon.color.toUpperCase()}</span>
                      </span>
                    ) : (
                      <span className="muted t-xs">未配置</span>
                    )}
                  </td>
                  <td>{balloon.firstBlood ? <Badge tone="ac" tip="全场首个通过该题">一血</Badge> : <span className="muted t-xs">—</span>}</td>
                  <td className="t-sm">{new Date(balloon.submittedAt).toLocaleString('zh-CN', { hour12: false })}</td>
                  <td>
                    {balloon.confirmed ? (
                      <span className="flex items-center gap-6">
                        <span className="badge ac"><Check style={{ width: 12, height: 12 }} />已确认</span>
                        <Button className="btn-ghost btn-sm btn-icon" title="撤回确认" disabled={busyId === String(balloon.id)}
                          onClick={() => void toggle(balloon, false)}>
                          <Undo2 style={{ width: 14, height: 14 }} />
                        </Button>
                      </span>
                    ) : (
                      <Button className="btn-ac btn-sm" disabled={busyId === String(balloon.id)}
                        onClick={() => void toggle(balloon, true)}>
                        <Check style={{ width: 14, height: 14 }} />确认
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={page} totalPages={totalPages} total={filtered.length} pageSize={PAGE_SIZE} onChange={setPage} />
    </div>
  );
}
