import { useMemo, useState } from 'react';
import { History } from 'lucide-react';
import { Button, Card, CardHeader } from '../../../shared/ui';
import type { Problem, Submission } from '../../../shared/types';
import { SubmissionTable } from '../../../shared/components/SubmissionTable';
import { SubmissionDetailDrawer } from '../../../shared/components/SubmissionDetailDrawer';
import { normalizeProblemIdLike, sameProblem } from '../../../shared/lib/problemIdentity';
import { submissionProblemHref } from '../../problems/utils/routing';

type Row = Record<string, unknown>;

function toSubmission(row: Row, practiceId: string): Submission {
  return {
    id: String(row.id ?? ''),
    userId: String(row.userId ?? ''),
    userName: row.userName as string | undefined,
    userAvatar: row.userAvatar as string | undefined,
    avatarUrl: row.avatarUrl as string | undefined,
    problemId: String(row.problemId ?? ''),
    problemLabel: row.problemLabel as string | undefined,
    problemTitle: row.problemTitle as string | undefined,
    contextType: 'practice',
    contextId: practiceId,
    language: String(row.language ?? ''),
    verdict: String(row.verdict ?? ''),
    score: row.score as number | undefined,
    timeMs: row.timeMs as number | undefined,
    memoryKb: row.memoryKb as number | undefined,
    judgeStatus: row.judgeStatus as string | undefined,
    submittedAt: String(row.submittedAt ?? ''),
    judgedAt: row.judgedAt as string | undefined,
  };
}

/** 练习提交记录（docs/23 §6.3）：showSubmissions 开关控制；管理员可切到验题提交。 */
export function PracticeSubmissionsTab({
  practiceId, rows, probLabels, total, pageNo, pageSize, scope, canManage, onPageChange, onFilterChange, onScopeChange,
}: {
  practiceId: string;
  rows: Row[];
  probLabels: Record<string, string>;
  total: number;
  pageNo: number;
  pageSize: number;
  scope: 'official' | 'admin_test';
  canManage: boolean;
  onPageChange: (page: number) => void;
  onFilterChange: (filters: { problemId?: string; verdict?: string; keyword?: string }) => void;
  onScopeChange: (scope: 'official' | 'admin_test') => void;
}) {
  const [selected, setSelected] = useState<Submission | null>(null);
  const submissions = useMemo(() => rows.map((row) => toSubmission(row, practiceId)), [rows, practiceId]);
  const problems = useMemo<Problem[]>(() => Array.from(new Map(submissions.map((item) => {
    const id = normalizeProblemIdLike(item.problemId);
    return [id, { id, idInt: Number(id), title: item.problemTitle ?? item.problemId, difficulty: 'mid' } as Problem];
  })).values()), [submissions]);

  return (
    <>
      <Card className="submissions-tab mt-16 practice-submissions">
        <CardHeader
          title="提交记录"
          icon={<History style={{ color: 'var(--brand)' }} />}
          action={canManage ? (
            <div className="segmented tab-hscroll">
              <button className={scope === 'official' ? 'active' : ''} onClick={() => onScopeChange('official')}>正式提交</button>
              <button className={scope === 'admin_test' ? 'active' : ''} onClick={() => onScopeChange('admin_test')}>验题提交</button>
            </div>
          ) : undefined}
        />
        <div className="sub-scope-meta flex items-center gap-8">
          <span className="muted t-sm">共 {total} 条 · 点击行查看详情</span>
          {scope === 'admin_test' ? (
            <span className="submissions-freeze-note"><History />验题提交不计入任何进度与排行榜</span>
          ) : null}
        </div>
        <SubmissionTable
          submissions={submissions}
          problems={problems}
          probLabels={probLabels}
          problemLink={(submission) => submissionProblemHref(submission)}
          showUser
          onRowClick={setSelected}
          serverPage={{ pageNo, pageSize, total, onChange: onPageChange }}
          onFilterChange={onFilterChange}
        />
      </Card>
      <SubmissionDetailDrawer
        submission={selected}
        onClose={() => setSelected(null)}
        problemNo={selected ? (probLabels[normalizeProblemIdLike(selected.problemId)] ?? selected.problemId) : undefined}
        titlePrefix="提交"
        problem={selected ? problems.find((p) => sameProblem(p, selected.problemId)) ?? null : null}
        user={null}
      />
    </>
  );
}
