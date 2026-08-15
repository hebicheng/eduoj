import { useMemo, useState } from 'react';
import { History, Info } from 'lucide-react';
import { Button, Card, CardHeader } from '../../../../shared/ui';
import type { Problem, Submission } from '../../../../shared/types';
import { SubmissionTable } from '../../../../shared/components/SubmissionTable';
import { SubmissionDetailDrawer } from '../../../../shared/components/SubmissionDetailDrawer';
import { normalizeProblemIdLike, sameProblem } from '../../../../shared/lib/problemIdentity';
import { contestProblemHref } from '../../utils/contest';

export function SubmissionsTab({
  submissions: initialSubmissions, contestId, courseId, probLabels, total, pageNo, pageSize, scope, canManage, frozen, showVirtual = false, onPageChange, onFilterChange, onScopeChange,
}: {
  submissions: Submission[];
  contestId: string;
  courseId?: string;
  probLabels: Record<string, string>;
  total: number;
  pageNo: number;
  pageSize: number;
  scope: 'official' | 'admin_test' | 'virtual';
  canManage: boolean;
  frozen: boolean;
  /** 是否展示「虚拟提交」tab：仅比赛结束后（虚拟参赛只能赛后发起） */
  showVirtual?: boolean;
  onPageChange: (page: number) => void;
  onFilterChange: (filters: { problemId?: string; verdict?: string; keyword?: string }) => void;
  onScopeChange: (scope: 'official' | 'admin_test' | 'virtual') => void;
}) {
  const [selected, setSelected] = useState<Submission | null>(null);
  const problems = useMemo<Problem[]>(() => Array.from(new Map(initialSubmissions.map((item) => {
    const id = normalizeProblemIdLike(item.problemId);
    return [id, { id, idInt: Number(id), title: item.problemTitle ?? item.problemId, difficulty: item.problemDifficulty ?? 'mid' } as Problem];
  })).values()), [initialSubmissions]);

  return (
    <>
      <Card className="submissions-tab mt-16">
        <CardHeader
          title="提交记录"
          icon={<History style={{ color: 'var(--brand)' }} />}
          action={(
            <div className="segmented tab-hscroll">
              <button className={scope === 'official' ? 'active' : ''} onClick={() => onScopeChange('official')}>正式提交</button>
              {showVirtual ? <button className={scope === 'virtual' ? 'active' : ''} onClick={() => onScopeChange('virtual')}>虚拟提交</button> : null}
              {canManage ? <button className={scope === 'admin_test' ? 'active' : ''} onClick={() => onScopeChange('admin_test')}>验题提交</button> : null}
            </div>
          )}
        />
        <div className="sub-scope-meta flex items-center gap-8">
          <span className="muted t-sm">共 {total} 条 · 点击行查看详情</span>
          {scope === 'virtual' ? (
            <span className="submissions-freeze-note" title="虚拟提交按各自虚拟窗口计分，仅本人可见，不受封榜限制。">
              <Info />虚拟提交（仅本人）· 不受封榜限制
            </span>
          ) : frozen && !canManage ? (
            <span
              className="submissions-freeze-note"
              title="封榜期间不显示封榜后的公开提交记录；你的封榜期提交可在对应题目的“提交记录”查看。"
            >
              <Info />封榜后公开提交已隐藏（你的提交仍可见）
            </span>
          ) : null}
        </div>
        <SubmissionTable
          submissions={initialSubmissions}
          problems={problems}
          probLabels={probLabels}
          problemLink={(submission) => contestProblemHref(contestId, submission.problemId, courseId)}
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
