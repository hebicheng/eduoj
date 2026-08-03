import { Check, ClipboardCheck, FileDown, Gauge } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../../../shared/api';
import { Button, Card, EmptyState } from '../../../../shared/ui';

interface ScoreRow {
  realName?: string;
  username?: string;
  totalScore?: number;
  solved?: number;
  cells?: Record<string, unknown>;
}
interface ProblemStat {
  label?: string;
  acceptedCount?: number;
  attemptedUserCount?: number;
}

/** 成绩面板（从 assignmentManage ScoresTab 迁移，Phase 4 将增强为真实 UI） */
export function AssignmentScoresPanel({ assignmentId, isExam }: { assignmentId: string; isExam: boolean }) {
  const [data, setData] = useState<{ rows?: ScoreRow[]; problemStats?: ProblemStat[] } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.getAssignmentStatistics(assignmentId)
      .then((d) => setData(d as { rows?: ScoreRow[]; problemStats?: ProblemStat[] }))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [assignmentId]);

  if (loading) return <EmptyState title="正在加载成绩" detail="正在汇总提交记录。" />;

  const rows = data?.rows ?? [];
  const stats = data?.problemStats ?? [];
  const done = rows.filter((r) => (r.solved ?? 0) > 0).length;
  const rate = rows.length ? Math.round((done / rows.length) * 100) : 0;

  return (
    <div className="flex col gap-16">
      <div className="metric-grid">
        <div className="metric"><div className="label"><ClipboardCheck />参与人数</div><div className="value">{rows.length}</div></div>
        <div className="metric"><div className="label"><Check />已完成</div><div className="value">{done}</div></div>
        <div className="metric"><div className="label"><Gauge />完成率</div><div className="value">{rate}%</div></div>
      </div>
      <Card>
        <div className="flex justify-between" style={{ alignItems: 'center', marginBottom: 10 }}>
          <span className="muted t-sm">{isExam ? '考试' : '作业'}得分（按学生）</span>
          <Button className="btn-sm btn-ghost" icon={<FileDown />} onClick={() => alert('CSV 导出即将支持')}>导出 CSV</Button>
        </div>
        {!rows.length ? <EmptyState title="还没有成绩" detail="学生提交后会在此汇总。" /> : (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>学生</th><th>总分</th><th>完成</th>{stats.map((s, i) => <th key={i}>{s.label}</th>)}</tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td>{r.realName || r.username}</td>
                    <td className="num fw6">{r.totalScore ?? 0}</td>
                    <td className="num">{r.solved ?? 0}</td>
                    {stats.map((s, j) => {
                      const cell = r.cells?.[s.label ?? ''];
                      const score = typeof cell === 'object' && cell != null ? (cell as { score?: number }).score : cell;
                      return <td key={j} className="num">{score ?? '-'}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
