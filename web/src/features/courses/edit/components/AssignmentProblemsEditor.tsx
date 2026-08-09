import { ChevronLeft, ChevronRight, FilePlus2, ListPlus, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../../../shared/api';
import { navigate } from '../../../../shared/lib/router';
import { Badge, Button, Card, CardHeader, ConfirmDialog, Drawer, EmptyState } from '../../../../shared/ui';
import type { AssignmentProblem, Problem } from '../../../../shared/types';
import { buildAssignmentProblemCreatePath } from '../../../problems/editorRoutes';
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
  return [1, 2, 3, 'ellipsis' as const, totalPages];
}

/** 计分模式徽标：OI=按测试点部分分，ACM=全对满分/否则 0 分 */
function ProblemModeBadge({ mode }: { mode?: string }) {
  const oi = mode === 'oi';
  return (
    <span title={oi ? 'OI 模式：按测试点部分分累计' : 'ACM 模式：全部测试点通过得满分，否则 0 分'}>
      <Badge tone={oi ? 'pe' : 'brand'}>{oi ? 'OI' : 'ACM'}</Badge>
    </span>
  );
}

/** 题目配置：列表 + 题库导入 Drawer（对齐比赛 ContestProblemsEditor：card-hd + 新建题目；显示计分模式） */
export function AssignmentProblemsEditor({
  courseId,
  assignmentId,
  assignmentType,
  problems,
  canManage,
  superMode = false,
  toast,
  reload,
}: {
  courseId: string;
  assignmentId: string;
  assignmentType: 'homework' | 'exam';
  problems: AssignmentProblem[];
  canManage: boolean;
  superMode?: boolean;
  toast: ToastFn;
  reload: () => void;
}) {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryTab, setLibraryTab] = useState<'public' | 'private'>('public');
  const [modeFilter, setModeFilter] = useState<'all' | 'acm' | 'oi'>('all');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Problem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<AssignmentProblem | null>(null);

  const existingIds = new Set(problems.map((p) => Number(p.problemId.replace(/\D/g, '')) || 0));

  useEffect(() => {
    if (!libraryOpen) return;
    setLoading(true);
    const base = { pageNo: page, pageSize: PAGE_SIZE };
    const modeQuery = modeFilter === 'all' ? {} : { practiceMode: modeFilter as 'acm' | 'oi' };
    const query = libraryTab === 'public'
      ? { ...base, ...modeQuery, assetScope: 'public' as const }
      : { ...base, ...modeQuery, owner: 'mine' as const, manageScope: 'admin' as const, assetScope: 'personal' as const };
    api.listProblemsPage(query)
      .then((res) => { setItems(res.data ?? []); setTotal(res.page?.total ?? res.data.length); })
      .catch(() => { toast('error', '题库加载失败'); setItems([]); setTotal(0); })
      .finally(() => setLoading(false));
  }, [libraryOpen, libraryTab, modeFilter, page]);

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

  const openCreate = () => {
    const scope = superMode ? 'super' : 'teacher';
    navigate(buildAssignmentProblemCreatePath(scope, courseId, assignmentId, assignmentType, nextLabel(problems.length), 'oi'));
  };

  return (
    <div className="flex col gap-16">
      <Card>
        <CardHeader
          title="当前题目"
          icon={<ListPlus style={{ color: 'var(--brand)' }} />}
          action={(
            <>
              <span className="muted t-sm">{problems.length} 道题</span>
              {canManage ? (
                <>
                  <Button className="btn-sm btn-ghost" icon={<FilePlus2 />} onClick={() => { setLibraryOpen(true); setPage(1); }}>题库导入</Button>
                  <Button className="btn-sm btn-primary" icon={<Plus />} onClick={openCreate}>新建题目</Button>
                </>
              ) : null}
            </>
          )}
        />
        <div className="contest-problem-table-wrap">
          {problems.length ? (
            <table className="table">
              <thead><tr>
                <th style={{ width: 56 }}>题号</th>
                <th>题目</th>
                <th style={{ width: 80 }}>模式</th>
                <th style={{ width: 90 }}>满分</th>
                <th style={{ width: 64 }} />
              </tr></thead>
              <tbody>
                {problems.map((p, i) => (
                  <tr key={i}>
                    <td className="muted">{p.label}</td>
                    <td>{p.title || `题目 ${p.label}`}</td>
                    <td><ProblemModeBadge mode={p.practiceMode} /></td>
                    <td>
                      <span className="badge ghost">{p.score ?? 100} 分</span>
                    </td>
                    <td>
                      {canManage ? (
                        <div className="row-actions">
                          <Button className="btn-icon btn-sm btn-ghost" icon={<Trash2 />} title="移除"
                            onClick={() => setRemoveTarget(p)} />
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState title="还没有题目" detail="点击右上角「题库导入」从公共/私有题库添加题目，或「新建题目」直接出题；配置完成后即可发布。" />
          )}
        </div>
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
          <div className="toolbar">
            <div className="tabs contest-manage-tabs">
              <button className={modeFilter === 'all' ? 'active' : ''} onClick={() => { setModeFilter('all'); setPage(1); }}>全部</button>
              <button className={modeFilter === 'acm' ? 'active' : ''} onClick={() => { setModeFilter('acm'); setPage(1); }}>ACM</button>
              <button className={modeFilter === 'oi' ? 'active' : ''} onClick={() => { setModeFilter('oi'); setPage(1); }}>OI</button>
            </div>
            <span className="muted t-sm">ACM 题全对满分/否则 0 分；OI 题按测试点部分分</span>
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
                          <ProblemModeBadge mode={problem.practiceMode} />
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
                title={modeFilter === 'all' ? (libraryTab === 'public' ? '公共题库暂无可导入题目' : '私有题库暂无可导入题目') : `暂无可导入的 ${modeFilter === 'oi' ? 'OI' : 'ACM'} 题目`}
                detail="公开审核通过并发布的题目会出现在这里；可切换计分模式筛选。"
              />
            )}
          </Card>
        </div>
      </Drawer>
      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="移除题目"
        detail={removeTarget ? `将从本次作业/考试中移除「${removeTarget.title || removeTarget.label}」。题面资产本身不会被删除，需要时可重新导入。` : ''}
        confirmText="确认移除"
        danger
        onCancel={() => setRemoveTarget(null)}
        onConfirm={async () => {
          const target = removeTarget;
          setRemoveTarget(null);
          if (!target) return;
          try {
            await api.removeAssignmentProblem(assignmentId, target.problemId);
            toast('success', '已移除');
            reload();
          } catch (e) {
            toast('error', e instanceof Error ? e.message : String(e));
          }
        }}
      />
    </div>
  );
}
