import { ArrowLeft, Check, ClipboardCheck, FileDown, Gauge, KeyRound, ListChecks, Plus, Save, Search, Send, Settings, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { Badge, Button, Card, EmptyState, Modal } from '../../shared/ui';
import type { Assignment, AssignmentProblem, Course, Problem, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const STATUS_META: Record<string, { label: string; tone: string }> = {
  draft: { label: '草稿', tone: 'gray' },
  published: { label: '进行中', tone: 'ac' },
  closed: { label: '已关闭', tone: 'gray' },
  graded: { label: '已发布成绩', tone: 'ac' },
};

/** 作业/考试管理页：题目 / 配置 / 成绩 / 监考（状态驱动交互） */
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
              title: `发布${label}`, detail: problems.length === 0 ? '请先添加题目再发布。' : `发布后学生即可看到并参与（当前 ${problems.length} 题）。`,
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
          <span>从题库选择题目（可多选）或新建题目，配置完成后即可发布。</span>
        </div>
      ) : null}

      <div className="toolbar">
        <div className="tabs">
          <button className={tab === 'problems' ? 'active' : ''} onClick={() => setTab('problems')}>题目 <span className="tag-num">{problems.length}</span></button>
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

/* ── 题目管理 ── */

function ProblemsTab({ assignmentId, problems, canManage, toast, reload }: {
  assignmentId: string; problems: AssignmentProblem[]; canManage: boolean; toast: ToastFn; reload: () => void;
}) {
  const [pickOpen, setPickOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [pool, setPool] = useState<Problem[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [picking, setPicking] = useState(false);

  const searchPool = async () => {
    setPicking(true);
    try {
      const res = await api.listProblems({ keyword: keyword.trim() || undefined, pageSize: 50 });
      setPool(Array.isArray(res) ? res : (res as { items?: Problem[] }).items ?? []);
    } catch { toast('error', '题库加载失败'); } finally { setPicking(false); }
  };
  useEffect(() => { if (pickOpen) searchPool(); }, [pickOpen]);

  const addSelected = async () => {
    if (!selected.size) return toast('info', '请先勾选题目');
    let ok = 0;
    for (const idInt of Array.from(selected)) {
      try { await api.addAssignmentProblem(assignmentId, idInt); ok++; } catch { /* 单题失败跳过 */ }
    }
    toast('success', `已添加 ${ok} 题`);
    setPickOpen(false); setSelected(new Set());
    reload();
  };

  return (
    <Card>
      <div className="flex justify-between" style={{ alignItems: 'center', marginBottom: 10 }}>
        <span className="muted t-sm">共 {problems.length} 题</span>
        {canManage ? <Button className="btn-sm btn-ghost" icon={<Plus />} onClick={() => setPickOpen(true)}>从题库选题</Button> : null}
      </div>
      <table className="table">
        <thead><tr><th style={{ width: 60 }}>题号</th><th>标题</th><th></th></tr></thead>
        <tbody>
          {problems.map((p, i) => (
            <tr key={i}>
              <td className="num muted">{p.label}</td>
              <td>{p.title || '-'}</td>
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
      {!problems.length ? <EmptyState title="还没有题目" detail="点击「从题库选题」添加题目，之后即可发布。" /> : null}

      <Modal title="从题库选题" open={pickOpen} onClose={() => setPickOpen(false)}>
        <div className="flex gap-6" style={{ marginBottom: 10 }}>
          <div className="search" style={{ flex: 1 }}>
            <Search />
            <input className="input" placeholder="搜索题号或标题" value={keyword} onChange={(e) => setKeyword(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') searchPool(); }} />
          </div>
          <Button className="btn-sm btn-ghost" icon={<Search />} onClick={searchPool}>搜索</Button>
        </div>
        {picking ? <div className="muted t-sm" style={{ padding: 16 }}>加载题库…</div> : (
          <div className="import-preview" style={{ maxHeight: 320, overflow: 'auto' }}>
            <table><thead><tr><th style={{ width: 40 }}></th><th>题号</th><th>标题</th></tr></thead>
              <tbody>
                {pool.map((p) => {
                  const idInt = (p as { idInt?: number }).idInt ?? (Number(p.id.replace(/\D/g, '')) || 0);
                  return (
                    <tr key={p.id} onClick={() => {
                      setSelected((prev) => { const next = new Set(prev); if (next.has(idInt)) next.delete(idInt); else next.add(idInt); return next; });
                    }} style={{ cursor: 'pointer' }}>
                      <td><input type="checkbox" checked={selected.has(idInt)} onChange={() => {}} onClick={(e) => e.stopPropagation()} /></td>
                      <td className="num muted">{p.id}</td>
                      <td>{p.title}</td>
                    </tr>
                  );
                })}
              </tbody></table>
          </div>
        )}
        <div className="flex justify-between mt-12" style={{ alignItems: 'center' }}>
          <span className="muted t-sm">{selected.size ? `已选 ${selected.size} 题` : '勾选题目后添加'}</span>
          <Button className="btn-primary btn-sm" icon={<Plus />} onClick={addSelected} disabled={!selected.size}>添加所选</Button>
        </div>
      </Modal>
    </Card>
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

/* ── 成绩 ── */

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
