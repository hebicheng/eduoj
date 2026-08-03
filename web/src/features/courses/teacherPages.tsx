import { Archive, BookOpen, ClipboardCheck, GraduationCap, Plus, Send, Timer, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { Badge, Button, Card, EmptyState, Modal } from '../../shared/ui';
import type { Assignment, Course, CourseMember, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const STATUS_TONE: Record<string, string> = { draft: 'gray', published: 'ac', archived: 'muted', closed: 'gray', graded: 'ac' };

/** 教师：我的课程（列表 + 创建/发布/归档） */
export function TeacherCoursesPage({ user, toast }: { user: User; toast: ToastFn }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private'>('private');

  const load = () => {
    api.listCourses().then(setCourses).catch(() => toast('error', '课程加载失败'));
  };
  useEffect(() => { load(); }, [user]);

  const create = async () => {
    if (!name.trim()) return toast('error', '课程名称不能为空');
    try {
      await api.createCourse({ name: name.trim(), description: description.trim() || undefined, visibility });
      toast('success', '课程已创建');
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
        <table className="table">
          <thead><tr><th>课程</th><th>加课码</th><th>成员</th><th>状态</th><th>可见性</th><th></th></tr></thead>
          <tbody>
            {courses.map((course) => (
              <tr key={course.id}>
                <td><a className="title" href={`/teacher/courses/${course.id}`}>{course.name}</a>
                  <div className="muted t-xs">{course.description || '暂无描述'}</div></td>
                <td className="mono muted">{course.joinCode}</td>
                <td className="num">{course.memberCount}</td>
                <td><Badge tone={STATUS_TONE[course.status] ?? 'gray'}>{course.status}</Badge></td>
                <td><Badge tone={course.visibility === 'public' ? 'ac' : 'gray'}>{course.visibility === 'public' ? '公开加入' : '加课码'}</Badge></td>
                <td>
                  <div className="row-actions">
                    {course.status === 'draft' ? (
                      <Button className="btn-sm btn-ghost" icon={<Send />} onClick={async () => { await api.publishCourse(course.id); toast('success', '课程已发布'); load(); }}>发布</Button>
                    ) : null}
                    {course.status === 'published' ? (
                      <Button className="btn-icon btn-sm btn-ghost" icon={<Archive />} onClick={async () => { await api.archiveCourse(course.id); toast('success', '课程已归档'); load(); }} title="归档" />
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!courses.length ? <EmptyState title="还没有课程" detail="点击右上角「创建课程」开始授课。" /> : null}
      </Card>

      <Modal title="创建课程" open={createOpen} onClose={() => setCreateOpen(false)}>
        <div className="edit-form">
          <div className="form-field"><label>课程名称</label><input className="input" placeholder="如：数据结构与算法" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="form-field"><label>课程描述</label><textarea className="input" rows={3} placeholder="课程简介（可选）" value={description} onChange={(e) => setDescription(e.target.value)} /></div>
          <div className="form-field">
            <label>加入方式</label>
            <div className="segmented">
              <button className={visibility === 'private' ? 'active' : ''} onClick={() => setVisibility('private')}>加课码加入</button>
              <button className={visibility === 'public' ? 'active' : ''} onClick={() => setVisibility('public')}>公开加入</button>
            </div>
          </div>
          <Button className="btn-primary btn-block" icon={<GraduationCap />} onClick={create}>创建课程</Button>
        </div>
      </Modal>
    </div>
  );
}

/** 课程管理页（教师）：概览 / 作业 / 考试 / 成员 */
export function CourseManagePage({ user, toast, courseId }: { user: User; toast: ToastFn; courseId: string }) {
  const [course, setCourse] = useState<Course | null>(null);
  const [tab, setTab] = useState<'overview' | 'homework' | 'exam' | 'members'>('overview');
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [members, setMembers] = useState<CourseMember[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [aType, setAType] = useState<'homework' | 'exam'>('homework');
  const [aTitle, setATitle] = useState('');
  const [aStart, setAStart] = useState('');
  const [aEnd, setAEnd] = useState('');

  const load = () => {
    api.getCourse(courseId).then(setCourse).catch(() => toast('error', '课程加载失败'));
    api.listAssignments(courseId).then(setAssignments).catch(() => {});
    api.listCourseMembers(courseId).then(setMembers).catch(() => {});
  };
  useEffect(() => { load(); }, [user, courseId]);

  const createAssignment = async () => {
    if (!aTitle.trim()) return toast('error', '标题不能为空');
    try {
      await api.createAssignment(courseId, {
        type: aType,
        title: aTitle.trim(),
        startsAt: aStart ? new Date(aStart).toISOString() : undefined,
        endsAt: aEnd ? new Date(aEnd).toISOString() : undefined,
      });
      toast('success', aType === 'homework' ? '作业已创建' : '考试已创建');
      setCreateOpen(false); setATitle('');
      load();
    } catch { toast('error', '创建失败'); }
  };

  if (!course) return <div className="muted" style={{ padding: 40 }}>加载中…</div>;

  const homeworkList = assignments.filter((a) => a.type === 'homework');
  const examList = assignments.filter((a) => a.type === 'exam');
  const canManage = course.myRole === 'owner' || course.myRole === 'teacher';

  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <h2>{course.name}</h2>
          <p>{course.description || '暂无描述'} <span className="mono muted">加课码：{course.joinCode}</span> · {course.memberCount} 人</p>
        </div>
        {canManage ? (
          <Button className="btn-primary btn-sm" icon={<Plus />} onClick={() => setCreateOpen(true)}>新建{tab === 'exam' ? '考试' : '作业'}</Button>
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
        <div className="metric-grid">
          <div className="metric"><div className="label"><ClipboardCheck />作业</div><div className="value">{homeworkList.length}</div></div>
          <div className="metric"><div className="label"><Timer />考试</div><div className="value">{examList.length}</div></div>
          <div className="metric"><div className="label"><Users />成员</div><div className="value">{members.length}</div></div>
          <div className="metric"><div className="label"><BookOpen />状态</div><div className="value" style={{ fontSize: 15 }}>{course.status}</div></div>
        </div>
      ) : null}

      {tab === 'homework' || tab === 'exam' ? (
        <Card>
          <table className="table">
            <thead><tr><th>标题</th><th>时间窗</th><th>题数</th><th>状态</th><th></th></tr></thead>
            <tbody>
              {(tab === 'homework' ? homeworkList : examList).map((a) => (
                <tr key={a.id}>
                  <td><a className="title" href={`/teacher/courses/${courseId}/assignments/${a.id}`}>{a.title}</a></td>
                  <td className="muted t-sm">{a.startsAt ? a.startsAt.slice(0, 16).replace('T', ' ') : '-'} ~ {a.endsAt ? a.endsAt.slice(0, 16).replace('T', ' ') : '-'}</td>
                  <td className="num">{a.problemCount}</td>
                  <td><Badge tone={STATUS_TONE[a.status] ?? 'gray'}>{a.status}</Badge></td>
                  <td>
                    <div className="row-actions">
                      {canManage && a.status === 'draft' ? (
                        <Button className="btn-sm btn-ghost" icon={<Send />}
                          onClick={async () => { await api.publishAssignment(a.id); toast('success', '已发布'); load(); }}>发布</Button>
                      ) : null}
                      {canManage && a.status === 'published' ? (
                        <Button className="btn-sm btn-ghost" icon={<Archive />}
                          onClick={async () => { await api.closeAssignment(a.id); toast('success', '已关闭'); load(); }}>关闭</Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {(tab === 'homework' ? homeworkList : examList).length === 0 ? <EmptyState title="暂无内容" detail="点击右上角新建。" /> : null}
        </Card>
      ) : null}

      {tab === 'members' ? (
        <Card>
          <table className="table">
            <thead><tr><th>姓名</th><th>角色</th><th>加入时间</th><th></th></tr></thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.userId}>
                  <td>{m.realName || m.userId}</td>
                  <td><Badge tone={m.role === 'owner' ? 'ac' : m.role === 'teacher' ? 'wa' : 'gray'}>{m.role}</Badge></td>
                  <td className="muted">{m.joinedAt?.slice(0, 10)}</td>
                  <td>
                    {canManage && m.role !== 'owner' ? (
                      <div className="row-actions">
                        <Button className="btn-sm btn-ghost" icon={<Users />}
                          onClick={async () => { await api.removeCourseMember(courseId, m.userId); toast('success', '已移除'); load(); }}>移除</Button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {members.length === 0 ? <EmptyState title="还没有成员" detail="学生凭加课码加入后可在此管理。" /> : null}
        </Card>
      ) : null}

      <Modal title={`新建${aType === 'exam' ? '考试' : '作业'}`} open={createOpen} onClose={() => setCreateOpen(false)}>
        <div className="edit-form">
          <div className="form-2col">
            <div className="form-field"><label>类型</label>
              <div className="segmented">
                <button className={aType === 'homework' ? 'active' : ''} onClick={() => setAType('homework')}>作业</button>
                <button className={aType === 'exam' ? 'active' : ''} onClick={() => setAType('exam')}>考试</button>
              </div>
            </div>
            <div className="form-field"><label>标题</label><input className="input" placeholder="如：第 3 章练习" value={aTitle} onChange={(e) => setATitle(e.target.value)} /></div>
          </div>
          <div className="form-2col">
            <div className="form-field"><label>开始时间</label><input className="input" type="datetime-local" value={aStart} onChange={(e) => setAStart(e.target.value)} /></div>
            <div className="form-field"><label>截止时间</label><input className="input" type="datetime-local" value={aEnd} onChange={(e) => setAEnd(e.target.value)} /></div>
          </div>
          <Button className="btn-primary btn-block" icon={<Plus />} onClick={createAssignment}>创建</Button>
        </div>
      </Modal>
    </div>
  );
}
