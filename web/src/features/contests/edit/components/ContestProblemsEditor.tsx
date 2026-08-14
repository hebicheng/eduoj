import { ChevronLeft, ChevronRight, FilePlus2, GripVertical, LibraryBig, ListPlus, Loader2, Plus, Pencil, Trophy, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../../../shared/api';
import { navigate } from '../../../../shared/lib/router';
import { Badge, Button, Card, CardHeader, ConfirmDialog, Drawer, EmptyState, Switch, diffName } from '../../../../shared/ui';
import type { Contest, ContextProblemRef, Problem } from '../../../../shared/types';
import { buildContestProblemCreatePath, buildContestProblemEditPath } from '../../../problems/editorRoutes';
import type { ToastFn } from '../types';
import { nextProblemLabel } from '../utils/draft';

type LibraryTab = 'public' | 'private';

type LibraryPageState = Record<LibraryTab, number>;

type LibraryState = {
  loading: boolean;
  items: Problem[];
  pageNo: number;
  pageSize: number;
  total: number;
};

const PAGE_SIZE = 8;

function clonePatch(item: ContextProblemRef, patch: Partial<ContextProblemRef>): ContextProblemRef {
  return { ...item, ...patch };
}

/** 行内编辑成功提示文案（按 patch 字段区分） */
function fieldHint(patch: Partial<ContextProblemRef>): string {
  if ('label' in patch) return `题号已改为 ${patch.label}`;
  if ('released' in patch) return patch.released ? '题目已设为可见' : '题目已设为隐藏';
  if ('aliasTitle' in patch) return '别名已更新';
  return '已保存';
}

function emptyLibraryState(): LibraryState {
  return { loading: false, items: [], pageNo: 1, pageSize: PAGE_SIZE, total: 0 };
}

function problemStatusMeta(status: Problem['status']) {
  switch (status) {
    case 'published':
      return { label: '已发布', tone: 'ac' as const };
    case 'retired':
      return { label: '已下架', tone: 'gray' as const };
    case 'archived':
      return { label: '已归档', tone: 'gray' as const };
    default:
      return { label: '草稿', tone: 'gray' as const };
  }
}

export function ContestProblemsEditor({
  contest,
  setContest,
  toast,
  superMode = false,
}: {
  contest: Contest;
  setContest: (contest: Contest) => void;
  toast: ToastFn;
  superMode?: boolean;
}) {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('public');
  const [libraryPages, setLibraryPages] = useState<LibraryPageState>({ public: 1, private: 1 });
  const [libraryState, setLibraryState] = useState<Record<LibraryTab, LibraryState>>({
    public: emptyLibraryState(),
    private: emptyLibraryState(),
  });
  const [workingProblemId, setWorkingProblemId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ContextProblemRef | null>(null);

  const existingOriginIds = useMemo(
    () => new Set(contest.problems.map((item) => item.originProblemId).filter((value): value is number => typeof value === 'number')),
    [contest.problems],
  );
  const contestScope = superMode ? 'super' : 'admin';
  const currentLibrary = libraryState[libraryTab];
  const expectedPracticeMode: 'acm' | 'oi' = contest.format === 'OI' ? 'oi' : 'acm';
  const showScoreColumn = contest.format === 'OI';

  useEffect(() => {
    if (!libraryOpen) return;
    const pageNo = libraryPages[libraryTab];
    setLibraryState((current) => ({
      ...current,
      [libraryTab]: { ...current[libraryTab], loading: true },
    }));

    const query = libraryTab === 'public'
      ? { pageNo, pageSize: PAGE_SIZE, assetScope: 'public' as const, practiceMode: expectedPracticeMode }
      : {
        pageNo,
        pageSize: PAGE_SIZE,
        owner: superMode ? ('all' as const) : ('mine' as const),
        // 个人题库：当前用户所有域的题（teacher/admin 并集，不按 manageScope 过滤）
        assetScope: 'personal' as const,
        practiceMode: expectedPracticeMode,
      };

    api.listProblemsPage(query)
      .then((result) => {
        setLibraryState((current) => ({
          ...current,
          [libraryTab]: {
            loading: false,
            items: result.data,
            pageNo: result.page?.pageNo ?? pageNo,
            pageSize: result.page?.pageSize ?? PAGE_SIZE,
            total: result.page?.total ?? result.data.length,
          },
        }));
      })
      .catch((e) => {
        toast('error', `加载题库失败：${e instanceof Error ? e.message : String(e)}`);
        setLibraryState((current) => ({
          ...current,
          [libraryTab]: { ...current[libraryTab], loading: false, items: [], total: 0 },
        }));
      });
  }, [libraryOpen, libraryPages, libraryTab, superMode, toast]);

  const refreshContest = async () => {
    const fresh = await api.getContestManage(contest.id);
    setContest(fresh);
    return fresh;
  };

  const importAsset = async (problem: Problem) => {
    if ((problem.idInt && existingOriginIds.has(problem.idInt)) || workingProblemId) return;
    setWorkingProblemId(problem.id);
    try {
      const nextLabel = nextProblemLabel(contest.problems.length);
      const saved = await api.importContestProblemFromAsset(contest.id, problem.id, {
        label: nextLabel,
        weight: contest.format === 'OI' ? 100 : 0,
      });
      setContest(saved);
      toast('success', `已复制 ${problem.title} 到比赛`);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setWorkingProblemId(null);
    }
  };

  const updateProblemField = async (item: ContextProblemRef, patch: Partial<ContextProblemRef>) => {
    const optimistic = { ...contest, problems: contest.problems.map((current) => current.problemId === item.problemId ? clonePatch(current, patch) : current) };
    setContest(optimistic);
    try {
      const saved = await api.updateContestProblem(contest.id, item.problemId, patch);
      setContest(saved);
      toast('success', fieldHint(patch));
    } catch (e) {
      await refreshContest();
      toast('error', e instanceof Error ? e.message : String(e));
    }
  };

  const removeProblem = async (item: ContextProblemRef) => {
    setWorkingProblemId(item.problemId);
    try {
      const saved = await api.removeContestProblem(contest.id, item.problemId);
      setContest(saved);
      toast('success', `已移除 ${item.label}`);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setWorkingProblemId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil((currentLibrary.total || 0) / (currentLibrary.pageSize || PAGE_SIZE)));

  return (
    <>
      <div className="flex col gap-16">
        <Card>
          <CardHeader
            title="当前赛题"
            icon={<ListPlus style={{ color: 'var(--brand)' }} />}
            action={(
              <>
                <span className="muted t-sm">{contest.problems.length} 道题</span>
                <Button
                  className="btn-ghost btn-sm"
                  icon={<LibraryBig />}
                  onClick={() => setLibraryOpen(true)}
                >
                  题库导入
                </Button>
                <Button
                  className="btn-primary btn-sm"
                  icon={<Plus />}
                  onClick={() => navigate(buildContestProblemCreatePath(contestScope, contest.id, nextProblemLabel(contest.problems.length), expectedPracticeMode))}
                >
                  新建赛题
                </Button>
              </>
            )}
          />
          <div className="contest-problem-table-wrap">
            {contest.problems.length > 0 ? (
              <table className="table contest-problem-table">
                <thead><tr><th>题号</th><th>题目</th>{showScoreColumn ? <th className="contest-problem-score-col">分值</th> : null}<th>别名</th><th className="contest-problem-release-col">可见</th><th className="contest-problem-action-col" /></tr></thead>
                <tbody>{contest.problems.map((item) => (
                  <tr key={item.problemId}>
                    <td><div className="contest-label-cell"><GripVertical /><input className="input" value={item.label} onBlur={(e) => updateProblemField(item, { label: e.target.value.toUpperCase() })} onChange={(e) => setContest({ ...contest, problems: contest.problems.map((current) => current.problemId === item.problemId ? { ...current, label: e.target.value.toUpperCase() } : current) })} /></div></td>
                    <td>
                      <div className="contest-problem-main">
                        <b>{item.aliasTitle || item.problemTitle || item.problemId}</b>
                        <div className="contest-problem-meta">
                          <span className="muted mono">{item.problemId}</span>
                          <span className="muted">·</span>
                          <span className="muted">{diffName(item.problemDifficulty || 'mid')}</span>
                          {item.originProblemId ? (
                            <>
                              <span className="muted">·</span>
                              <span className="muted">复制自 P{item.originProblemId}</span>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    {showScoreColumn ? (
                      <td>
                        <span className={`contest-score-chip ${typeof item.score === 'number' ? '' : 'pending'}`}>
                          {typeof item.score === 'number' ? `${item.score} 分` : '待配置'}
                        </span>
                      </td>
                    ) : null}
                    <td><input className="input" value={item.aliasTitle ?? ''} placeholder="可选" onBlur={(e) => updateProblemField(item, { aliasTitle: e.target.value })} onChange={(e) => setContest({ ...contest, problems: contest.problems.map((current) => current.problemId === item.problemId ? { ...current, aliasTitle: e.target.value } : current) })} /></td>
                    <td>
                      <Switch checked={item.released ?? false} onChange={(checked) => updateProblemField(item, { released: checked })} label="比赛题可见" />
                    </td>
                    <td>
                      <div className="row-actions">
                        <Button
                          className="btn-icon btn-sm btn-ghost"
                          icon={<Pencil />}
                          title="编辑题面"
                          onClick={() => navigate(buildContestProblemEditPath(contestScope, contest.id, item.problemId))}
                        />
                        <Button className="btn-icon btn-sm btn-ghost" icon={<Trash2 />} title="移除" disabled={workingProblemId === item.problemId} onClick={() => setRemoveTarget(item)} />
                      </div>
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <EmptyState title="还没有赛题" detail="可以直接新建比赛题，或从题库导入公共题与私有题。" />}
          </div>
        </Card>
        <Card>
          <div className="card-hd"><Trophy /><h3>赛题说明</h3></div>
          <div className="contest-bank-list">
            <div className="contest-bank-item" role="presentation">
              <span><b>新建赛题</b><small>直接进入完整题目编辑页，保存后自动加入当前比赛。</small></span>
              <Badge tone="tle">活动题</Badge>
            </div>
            <div className="contest-bank-item" role="presentation">
              <span><b>题库导入</b><small>从公共题库或私有题库分页选择，复制后生成独立比赛题。</small></span>
              <Badge tone="brand">推荐</Badge>
            </div>
            <div className="contest-bank-item" role="presentation">
              <span><b>赛制约束</b><small>当前比赛是 {contest.format} 制，只能新建或导入 {contest.format} 判分模式的题目，创建后不可切换。</small></span>
              <Badge tone={contest.format === 'OI' ? 'pe' : 'brand'}>{contest.format}</Badge>
            </div>
            <div className="contest-bank-item" role="presentation">
              <span><b>当前管理域</b><small>{superMode ? '超管治理视角，可管理全站比赛和题库资产。' : '管理员域比赛题由当前管理员负责维护。'}</small></span>
              <Badge tone="gray">治理</Badge>
            </div>
          </div>
        </Card>
      </div>

      <Drawer open={libraryOpen} onClose={() => setLibraryOpen(false)} title="题库导入" half>
        <div className="flex col gap-16 contest-import-drawer">
          <div className="contest-library-head">
            <div className="segmented">
              <button className={libraryTab === 'public' ? 'active' : ''} onClick={() => setLibraryTab('public')}>公共题库</button>
              <button className={libraryTab === 'private' ? 'active' : ''} onClick={() => setLibraryTab('private')}>私有题库</button>
            </div>
            <span className="muted t-sm">{libraryTab === 'public' ? `仅展示 ${contest.format} 判分模式的公共题。` : `仅展示 ${contest.format} 判分模式的私有题。`}</span>
          </div>

          <Card>
            <div className="card-hd">
              <FilePlus2 />
              <h3>{libraryTab === 'public' ? '公共题库' : '私有题库'}</h3>
              <div className="sp" />
              <span className="muted t-sm">共 {currentLibrary.total} 道题</span>
            </div>

            {currentLibrary.loading ? (
              <div className="sub-drawer-loading">
                <div className="skel-block skel-hd" />
                <div className="skel-row"><div className="skel-block skel-kpi" /><div className="skel-block skel-kpi" /></div>
                <div className="skel-block skel-io" /><div className="skel-block skel-io" /><div className="skel-block skel-io" />
              </div>
            ) : currentLibrary.items.length > 0 ? (
              <>
                <div className="contest-bank-list contest-library-list mt-16">
                  {currentLibrary.items.map((problem) => {
                    const imported = Boolean(problem.idInt && existingOriginIds.has(problem.idInt));
                    const busy = workingProblemId === problem.id;
                    const statusMeta = problemStatusMeta(problem.status);
                    return (
                      <button
                        key={problem.id}
                        className="contest-bank-item contest-library-item"
                        onClick={() => importAsset(problem)}
                        disabled={busy || imported}
                      >
                        <span>
                          <b>{problem.title}</b>
                          <small className="mono">{problem.id} · {problem.difficulty}</small>
                        </span>
                        <div className="problem-pill-row">
                          {libraryTab === 'private' ? <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge> : null}
                          {imported ? <Badge tone="gray">已在比赛中</Badge> : null}
                          <Badge tone={libraryTab === 'public' ? 'brand' : 'gray'}>{libraryTab === 'public' ? '公共资产' : '私有资产'}</Badge>
                          <Badge tone="gray">{busy ? '导入中' : '导入'}</Badge>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="contest-library-pagination">
                  <span className="muted t-sm">第 {currentLibrary.total ? ((currentLibrary.pageNo - 1) * currentLibrary.pageSize + 1) : 0}–{Math.min(currentLibrary.pageNo * currentLibrary.pageSize, currentLibrary.total)} 条，共 {currentLibrary.total} 条</span>
                  <div className="row-actions">
                    <Button
                      className="btn-sm btn-ghost btn-icon"
                      icon={<ChevronLeft />}
                      disabled={currentLibrary.pageNo <= 1}
                      onClick={() => setLibraryPages((current) => ({ ...current, [libraryTab]: Math.max(1, current[libraryTab] - 1) }))}
                    />
                    {paginationItems(currentLibrary.pageNo, totalPages).map((item, index) => item === 'ellipsis' ? (
                      <span key={`ellipsis-${index}`} className="muted t-sm">...</span>
                    ) : (
                      <Button
                        key={`${libraryTab}-${item}`}
                        className={currentLibrary.pageNo === item ? 'btn-sm btn-primary' : 'btn-sm btn-ghost'}
                        onClick={() => setLibraryPages((current) => ({ ...current, [libraryTab]: item }))}
                      >
                        {item}
                      </Button>
                    ))}
                    <Button
                      className="btn-sm btn-ghost btn-icon"
                      icon={<ChevronRight />}
                      disabled={currentLibrary.pageNo >= totalPages}
                      onClick={() => setLibraryPages((current) => ({ ...current, [libraryTab]: Math.min(totalPages, current[libraryTab] + 1) }))}
                    />
                  </div>
                </div>
              </>
            ) : (
              <EmptyState
                title={libraryTab === 'public' ? '公共题库暂无可导入题目' : '私有题库暂无可导入题目'}
                detail={libraryTab === 'public' ? '公开审核通过并发布的题目会出现在这里。' : '先在我的题目中准备私有资产题，再导入到比赛。'}
              />
            )}
          </Card>
        </div>
      </Drawer>
      <ConfirmDialog
        open={Boolean(removeTarget)}
        title={removeTarget ? `移除赛题 ${removeTarget.label}` : '移除赛题'}
        detail={removeTarget
          ? `将从比赛中移除「${removeTarget.aliasTitle || removeTarget.problemTitle || removeTarget.problemId}」。题面资产本身不会被删除，需要时可重新从题库导入。`
          : ''}
        confirmText="确认移除"
        danger
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          const target = removeTarget;
          setRemoveTarget(null);
          if (target) void removeProblem(target);
        }}
      />
    </>
  );
}

function paginationItems(page: number, totalPages: number) {
  if (totalPages <= 5) return Array.from({ length: totalPages }, (_, index) => index + 1);
  return [1, page - 1, page, page + 1, totalPages]
    .filter((item, index, list) => item > 0 && item <= totalPages && list.indexOf(item) === index)
    .flatMap((item, index, list) => {
      const prev = list[index - 1];
      return index > 0 && prev !== undefined && item - prev > 1 ? ['ellipsis', item] : [item];
    }) as Array<number | 'ellipsis'>;
}
