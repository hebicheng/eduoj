import { Archive, ArrowLeft, Check, ClipboardCheck, Copy, GraduationCap, KeyRound, Plus, Send, Timer, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { Badge, Button, Card, EmptyState, Modal } from '../../shared/ui';
import type { Assignment, Course, CourseMember, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const STATUS_META: Record<string, { label: string; tone: string }> = {
  draft: { label: '草稿', tone: 'gray' },
  published: { label: '已发布', tone: 'ac' },
  archived: { label: '已归档', tone: 'muted' },
  closed: { label: '已关闭', tone: 'gray' },
  graded: { label: '已发布成绩', tone: 'ac' },
};

/** 确认对话框 */
function ConfirmModal({ open, title, detail, confirmLabel = '确认', onCancel, onConfirm }: {
  open: boolean; title: string; detail?: string; confirmLabel?: string;
  onCancel: () => void; onConfirm: () => void;
}) {
  return (
    <Modal title={title} open={open} onClose={onCancel}>
      <div className="flex col gap-12">
        <p className="t-sm muted">{detail}</p>
        <div className="flex justify-end gap-6">
          <Button className="btn-ghost btn-sm" onClick={onCancel}>取消</Button>
          <Button className="btn-primary btn-sm" icon={<Check />} onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </Modal>
  );
}

/** 教师：我的课程（列表 + 创建[名称/描述/公开或加课码] + 发布/归档） */
export function TeacherCoursesPage({ user, toast }: { user: User; toast: ToastFn }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private'>('private');
  const [confirm, setConfirm] = useState<{ title: string; detail: string; action: () => void } | null>(null);

  const load = () => {
    api.listCourses().then(setCourses).catch(() => toast('error', '课程加载失败'));
  };
  useEffect(() => { load(); }, [user]);

  const create = async () => {
    if (!name.trim()) return toast('error', '课程名称不能为空');
    try {
      await api.createCourse({ name: name.trim(), description: description.trim() || undefined, visibility });
      toast('success', '课程已创建，快去配置作业吧');
      setCreateOpen(false); setName(''); setDescription('');
      load();
    } catch { toast('error', '创建失败'); }
  };

  return (
    <div>
      <div className="page-head">
        <div className="copy"><h2>我的课程</h2><p>创建与维护课程，布置作业与考试。</p></div>
        <Button className="btn-primary btn-sm" icon={<Plus />} onClick={() => setCreateOpen(true)}>创建课程</Button>
      </div>
      <Card>
        {courses.length ? (
          <table className="table">
            <thead><tr><th>课程</th><th>加课码</th><th>成员</th><th>状态</th><th>可见性</th><th></th></tr></thead>
            <tbody>
              {courses.map((course) => (
                <tr key={course.id}>
                  <td><a className="title" href={`/teacher/courses/${course.id}`}>{course.name}</a>
                    <div className="muted t-xs">{course.description || '暂无描述'}</div></td>
                  <td className="mono muted">{course.joinCode}</td>
                  <td className="num">{course.memberCount}</td>
                  <td><Badge tone={STATUS_META[course.status]?.tone ?? 'gray'}>{STATUS_META[course.status]?.label ?? course.status}</Badge></td>
                  <td><Badge tone={course.visibility === 'public' ? 'ac' : 'gray'}>{course.visibility === 'public' ? '公开加入' : '加课码'}</Badge></td>
                  <td>
                    <div className="row-actions">
                      <a className="btn btn-sm btn-ghost" href={`/teacher/courses/${course.id}`}>管理</a>
                      {course.status === 'draft' ? (
                        <Button className="btn-sm btn-ghost" icon={<Send />}
                          onClick={() => setConfirm({ title: '发布课程', detail: '发布后学生即可通过加课码/公开加入进入课程。', action: async () => { await api.publishCourse(course.id); toast('success', '课程已发布'); load(); } })}>发布</Button>
                      ) : null}
                      {course.status === 'published' ? (
                        <Button className="btn-icon btn-sm btn-ghost" icon={<Archive />} title="归档"
                          onClick={() => setConfirm({ title: '归档课程', detail: '归档后课程进入只读状态。', action: async () => { await api.archiveCourse(course.id); toast('success', '课程已归档'); load(); } })} />
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <EmptyState title="还没有课程" detail="点击右上角「创建课程」开始授课。" />
        )}
      </Card>

      <Modal title="创建课程" open={createOpen} onClose={() => setCreateOpen(false)}>
        <div className="edit-form">
          <div className="form-field"><label>课程名称</label><input className="input" placeholder="如：数据结构与算法" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></div>
          <div className="form-field"><label>课程描述</label><textarea className="input" rows={3} placeholder="课程简介（可选）" value={description} onChange={(e) => setDescription(e.target.value)} /></div>
          <div className="form-field"><label>加入方式</label>
            <div className="segmented">
              <button className={visibility === 'private' ? 'active' : ''} onClick={() => setVisibility('private')}>加课码加入</button>
              <button className={visibility === 'public' ? 'active' : ''} onClick={() => setVisibility('public')}>公开加入</button>
            </div>
          </div>
          <Button className="btn-primary btn-block" icon={<GraduationCap />} onClick={create}>创建课程</Button>
        </div>
      </Modal>

      {confirm ? <ConfirmModal open title={confirm.title} detail={confirm.detail}
        onCancel={() => setConfirm(null)} onConfirm={async () => { try { await confirm.action(); } finally { setConfirm(null); } }} /> : null}
    </div>
  );
}

/** 教师/超管：课程管理页（状态驱动交互 + 确认 + 引导空态） */
export function CourseManagePage({ user, toast, courseId }: { user: User; toast: ToastFn; courseId: string }) {
  const [course, setCourse] = useState<Course | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<'overview' | 'homework' | 'exam' | 'members'>('overview');
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [members, setMembers] = useState<CourseMember[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [aType, setAType] = useState<'homework' | 'exam'>('homework');
  const [aTitle, setATitle] = useState('');
  const [aStart, setAStart] = useState('');
  const [aEnd, setAEnd] = useState('');
  const [confirm, setConfirm] = useState<{ title: string; detail: string; action: () => void } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = () => {
    api.getCourse(courseId).then(setCourse).catch(() => toast('error', '课程加载失败')).finally(() => setLoaded(true));
    api.listAssignments(courseId).then(setAssignments).catch(() => {});
    api.listCourseMembers(courseId).then(setMembers).catch(() => {});
  };
  useEffect(() => { load(); }, [user, courseId]);

  if (!loaded) return <EmptyState title="正在加载课程" detail="正在读取课程信息。" />;
  if (!course) return <EmptyState title="课程不存在" detail="请返回课程列表检查链接。" />;

  const canManage = course.myRole === 'owner' || course.myRole === 'teacher';
  const homeworkList = assignments.filter((a) => a.type === 'homework');
  const examList = assignments.filter((a) => a.type === 'exam');

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(course.joinCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { toast('error', '复制失败'); }
  };

  const createAssignment = async () => {
    if (!aTitle.trim()) return toast('error', '标题不能为空');
    try {
      await api.createAssignment(courseId, {
        type: aType, title: aTitle.trim(),
        startsAt: aStart ? new Date(aStart).toISOString() : undefined,
        endsAt: aEnd ? new Date(aEnd).toISOString() : undefined,
      });
      toast('success', aType === 'homework' ? '作业已创建，去配置题目吧' : '考试已创建，去配置题目吧');
      setCreateOpen(false); setATitle(''); setAStart(''); setAEnd('');
      load();
    } catch { toast('error', '创建失败'); }
  };

  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <div className="flex items-center gap-8" style={{ marginBottom: 4 }}>
            <a className="muted t-sm" href="/teacher/courses" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <ArrowLeft size={14} /> 我的课程
            </a>
          </div>
          <div className="flex items-center gap-10" style={{ marginBottom: 6 }}>
            <h2 style={{ margin: 0 }}>{course.name}</h2>
            <Badge tone={STATUS_META[course.status]?.tone ?? 'gray'}>{STATUS_META[course.status]?.label ?? course.status}</Badge>
            <Badge tone={course.visibility === 'public' ? 'ac' : 'gray'}>{course.visibility === 'public' ? '公开加入' : '加课码加入'}</Badge>
          </div>
          <p className="muted t-sm">{course.description || '暂无描述'}</p>
        </div>
        {canManage ? (
          <div className="flex gap-6" style={{ alignItems: 'center' }}>
            <button className="filter-pill" onClick={copyCode} title="复制加课码">
              <KeyRound size={14} /> {copied ? '已复制 ✓' : course.joinCode}
            </button>
            {course.status === 'draft' ? (
              <Button className="btn-primary btn-sm" icon={<Send />}
                onClick={() => setConfirm({ title: '发布课程', detail: '发布后学生即可通过加课码/公开加入进入课程。', action: async () => { await api.publishCourse(courseId); toast('success', '课程已发布'); load(); } })}>
                发布课程
              </Button>
            ) : null}
            {course.status === 'published' ? (
              <Button className="btn-ghost btn-sm" icon={<Archive />}
                onClick={() => setConfirm({ title: '归档课程', detail: '归档后课程进入只读状态，学生仍可查看历史作业与成绩。', action: async () => { await api.archiveCourse(courseId); toast('success', '课程已归档'); load(); } })}>
                归档
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="toolbar">
        <div className="tabs">
          <button className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>概览</button>
          <button className={tab === 'homework' ? 'active' : ''} onClick={() => setTab('homework')}>作业 {homeworkList.length ? <span className="tag-num">{homeworkList.length}</span> : null}</button>
          <button className={tab === 'exam' ? 'active' : ''} onClick={() => setTab('exam')}>考试 {examList.length ? <span className="tag-num">{examList.length}</span> : null}</button>
          <button className={tab === 'members' ? 'active' : ''} onClick={() => setTab('members')}>成员 {members.length ? <span className="tag-num">{members.length}</span> : null}</button>
        </div>
      </div>

      {tab === 'overview' ? (
        <div className="flex col gap-16">
          <div className="metric-grid">
            <div className="metric"><div className="label"><ClipboardCheck />作业</div><div className="value">{homeworkList.length}</div></div>
            <div className="metric"><div className="label"><Timer />考试</div><div className="value">{examList.length}</div></div>
            <div className="metric"><div className="label"><Users />成员</div><div className="value">{members.length}</div></div>
          </div>
          <Card>
            <div className="sec-h">课程信息</div>
            <div className="card-bd" style={{ display: 'grid', gap: 8 }}>
              <div className="t-sm"><span className="muted">加课码：</span><code>{course.joinCode}</code>（{course.visibility === 'public' ? '公开课程，学生可直接加入' : '学生凭此码加入' }）</div>
              <div className="t-sm"><span className="muted">授课教师：</span>{course.ownerName || '-'}</div>
              <div className="t-sm"><span className="muted">创建时间：</span>{course.createdAt?.slice(0, 10) || '-'}</div>
            </div>
          </Card>
        </div>
      ) : null}

      {(tab === 'homework' || tab === 'exam') ? <AssignmentList
        type={tab} assignments={tab === 'homework' ? homeworkList : examList}
        courseId={courseId} canManage={canManage} toast={toast} reload={load}
        onCreate={() => { setAType(tab); setCreateOpen(true); }}
      /> : null}

      {tab === 'members' ? <MemberList courseId={courseId} members={members} canManage={canManage} toast={toast} reload={load} setConfirm={setConfirm} /> : null}

      <Modal title={`新建${aType === 'exam' ? '考试' : '作业'}`} open={createOpen} onClose={() => setCreateOpen(false)}>
        <div className="edit-form">
          <div className="form-field"><label>类型</label>
            <div className="segmented">
              <button className={aType === 'homework' ? 'active' : ''} onClick={() => setAType('homework')}>作业</button>
              <button className={aType === 'exam' ? 'active' : ''} onClick={() => setAType('exam')}>考试</button>
            </div>
          </div>
          <div className="form-field"><label>标题</label><input className="input" placeholder="如：第 3 章链表练习" value={aTitle} onChange={(e) => setATitle(e.target.value)} autoFocus /></div>
          <div className="form-2col">
            <div className="form-field"><label>开始时间</label><input className="input" type="datetime-local" value={aStart} onChange={(e) => setAStart(e.target.value)} /></div>
            <div className="form-field"><label>截止时间</label><input className="input" type="datetime-local" value={aEnd} onChange={(e) => setAEnd(e.target.value)} /></div>
          </div>
          <p className="t-xs muted">创建后可在作业页继续配置题目、分值与其他选项。</p>
          <Button className="btn-primary btn-block" icon={<Plus />} onClick={createAssignment}>创建{tab === 'exam' ? '考试' : '作业'}</Button>
        </div>
      </Modal>

      {confirm ? <ConfirmModal open title={confirm.title} detail={confirm.detail}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => { try { await confirm.action(); } finally { setConfirm(null); } }} /> : null}
    </div>
  );
}

/* ── 作业/考试列表（引导式空态） ── */

function AssignmentList({ type, assignments, courseId, canManage, toast, reload, onCreate }: {
  type: 'homework' | 'exam'; assignments: Assignment[]; courseId: string; canManage: boolean;
  toast: ToastFn; reload: () => void; onCreate: () => void;
}) {
  const [confirm, setConfirm] = useState<{ title: string; detail: string; action: () => void } | null>(null);
  const label = type === 'exam' ? '考试' : '作业';
  return (
    <div className="flex col gap-12">
      <Card>
        {assignments.length ? (
          <table className="table">
            <thead><tr><th>{label}名称</th><th>时间窗</th><th>题数</th><th>状态</th><th></th></tr></thead>
            <tbody>
              {assignments.map((a) => (
                <tr key={a.id}>
                  <td><a className="title" href={`/teacher/courses/${courseId}/assignments/${a.id}`}>{a.title}</a>
                    {a.description ? <div className="muted t-xs">{a.description}</div> : null}</td>
                  <td className="muted t-sm">{a.startsAt ? a.startsAt.slice(0, 16).replace('T', ' ') : '-'}<br />~ {a.endsAt ? a.endsAt.slice(0, 16).replace('T', ' ') : '-'}</td>
                  <td className="num">{a.problemCount}</td>
                  <td><Badge tone={STATUS_META[a.status]?.tone ?? 'gray'}>{STATUS_META[a.status]?.label ?? a.status}</Badge></td>
                  <td>
                    {canManage ? (
                      <div className="row-actions">
                        <a className="btn btn-sm btn-ghost" href={`/teacher/courses/${courseId}/assignments/${a.id}`}>管理</a>
                        {a.status === 'draft' ? (
                          <Button className="btn-sm btn-ghost" icon={<Send />}
                            onClick={() => setConfirm({ title: `发布${label}`, detail: `发布后学生即可看到并参与。`, action: async () => { await api.publishAssignment(a.id); toast('success', `${label}已发布`); reload(); } })}>发布</Button>
                        ) : null}
                        {a.status === 'published' ? (
                          <Button className="btn-sm btn-ghost" icon={<Archive />}
                            onClick={() => setConfirm({ title: `关闭${label}`, detail: '关闭后学生无法继续提交（逾期提交将一并禁止）。', action: async () => { await api.closeAssignment(a.id); toast('success', `${label}已关闭`); reload(); } })}>关闭</Button>
                        ) : null}
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty-state" style={{ border: 0 }}>
            <GraduationCap />
            <b>还没有{label}</b>
            <span>{canManage ? `创建第一个${label}，配置题目后发布给学生。` : '等待教师发布。'}</span>
            {canManage ? <Button className="btn-primary btn-sm" icon={<Plus />} onClick={onCreate}>新建{label}</Button> : null}
          </div>
        )}
      </Card>
      {confirm ? <ConfirmModal open title={confirm.title} detail={confirm.detail} onCancel={() => setConfirm(null)}
        onConfirm={async () => { try { await confirm.action(); } finally { setConfirm(null); } }} /> : null}
    </div>
  );
}

/* ── 成员列表（移除需确认） ── */

function MemberList({ courseId, members, canManage, toast, reload, setConfirm }: {
  courseId: string; members: CourseMember[]; canManage: boolean;
  toast: ToastFn; reload: () => void; setConfirm: (c: { title: string; detail: string; action: () => void } | null) => void;
}) {
  return (
    <Card>
      <table className="table">
        <thead><tr><th>姓名</th><th>角色</th><th>加入时间</th><th></th></tr></thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.userId}>
              <td>{m.realName || m.userId}</td>
              <td><Badge tone={m.role === 'owner' ? 'ac' : m.role === 'teacher' ? 'wa' : 'gray'}>{m.role === 'owner' ? '授课教师' : m.role === 'teacher' ? '助教' : '学生'}</Badge></td>
              <td className="muted">{m.joinedAt?.slice(0, 10)}</td>
              <td>
                {canManage && m.role !== 'owner' ? (
                  <div className="row-actions">
                    <Button className="btn-sm btn-ghost" icon={<Users />}
                      onClick={() => setConfirm({
                        title: '移除成员', detail: `确定将「${m.realName || m.userId}」移出课程？该学生将无法再访问本课程作业与考试。`,
                        action: async () => { await api.removeCourseMember(courseId, m.userId); toast('success', '已移除'); reload(); },
                      })}>移除</Button>
                  </div>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {members.length === 0 ? <EmptyState title="还没有成员" detail="学生凭加课码加入后可在此管理。" /> : null}
    </Card>
  );
}
