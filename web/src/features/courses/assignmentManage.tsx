import { ArrowLeft, Check, ChevronLeft, ChevronRight, ClipboardCheck, FileDown, FilePlus2, Gauge, KeyRound, ListChecks, Plus, Save, Search, Send, Settings, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { Badge, Button, Card, Drawer, EmptyState, Modal } from '../../shared/ui';
import type { Assignment, AssignmentProblem, Course, Problem, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const STATUS_META: Record<string, { label: string; tone: string }> = {
  draft: { label: '草稿', tone: 'gray' },
  published: { label: '进行中', tone: 'ac' },
  closed: { label: '已关闭', tone: 'gray' },
  graded: { label: '已发布成绩', tone: 'ac' },
};

/** 作业/考试管理页：题目 / 配置 / 成绩 / 监考（对齐比赛编辑页模式） */
export function AssignmentManagePage({ user, toast, assignmentId }: { user: User; toast: ToastFn; assignmentId: string }) {
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [course, setCourse] = useState<Course | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<'problems' | 'config' | 'scores' | 'proctor'>('problems');
  const [problems, setProblems] = useState<AssignmentProblem[]>([]);
  const [confirm, setConfirm] = useState<{ title: string; detail: string; action: () => void } | null>(null);

  const load = () => {
    api.getAssignment(assignmentId).then((a) => {
      setAssignment(a);
      api.getCourse(a.courseId).then(setCourse).catch(() => {});
    }).catch(() => toast('error', '加载失败')).finally(() => setLoaded(true));
    api.listAssignmentProblems(assignmentId).then(setProblems).catch(() => {});
  };
  useEffect(() => { load(); }, [user, assignmentId]);

  if (!loaded) return <EmptyState title="正在加载" detail="正在读取作业/考试信息。" />;
  if (!assignment) return <EmptyState title="内容不存在" detail="请返回课程检查链接是否正确。" />;

  const isExam = assignment.type === 'exam';
  const canManage = course?.myRole === 'owner' || course?.myRole === 'teacher';
  const label = isExam ? '考试' : '作业';

  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <a className="muted t-sm" href={`/teacher/courses/${assignment.courseId}`} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <ArrowLeft size={14} /> 返回课程
          </a>
          <div className="flex items-center gap-10" style={{ marginTop: 4 }}>
            <h2 style={{ margin: 0 }}>{assignment.title}</h2>
            <Badge tone={STATUS_META[assignment.status]?.tone ?? 'gray'}>{STATUS_META[assignment.status]?.label ?? assignment.status}</Badge>
            <Badge tone="gray">{label}</Badge>
          </div>
          <p className="muted t-sm">{fmt(assignment.startsAt)} ~ {fmt(assignment.endsAt)} · {assignment.problemCount} 题
            {assignment.allowLate === false ? ' · 截止后禁止提交' : ''}
            {assignment.maxSubmissions ? ` · 最多提交 ${assignment.maxSubmissions} 次` : ''}</p>
        </div>
        {canManage && assignment.status === 'draft' ? (
          <Button className="btn-primary btn-sm" icon={<Send />}
            disabled={problems.length === 0}
            onClick={() => setConfirm({
              title: `发布${label}`,
              detail: problems.length === 0 ? '请先添加题目再发布。' : `发布后学生即可看到并参与（当前 ${problems.length} 题，按题目自带测试样例计分）。`,
              action: async () => { await api.publishAssignment(assignmentId); toast('success', `${label}已发布`); load(); },
            })}>
            {problems.length === 0 ? '请先添加题目' : `发布${label}`}
          </Button>
        ) : null}
        {canManage && assignment.status === 'published' ? (
          <Button className="btn-ghost btn-sm" icon={<KeyRound />}
            onClick={() => setConfirm({ title: `关闭${label}`, detail: '关闭后学生无法继续提交。', action: async () => { await api.closeAssignment(assignmentId); toast('success', `${label}已关闭`); load(); } })}>
            关闭{label}
          </Button>
        ) : null}
      </div>

      {assignment.status === 'draft' && problems.length === 0 ? (
        <div className="empty-state" style={{ marginBottom: 14 }}>
          <Settings />
          <b>先给{label}配置题目</b>
          <span>从公共题库或私有题库导入题目（分值随题目测试样例自动同步），配置完成后即可发布。</span>
        </div>
      ) : null}

      <div className="toolbar">
        <div className="tabs">
          <button className={tab === 'problems' ? 'active' : ''} onClick={() => setTab('problems')}>题目 <span className="cnt">{problems.length}</span></button>
          <button className={tab === 'config' ? 'active' : ''} onClick={() => setTab('config')}>配置</button>
          <button className={tab === 'scores' ? 'active' : ''} onClick={() => setTab('scores')}>成绩</button>
          {isExam ? <button className={tab === 'proctor' ? 'active' : ''} onClick={() => setTab('proctor')}>监考</button> : null}
        </div>
      </div>

      {tab === 'problems' ? <ProblemsTab assignmentId={assignmentId} problems={problems} canManage={canManage} toast={toast} reload={load} /> : null}
      {tab === 'config' ? <ConfigTab assignment={assignment} canManage={canManage} toast={toast} reload={load} /> : null}
      {tab === 'scores' ? <ScoresTab assignmentId={assignmentId} isExam={isExam} /> : null}
      {tab === 'proctor' ? <ProctorTab assignmentId={assignmentId} /> : null}

      {confirm ? <ConfirmModal open title={confirm.title} detail={confirm.detail}
        onCancel={() => setConfirm(null)} onConfirm={async () => { try { await confirm.action(); } finally { setConfirm(null); } }} /> : null}
    </div>
  );
}

function ConfirmModal({ open, title, detail, onCancel, onConfirm }: {
  open: boolean; title: string; detail?: string; onCancel: () => void; onConfirm: () => void;
}) {
  return (
    <Modal title={title} open={open} onClose={onCancel}>
      <div className="flex col gap-12">
        <p className="t-sm muted">{detail}</p>
        <div className="flex justify-end gap-6">
          <Button className="btn-ghost btn-sm" onClick={onCancel}>取消</Button>
          <Button className="btn-primary btn-sm" icon={<Check />} onClick={onConfirm}>确认</Button>
        </div>
      </div>
    </Modal>
  );
}

/* ── 题目管理（对齐比赛赛题配置：题库导入 Drawer + 满分只读） ── */

const PAGE_SIZE = 10;
function nextLabel(index: number) {
  return String.fromCharCode(65 + (index % 26)); // A, B, C...
}
function totalPagesOf(total: number) {
  return Math.max(1, Math.ceil(total / PAGE_SIZE));
}
function paginationItems(page: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1);
  return [1, 2, 3, 'ellipsis', totalPages].filter((v, i, arr) => arr.indexOf(v) === i);
}

