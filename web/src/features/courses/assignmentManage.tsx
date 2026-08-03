import { ClipboardCheck, FileDown, Gauge, KeyRound, ListChecks, Plus, Save, Search, Send, Settings, Trash2, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { Badge, Button, Card, EmptyState, Modal } from '../../shared/ui';
import type { Assignment, AssignmentProblem, Course, Problem, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const STATUS_TONE: Record<string, string> = { draft: 'gray', published: 'ac', closed: 'gray', graded: 'ac' };

/** 作业/考试管理页（教师/超管）：题目 / 配置 / 成绩 / 监考 */
export function AssignmentManagePage({ user, toast, assignmentId }: { user: User; toast: ToastFn; assignmentId: string }) {
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [course, setCourse] = useState<Course | null>(null);
  const [tab, setTab] = useState<'problems' | 'config' | 'scores' | 'proctor'>('problems');
  const [problems, setProblems] = useState<AssignmentProblem[]>([]);

  const load = () => {
    api.getAssignment(assignmentId).then((a) => {
      setAssignment(a);
      api.getCourse(a.courseId).then(setCourse).catch(() => {});
    }).catch(() => toast('error', '加载失败'));
    api.listAssignmentProblems(assignmentId).then(setProblems).catch(() => {});
  };
  useEffect(() => { load(); }, [user, assignmentId]);

  if (!assignment) return <div className="muted" style={{ padding: 40 }}>加载中…</div>;
  const isExam = assignment.type === 'exam';
  const canManage = course?.myRole === 'owner' || course?.myRole === 'teacher';

  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <h2>{assignment.title}</h2>
          <p>{isExam ? '考试' : '作业'} · {fmt(assignment.startsAt)} ~ {fmt(assignment.endsAt)} · {assignment.problemCount} 题
            {assignment.allowLate === false ? ' · 截止后禁止提交' : ''}</p>
        </div>
        {canManage ? (
          <div className="flex gap-6">
            {assignment.status === 'draft' ? (
              <Button className="btn-primary btn-sm" icon={<Send />} onClick={async () => { await api.publishAssignment(assignmentId); toast('success', '已发布'); load(); }}>发布</Button>
            ) : null}
            {assignment.status === 'published' ? (
              <Button className="btn-ghost btn-sm" icon={<KeyRound />} onClick={async () => { await api.closeAssignment(assignmentId); toast('success', '已关闭'); load(); }}>关闭</Button>
            ) : null}
          </div>
        ) : null}
      </div>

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
    </div>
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

  const searchPool = async () => {
    try {
      const res = await api.listProblems({ keyword: keyword.trim() || undefined, pageSize: 50 });
      setPool(Array.isArray(res) ? res : (res as { items?: Problem[] }).items ?? []);
    } catch { toast('error', '题库加载失败'); }
  };
  useEffect(() => { if (pickOpen) searchPool(); }, [pickOpen]);

  const addSelected = async () => {
    for (const idInt of Array.from(selected)) {
      try {
        await api.addAssignmentProblem(assignmentId, idInt);
      } catch { /* 单题失败继续 */ }
    }
    toast('success', `已添加 ${selected.size} 题`);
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
                    <Button className="btn-icon btn-sm btn-ghost" icon={<Trash2 />}
                      onClick={async () => { await api.removeAssignmentProblem(assignmentId, p.problemId); toast('success', '已移除'); reload(); }} />
                  </div>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {problems.length === 0 ? <EmptyState title="还没有题目" detail="点击「从题库选题」添加题目后即可发布。" /> : null}

      <Modal title="从题库选题" open={pickOpen} onClose={() => setPickOpen(false)}>
        <div className="flex gap-6" style={{ marginBottom: 10 }}>
          <div className="search" style={{ flex: 1 }}>
            <Search />
            <input className="input" placeholder="搜索题目" value={keyword} onChange={(e) => setKeyword(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') searchPool(); }} />
          </div>
          <Button className="btn-sm btn-ghost" icon={<Search />} onClick={searchPool}>搜索</Button>
        </div>
        <div className="import-preview">
          <table><thead><tr><th style={{ width: 40 }}></th><th>题号</th><th>标题</th></tr></thead>
            <tbody>
              {pool.map((p) => {
                const idInt = (p as { idInt?: number }).idInt ?? (Number(p.id.replace(/\D/g, '')) || 0);
                return (
                  <tr key={p.id}>
                    <td><input type="checkbox" checked={selected.has(idInt)} onChange={() => {
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (next.has(idInt)) next.delete(idInt); else next.add(idInt);
                        return next;
                      });
                    }} /></td>
                    <td className="num muted">{p.id}</td>
                    <td>{p.title}</td>
                  </tr>
                );
              })}
            </tbody></table>
        </div>
        <div className="flex justify-between mt-12" style={{ alignItems: 'center' }}>
          <span className="muted t-sm">已选 {selected.size} 题</span>
          <Button className="btn-primary btn-sm" icon={<Plus />} onClick={addSelected}>添加所选</Button>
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

  const save = async () => {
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
    } catch { toast('error', '保存失败'); }
  };

  return (
    <Card>
      <div className="edit-form">
        <div className="form-field"><label>标题</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div className="form-field"><label>描述</label><textarea className="input" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        <div className="form-2col">
          <div className="form-field"><label>开始时间</label><input className="input" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></div>
          <div className="form-field"><label>截止时间</label><input className="input" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
        </div>
        <div className="form-2col">
          <div className="form-field"><label>截止后允许提交（逾期标记）</label>
            <div className="segmented">
              <button className={allowLate ? 'active' : ''} onClick={() => setAllowLate(true)}>允许</button>
              <button className={!allowLate ? 'active' : ''} onClick={() => setAllowLate(false)}>禁止</button>
            </div>
          </div>
          <div className="form-field"><label>提交次数上限（留空不限）</label><input className="input" type="number" min={1} placeholder="不限" value={maxSub} onChange={(e) => setMaxSub(e.target.value)} /></div>
        </div>
        {canManage ? <Button className="btn-primary" icon={<Save />} onClick={save}>保存配置</Button> : null}
      </div>
    </Card>
  );
}

/* ── 成绩 ── */

function ScoresTab({ assignmentId, isExam }: { assignmentId: string; isExam: boolean }) {
  const [data, setData] = useState<unknown>(null);
  useEffect(() => {
    api.getAssignmentStatistics(assignmentId).then(setData).catch(() => {});
  }, [assignmentId]);

  return (
    <Card>
      <div className="flex justify-between" style={{ alignItems: 'center', marginBottom: 10 }}>
        <span className="muted t-sm">{isExam ? '考试' : '作业'}成绩（分数分布与完成度）</span>
        <Button className="btn-sm btn-ghost" icon={<FileDown />} onClick={() => api.getAssignmentStatistics(assignmentId).then(() => toast('info', '导出功能待完善'))}>导出 CSV</Button>
      </div>
      {data == null ? <div className="muted t-sm" style={{ padding: 16 }}>暂无成绩数据</div> : <RawStanding data={data} />}
    </Card>
  );
}

/** 榜单数据渲染（学生×题目得分） */
function RawStanding({ data }: { data: unknown }) {
  const d = data as {
    rows?: Array<{ realName?: string; username?: string; totalScore?: number; solved?: number; cells?: Record<string, unknown> }>;
    problemStats?: Array<{ label?: string; acceptedCount?: number; attemptedUserCount?: number }>;
  };
  const rows = d.rows ?? [];
  const stats = d.problemStats ?? [];
  if (!rows.length) return <div className="muted t-sm" style={{ padding: 16 }}>暂无成绩数据</div>;
  return (
    <div className="table-scroll">
      <table className="table">
        <thead><tr><th>学生</th><th>总分</th><th>完成</th>{stats.map((s, i) => <th key={i}>{s.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>{r.realName || r.username}</td>
              <td className="num">{r.totalScore ?? 0}</td>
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
  );
}

/* ── 监考（考试） ── */

function ProctorTab({ assignmentId }: { assignmentId: string }) {
  const [data, setData] = useState<unknown>(null);
  useEffect(() => {
    api.examProctor(assignmentId).then(setData).catch(() => {});
  }, [assignmentId]);
  return (
    <Card>
      <div className="sec-h"><Gauge /> 监考</div>
      <pre className="muted t-sm" style={{ padding: 12, whiteSpace: 'pre-wrap' }}>{JSON.stringify(data ?? {}, null, 2).slice(0, 2000)}</pre>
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
