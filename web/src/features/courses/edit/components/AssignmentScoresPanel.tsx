import { RequestFailure } from '../../../../shared/components/RequestFailure';
import { Skeleton } from '../../../../shared/ui/Skeleton';
import { AppLink } from '../../../../shared/ui/AppLink';
import { BarChart3, Check, CheckCircle2, ClipboardCheck, Download, Gauge } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useRemoteData } from '../../../../shared/hooks/useRemoteData';
import { api } from '../../../../shared/api';
import { profileHref } from '../../../../shared/lib/router';
import { Button, Card, CardHeader, ConfirmDialog, EmptyState } from '../../../../shared/ui';
import type { ToastFn } from '../types';

interface ScoreRow {
  userId?: string;
  realName?: string;
  username?: string;
  totalScore?: number;
  solved?: number;
  cells?: Record<string, unknown>;
}
interface ProblemStat {
  label?: string;
  solvedCount?: number;
  attemptCount?: number;
}

// 引擎的 empty 和 pend 都携带占位分 0。只有已判完的格子才展示分数。
function cellValue(cell: unknown): number | '判题中' | undefined {
  if (typeof cell === 'number') return cell;
  if (!cell || typeof cell !== 'object') return undefined;
  const { state, score } = cell as { state?: string; score?: number };
  if (state === 'empty') return undefined;
  if (state === 'pend') return '判题中';
  return typeof score === 'number' ? score : undefined;
}

/** 成绩面板（作业/考试得分按学生汇总 + 成绩发布 + CSV 导出） */
export function AssignmentScoresPanel({
  assignmentId,
  isExam,
  status,
  endsAt,
  canManage = false,
  onGraded,
  toast,
}: {
  assignmentId: string;
  isExam: boolean;
  /** 当前状态（draft/published/closed/graded 等），决定是否显示发布成绩 */
  status?: string;
  /** 截止时间（考试未结束时禁用发布成绩） */
  endsAt?: string;
  canManage?: boolean;
  onGraded?: () => void;
  toast: ToastFn;
}) {
  const fetchScores = useCallback(async () => {
    const result = await api.getAssignmentStatistics(assignmentId) as { rows?: ScoreRow[]; problemStats?: ProblemStat[] };
    if (!Array.isArray(result?.rows)) throw new Error('成绩数据异常');
    return result;
  }, [assignmentId]);
  const { data, loading, failed, error, refresh } = useRemoteData(fetchScores, null, true);
  const [now, setNow] = useState(Date.now);
  const [exporting, setExporting] = useState(false);
  const [grading, setGrading] = useState(false);
  const [confirmGrade, setConfirmGrade] = useState(false);

  const label = isExam ? '考试' : '作业';
  const isGraded = status === 'graded';
  // graded（成绩已发布）可重新发布覆盖；draft 未开始不提供发布；考试未结束不可发布
  const deadline = endsAt ? Date.parse(endsAt) : NaN;
  const examNotEnded = isExam && (!Number.isFinite(deadline) || now < deadline);
  const canGrade = canManage && (status === 'published' || status === 'closed' || status === 'graded') && !examNotEnded;

  useEffect(() => {
    if (!examNotEnded || !Number.isFinite(deadline)) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(Math.max(0, deadline - Date.now()), 86400000));
    return () => window.clearTimeout(timer);
  }, [deadline, examNotEnded, now]);

  const grade = async () => {
    if (grading || !canGrade) return;
    setGrading(true);
    try {
      await api.gradeAssignment(assignmentId);
      toast('success', `${label}成绩已发布`);
      onGraded?.();
      void refresh();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setGrading(false);
      setConfirmGrade(false);
    }
  };

  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const csv = await api.exportAssignmentCsv(assignmentId);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = `assignment-${assignmentId}-scores.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);
      toast('success', '成绩已导出');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  };

  if (loading) return <Skeleton layout="table" label="正在加载成绩" />;

  if (failed) return <RequestFailure resource="成绩" error={error} retry={refresh} retryLabel="重新加载成绩" />;

  const rows = data?.rows ?? [];
  const stats = data?.problemStats ?? [];
  // 待判也已提交，只统计本次题单中的题目。
  const submittedCount = (row: ScoreRow) =>
    stats.filter(({ label }) => label != null && cellValue(row.cells?.[label]) != null).length;
  const done = rows.filter((row) => submittedCount(row) > 0).length;
  const rate = rows.length ? Math.round((done / rows.length) * 100) : 0;

  return (
    <div className="flex col gap-16">
      {canGrade ? (
        <div className="flex items-center gap-8">
          <span className="muted t-sm">{isGraded ? `${label}成绩已发布，可重新发布覆盖最新结果。` : `发布后学生即可查看本${label}的 OI 成绩单（含排名）；发布后将停止提交，学生不可再作答。`}</span>
          <div className="sp" />
          <Button className="btn-ghost btn-sm" icon={<CheckCircle2 />} disabled={grading} onClick={() => setConfirmGrade(true)}>
            {grading ? '发布中…' : isGraded ? '重新发布成绩' : `发布${label}成绩`}
          </Button>
        </div>
      ) : canManage && examNotEnded ? (
        <div className="flex items-center gap-8">
          <span className="muted t-sm">{Number.isFinite(deadline) ? '考试尚未结束，结束后才可发布成绩。' : '请先设置考试截止时间。'}</span>
        </div>
      ) : null}
      <div className="metric-grid">
        <div className="metric"><div className="label"><ClipboardCheck />学生人数</div><div className="value">{rows.length}</div></div>
        <div className="metric"><div className="label"><Check />已提交</div><div className="value">{done}</div></div>
        <div className="metric"><div className="label"><Gauge />提交率</div><div className="value">{rate}%</div></div>
      </div>
      <Card>
        <CardHeader
          title={`${label}得分`}
          icon={<BarChart3 style={{ color: 'var(--brand)' }} />}
          action={(
            <>
              <span className="muted t-sm">按学生 · 未提交显示 0 分</span>
              <Button className="btn-sm btn-ghost" icon={<Download />} onClick={exportCsv} disabled={exporting}>{exporting ? '导出中…' : '导出 CSV'}</Button>
            </>
          )}
        />
        {!rows.length ? <EmptyState title="还没有成绩" detail="学生提交后会在此汇总。" icon={<BarChart3 />} /> : (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>学生</th><th>总分</th><th>已交</th>{stats.map((s, i) => <th key={i} title={`通过 ${s.solvedCount ?? 0} 人 / 尝试 ${s.attemptCount ?? 0} 人`}>{s.label}</th>)}</tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td>
                      {profileHref(r.userId) ? (
                        <AppLink className="member-name" href={profileHref(r.userId)!}>{r.realName || r.username || `学生 ${i + 1}`}</AppLink>
                      ) : <span>{r.realName || r.username || `学生 ${i + 1}`}</span>}
                    </td>
                    <td className="fw6">{r.totalScore ?? 0}</td>
                    <td className="muted tabnum">{submittedCount(r)}/{stats.length}</td>
                    {stats.map((s, j) => (
                      <td key={j}>{cellValue(r.cells?.[s.label ?? '']) ?? '-'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <ConfirmDialog
        open={confirmGrade}
        title={isGraded ? '重新发布成绩' : `发布${label}成绩`}
        detail={`发布后学生即可查看本${label}的 OI 成绩单（含排名）；发布后将停止提交，学生不可再作答。${isGraded ? '重新发布将覆盖此前结果。' : ''}`}
        onCancel={() => setConfirmGrade(false)}
        onConfirm={grade}
      />
    </div>
  );
}
