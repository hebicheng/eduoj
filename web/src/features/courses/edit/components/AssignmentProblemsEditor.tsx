import { ChevronLeft, ChevronRight, FilePlus2, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../../../shared/api';
import { Badge, Button, Card, Drawer, EmptyState } from '../../../../shared/ui';
import type { AssignmentProblem, Problem } from '../../../../shared/types';
import type { ToastFn } from '../types';

const PAGE_SIZE = 10;

function nextLabel(index: number) {
  return String.fromCharCode(65 + (index % 26));
}

function totalPagesOf(total: number) {
  return Math.max(1, Math.ceil(total / PAGE_SIZE));
}

function paginationItems(page: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1);
  return [1, 2, 3, 'ellipsis', totalPages].filter((v, i, arr) => arr.indexOf(v) === i);
}

/** 题目配置：列表 + 题库导入 Drawer（从 assignmentManage ProblemsTab 迁移） */
export function AssignmentProblemsEditor({
  assignmentId,
  problems,
  canManage,
  toast,
  reload,
}: {
  assignmentId: string;
  problems: AssignmentProblem[];
  canManage: boolean;
  toast: ToastFn;
  reload: () => void;
}) {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryTab, setLibraryTab] = useState<'public' | 'private'>('public');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Problem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [workingId, setWorkingId] = useState<string | null>(null);

  const existingIds = new Set(problems.map((p) => Number(p.problemId.replace(/\D/g, '')) || 0));

  useEffect(() => {
    if (!libraryOpen) return;
    setLoading(true);
    const query = libraryTab === 'public'
      ? { pageNo: page, pageSize: PAGE_SIZE, assetScope: 'public' as const }
      : { pageNo: page, pageSize: PAGE_SIZE, owner: 'mine' as const, manageScope: 'admin' as const, assetScope: 'personal' as const };
    api.listProblemsPage(query)
      .then((res) => { setItems(res.data ?? []); setTotal(res.page?.total ?? res.data.length); })
      .catch(() => { toast('error', '题库加载失败'); setItems([]); setTotal(0); })
      .finally(() => setLoading(false));
  }, [libraryOpen, libraryTab, page]);

  const importAsset = async (problem: Problem) => {
    const idInt = problem.idInt ?? (Number(problem.id.replace(/\D/g, '')) || 0);
    if (!idInt || existingIds.has(idInt) || workingId) return;
    setWorkingId(problem.id);
    try {
      await api.addAssignmentProblem(assignmentId, idInt, nextLabel(problems.length));
      toast('success', `已添加 ${problem.title}`);
      reload();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally { setWorkingId(null); }
  };

  const totalPages = totalPagesOf(total);

  return (
    <div className="flex col gap-16">
      <Card>
        <div className="flex justify-between" style={{ alignItems: 'center', marginBottom: 10 }}>
          <span className="muted t-sm">共 {problems.length} 题（分值随题目测试样例自动同步）</span>
          {canManage ? (
            <Button className="btn-sm btn-ghost" icon={<FilePlus2 />} onClick={() => { setLibraryOpen(true); setPage(1); }}>题库导入</Button>
          ) : null}
        </div>
        {problems.length ? (
          <table className="table">
            <thead><tr><th style={{ width: 56 }}>题号</th><th>题目</th><th style={{ width: 90 }}>满分</th><th style={{ width: 64 }} /></tr></thead>
            <tbody>
              {problems.map((p, i) => (
                <tr key={i}>
                  <td className="num muted">{p.label}</td>
                  <td>{p.title || '—'}</td>
                  <td>
                    {typeof p.score === 'number' ? (
                      <span className="badge ghost">{p.score} 分</span>
                    ) : <span className="muted t-sm">—</span>}
                  </td>
                  <td>
                    {canManage ? (
                      <div className="row-actions">
                        <Button className="btn-icon btn-sm btn-ghost" icon={<Trash2 />} title="移除"
                          onClick={async () => { await api.removeAssignmentProblem(assignmentId, p.problemId); toast('success', '已移除'); reload(); }} />
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <EmptyState title="还没有题目" detail="点击「题库导入」从公共题库或私有题库添加题目，之后即可发布。" />
        )}
      </Card>

      <Drawer open={libraryOpen} onClose={() => setLibraryOpen(false)} title="题库导入" half>
        <div className="flex col gap-16 contest-import-drawer">
          <div className="contest-library-head">
            <div className="segmented">
              <button className={libraryTab === 'public' ? 'active' : ''} onClick={() => { setLibraryTab('public'); setPage(1); }}>公共题库</button>
              <button className={libraryTab === 'private' ? 'active' : ''} onClick={() => { setLibraryTab('private'); setPage(1); }}>私有题库</button>
            </div>
            <span className="muted t-sm">导入后生成独立题目，分值随测试样例自动同步。</span>
          </div>
          <Card>
            <div className="card-hd">
              <FilePlus2 />
              <h3>{libraryTab === 'public' ? '公共题库' : '私有题库'}</h3>
              <div className="sp" />
              <span className="muted t-sm">共 {total} 道题</span>
            </div>
            {loading ? (
              <div className="sub-drawer-loading">
                <div className="skel-block skel-hd" />
                <div className="skel-row"><div className="skel-block skel-kpi" /><div className="skel-block skel-kpi" /></div>
                <div className="skel-block skel-io" /><div className="skel-block skel-io" /><div className="skel-block skel-io" />
              </div>
            ) : items.length > 0 ? (
              <>
                <div className="contest-bank-list contest-library-list mt-16">
                  {items.map((problem) => {
                    const idInt = problem.idInt ?? (Number(problem.id.replace(/\D/g, '')) || 0);
                    const imported = Boolean(idInt && existingIds.has(idInt));
                    const busy = workingId === problem.id;
                    return (
                      <button key={problem.id} className="contest-bank-item contest-library-item"
                        onClick={() => importAsset(problem)} disabled={busy || imported}>
                        <span>
                          <b>{problem.title}</b>
                          <small className="mono">{problem.id} · {problem.difficulty}</small>
                        </span>
                        <div className="problem-pill-row">
                          <Badge tone={imported ? 'ac' : 'gray'}>{imported ? '已导入' : busy ? '导入中' : '导入'}</Badge>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="contest-library-pagination">
                  <span className="muted t-sm">第 {total ? ((page - 1) * PAGE_SIZE + 1) : 0}–{Math.min(page * PAGE_SIZE, total)} 条，共 {total} 条</span>
                  <div className="row-actions">
                    <Button className="btn-sm btn-ghost btn-icon" icon={<ChevronLeft />} disabled={page <= 1} onClick={() => setPage((v) => Math.max(1, v - 1))} />
                    {paginationItems(page, totalPages).map((item, index) => item === 'ellipsis' ? (
                      <span key={`e-${index}`} className="muted t-sm">...</span>
                    ) : (
                      <Button key={item} className={page === item ? 'btn-sm btn-primary' : 'btn-sm btn-ghost'} onClick={() => setPage(item)}>{item}</Button>
                    ))}
                    <Button className="btn-sm btn-ghost btn-icon" icon={<ChevronRight />} disabled={page >= totalPages} onClick={() => setPage((v) => Math.min(totalPages, v + 1))} />
                  </div>
                </div>
              </>
            ) : (
              <EmptyState
                title={libraryTab === 'public' ? '公共题库暂无可导入题目' : '私有题库暂无可导入题目'}
                detail={libraryTab === 'public' ? '公开审核通过并发布的题目会出现在这里。' : '先在我的题目中准备题目，再导入到作业/考试。'}
              />
            )}
          </Card>
        </div>
      </Drawer>
    </div>
  );
}