function ProblemsTab({ assignmentId, problems, canManage, toast, reload }: {
  assignmentId: string; problems: AssignmentProblem[]; canManage: boolean; toast: ToastFn; reload: () => void;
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
      toast('success', `已复制 ${problem.title} 到${libraryTab === 'exam' ? '考试' : '作业'}`);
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

/* ── 配置 ── */

function ConfigTab({ assignment, canManage, toast, reload }: {
  assignment: Assignment; canManage: boolean; toast: ToastFn; reload: () => void;
}) {
  const [title, setTitle] = useState(assignment.title);
  const [description, setDescription] = useState(assignment.description ?? '');
  const [start, setStart] = useState(assignment.startsAt ? local(assignment.startsAt) : '');
  const [end, setEnd] = useState(assignment.endsAt ? local(assignment.endsAt) : '');
  const [allowLate, setAllowLate] = useState(assignment.allowLate !== false);
  const [maxSub, setMaxSub] = useState(assignment.maxSubmissions != null ? String(assignment.maxSubmissions) : '');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!title.trim()) return toast('error', '标题不能为空');
    setSaving(true);
    try {
      await api.updateAssignment(assignment.id, {
        title: title.trim(),
        description: description.trim() || undefined,
        startsAt: start ? new Date(start).toISOString() : undefined,
        endsAt: end ? new Date(end).toISOString() : undefined,
        allowLate,
        maxSubmissions: maxSub ? Number(maxSub) : undefined,
      });
      toast('success', '配置已保存');
      reload();
    } catch { toast('error', '保存失败'); } finally { setSaving(false); }
  };

  return (
    <Card>
      <div className="edit-form">
        <div className="form-field"><label>标题</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div className="form-field"><label>描述</label><textarea className="input" rows={3} placeholder="作业/考试说明（可选）" value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        <div className="form-2col">
          <div className="form-field"><label>开始时间</label><input className="input" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></div>
          <div className="form-field"><label>截止时间</label><input className="input" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
        </div>
        <div className="form-2col">
          <div className="form-field"><label>截止后允许提交</label>
            <div className="segmented">
              <button className={allowLate ? 'active' : ''} onClick={() => setAllowLate(true)}>允许（标逾期）</button>
              <button className={!allowLate ? 'active' : ''} onClick={() => setAllowLate(false)}>禁止</button>
            </div>
            <span className="t-xs muted">允许时，截止后提交仍计入成绩但标记「逾期」。</span>
          </div>
          <div className="form-field"><label>提交次数上限</label><input className="input" type="number" min={1} placeholder="不限次数" value={maxSub} onChange={(e) => setMaxSub(e.target.value)} /></div>
        </div>
        {canManage ? (
          <div className="flex gap-6">
            <Button className="btn-primary" icon={<Save />} onClick={save} disabled={saving}>{saving ? '保存中…' : '保存配置'}</Button>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

/* ── 成绩（复用比赛榜单 standing 数据） ── */

function ScoresTab({ assignmentId, isExam }: { assignmentId: string; isExam: boolean }) {
  const [data, setData] = useState<{ rows?: unknown[]; problemStats?: unknown[] } | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api.getAssignmentStatistics(assignmentId).then((d) => setData(d as { rows?: unknown[]; problemStats?: unknown[] }))
      .catch(() => {}).finally(() => setLoading(false));
  }, [assignmentId]);

  if (loading) return <EmptyState title="正在加载成绩" detail="正在汇总提交记录。" />;

  const rows = (data?.rows ?? []) as Array<{ realName?: string; username?: string; totalScore?: number; solved?: number; cells?: Record<string, unknown> }>;
  const stats = (data?.problemStats ?? []) as Array<{ label?: string; acceptedCount?: number; attemptedUserCount?: number }>;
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

/* ── 监考（考试） ── */

function ProctorTab({ assignmentId }: { assignmentId: string }) {
  const [data, setData] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api.examProctor(assignmentId).then(setData).catch(() => {}).finally(() => setLoading(false));
  }, [assignmentId]);
  if (loading) return <EmptyState title="正在加载监考数据" />;
  return (
    <Card>
      <div className="sec-h"><Gauge /> 监考数据</div>
      <pre className="muted t-sm" style={{ padding: 12, whiteSpace: 'pre-wrap' }}>{JSON.stringify(data ?? {}, null, 2).slice(0, 3000)}</pre>
    </Card>
  );
}

function fmt(iso?: string) {
  if (!iso) return '-';
  return iso.slice(0, 16).replace('T', ' ');
}
function local(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
