import { RequestFailure } from '../../../../shared/components/RequestFailure';
import { useListRequest } from '../../../../shared/hooks/useListRequest';
import { Skeleton } from '../../../../shared/ui/Skeleton';
import { AlertTriangle, Check, Clock, Eye, Gauge, MonitorCheck, Radio } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../../../shared/api';
import { Badge, Card, CardHeader, EmptyState } from '../../../../shared/ui';

interface ProctorCandidate {
  username?: string;
  realName?: string;
  studentNo?: string;
  className?: string;
  name?: string;
}
interface ProctorRow {
  userId: string;
  candidate: ProctorCandidate;
  status: string;
  presence: string;
  online: boolean;
  offline: boolean;
  handedIn: boolean;
  enteredAt?: string;
  lastSeenAt?: string;
  endedAt?: string;
  currentProblemId?: number;
  currentProblemLabel?: string;
  eventCount: number;
  riskEventCount: number;
}
interface ProctorSummary {
  online: number;
  offline: number;
  handedIn: number;
  needsReview: number;
  total: number;
}
interface ProctorData {
  rows: ProctorRow[];
  summary: ProctorSummary;
  updatedAt: string;
  contestPhase: string;
  offlineAfterSeconds: number;
}

const PRESENCE_META: Record<string, { label: string; tone: string }> = {
  online: { label: '在线', tone: 'ac' },
  offline: { label: '离线', tone: 'gray' },
  ended: { label: '已结束', tone: 'muted' },
};

function fmtTime(iso?: string) {
  if (!iso) return '—';
  return iso.slice(11, 16);
}

/** 考试监考面板：实时在线状态 + 风险事件 + 交卷情况 */
export function AssignmentProctorPanel({ assignmentId }: { assignmentId: string }) {
  const [data, setData] = useState<ProctorData | null>(null);
  const request = useListRequest();
  useEffect(() => {
    request.run(() => api.examProctor(assignmentId), d => setData(d as ProctorData));
  }, [assignmentId, request.run]);

  if (request.failed) return <RequestFailure resource="监考数据" error={request.error} retry={request.retry} />;
  if (request.loading) return <Skeleton layout="table" label="正在加载监考数据" />;
  if (!data) return <EmptyState title="暂无监考数据" detail="考试发布后考生入场才会产生监考数据。" />;

  const s = data.summary;
  const rows = data.rows ?? [];

  return (
    <div className="flex col gap-16">
      <div className="metric-grid">
        <div className="metric">
          <div className="label"><Radio />在线</div>
          <div className="value">{s.online}</div>
        </div>
        <div className="metric">
          <div className="label"><Clock />离线</div>
          <div className="value">{s.offline}</div>
        </div>
        <div className="metric">
          <div className="label"><Check />已交卷</div>
          <div className="value">{s.handedIn}</div>
        </div>
        <div className="metric">
          <div className="label"><AlertTriangle />需复查</div>
          <div className="value">{s.needsReview}</div>
        </div>
        <div className="metric">
          <div className="label"><Eye />总人数</div>
          <div className="value">{s.total}</div>
        </div>
      </div>

      <Card>
        <CardHeader
          title="考生实时状态"
          icon={<MonitorCheck style={{ color: 'var(--brand)' }} />}
          action={<span className="muted t-xs">更新于 {fmtTime(data.updatedAt)}</span>}
        />
        {!rows.length ? (
          <EmptyState title="还没有考生入场" detail="学生进入考试后会在此实时显示。" icon={<MonitorCheck />} />
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>考生</th>
                  <th style={{ width: 80 }}>状态</th>
                  <th style={{ width: 100 }}>当前题</th>
                  <th style={{ width: 80 }}>风险事件</th>
                  <th style={{ width: 80 }}>进入</th>
                  <th style={{ width: 80 }}>最后心跳</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const name = r.candidate?.realName || r.candidate?.username || r.candidate?.name || '未知用户';
                  const sub = [r.candidate?.studentNo, r.candidate?.className].filter(Boolean).join(' · ');
                  const pm = PRESENCE_META[r.presence] ?? { label: r.presence, tone: 'gray' };
                  return (
                    <tr key={r.userId}>
                      <td>
                        <div>{name}</div>
                        {sub ? <div className="muted t-xs">{sub}</div> : null}
                      </td>
                      <td>
                        <Badge tone={pm.tone}>{pm.label}</Badge>
                        {r.handedIn ? <Badge tone="ac" >已交卷</Badge> : null}
                      </td>
                      <td className="num">{r.currentProblemLabel ?? '—'}</td>
                      <td className="num">
                        {r.riskEventCount > 0 ? (
                          <Badge tone="wa">{r.riskEventCount}</Badge>
                        ) : <span className="muted">0</span>}
                      </td>
                      <td className="num muted t-sm">{fmtTime(r.enteredAt)}</td>
                      <td className="num muted t-sm">{fmtTime(r.lastSeenAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
