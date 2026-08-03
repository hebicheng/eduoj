import { Archive, BookOpen, Plus, Search, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { Badge, Button, Card, EmptyState, Modal } from '../../shared/ui';
import type { Course, CourseMember, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const STATUS_TONE: Record<string, string> = { draft: 'gray', published: 'ac', archived: 'muted' };

/** 超管：全站课程管理（后端 /api/courses?manageScope=super） */
export function SuperCoursesPage({ user, toast }: { user: User; toast: ToastFn }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState('all');
  const [members, setMembers] = useState<CourseMember[] | null>(null);
  const [membersFor, setMembersFor] = useState<Course | null>(null);

  const load = () => {
    api.listAllCourses().then(setCourses).catch(() => toast('error', '课程加载失败'));
  };
  useEffect(() => { load(); }, [user]);

  const visible = courses.filter((c) => {
    if (status !== 'all' && c.status !== status) return false;
    if (keyword && !(c.name + (c.ownerName ?? '')).includes(keyword.trim())) return false;
    return true;
  });

  const openMembers = async (course: Course) => {
    setMembersFor(course);
    setMembers(null);
    try {
      setMembers(await api.listCourseMembers(course.id));
    } catch {
      toast('error', '成员加载失败');
    }
  };

  return (
    <div>
      <div className="page-head">
        <div className="copy"><h2>全站课程</h2><p>查看与管理全校课程（教师与超管可管理课程域）。</p></div>
      </div>
      <div className="toolbar">
        <div className="segmented">
          {[{ k: 'all', label: '全部' }, { k: 'draft', label: '草稿' }, { k: 'published', label: '已发布' }, { k: 'archived', label: '已归档' }].map((t) => (
            <button key={t.k} className={status === t.k ? 'active' : ''} onClick={() => setStatus(t.k)}>{t.label}</button>
          ))}
        </div>
        <div className="search">
          <Search />
          <input className="input" placeholder="搜索课程名/教师" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
        </div>
      </div>
      <Card>
        <table className="table">
          <thead><tr><th>课程</th><th>教师</th><th>成员</th><th>状态</th><th>加课码</th><th></th></tr></thead>
          <tbody>
            {visible.map((course) => (
              <tr key={course.id}>
                <td><a className="title" href={`/super/courses/${course.id}/edit`}>{course.name}</a></td>
                <td>{course.ownerName || '-'}</td>
                <td className="num">{course.memberCount}</td>
                <td><Badge tone={STATUS_TONE[course.status] ?? 'gray'}>{course.status}</Badge></td>
                <td className="mono muted">{course.joinCode}</td>
                <td>
                  <div className="row-actions">
                    <Button className="btn-icon btn-sm btn-ghost" icon={<Users />}
                      onClick={() => openMembers(course)} title="查看成员" />
                    <Button className="btn-icon btn-sm btn-ghost" icon={<Archive />}
                      onClick={async () => { await api.archiveCourse(course.id); toast('success', '课程已归档'); load(); }}
                      title="归档" />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length ? <EmptyState title="没有匹配的课程" detail="调整筛选条件后再试。" /> : null}
      </Card>

      <Modal title={`成员 · ${membersFor?.name ?? ''}`} open={membersFor != null} onClose={() => setMembersFor(null)}>
        {members == null ? (
          <div className="muted">加载中…</div>
        ) : (
          <div className="import-preview">
            <table><thead><tr><th>姓名</th><th>角色</th><th>加入时间</th></tr></thead>
              <tbody>{members.map((m, i) => (
                <tr key={i}><td>{m.realName || m.userId}</td><td>{m.role}</td><td className="muted">{m.joinedAt?.slice(0, 10)}</td></tr>
              ))}</tbody></table>
          </div>
        )}
      </Modal>
    </div>
  );
}
