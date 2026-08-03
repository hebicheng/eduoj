import { GraduationCap, KeyRound, Plus, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { Badge, Button, Card, EmptyState, Modal } from '../../shared/ui';
import type { Course, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const STATUS_TONE: Record<string, string> = { draft: 'gray', published: 'ac', archived: 'muted' };

/** 学生端：我的课程（加入课程入口） */
export function CourseListPage({ user, toast }: { user: User; toast: ToastFn }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [joinOpen, setJoinOpen] = useState(false);
  const [code, setCode] = useState('');

  const load = () => {
    api.listCourses().then(setCourses).catch(() => toast('error', '课程加载失败'));
  };
  useEffect(() => { load(); }, [user]);

  const join = async () => {
    if (!code.trim()) return toast('error', '请输入加课码');
    try {
      const course = await api.joinCourseByCode(code.trim().toUpperCase());
      toast('success', `已加入「${course.name}」`);
      setJoinOpen(false); setCode('');
      load();
    } catch (e) {
      toast('error', e instanceof Error && e.message ? e.message : '加课码无效');
    }
  };

  return (
    <div>
      <div className="page-head">
        <div className="copy"><h2>我的课程</h2><p>加入课程后即可参与作业与考试。</p></div>
        <Button className="btn-primary btn-sm" icon={<KeyRound />} onClick={() => setJoinOpen(true)}>加入课程</Button>
      </div>
      <div className="grid">
        {courses.map((course) => (
          <a key={course.id} className="card course-card" href={`/course/${course.id}`} style={{ textDecoration: 'none', color: 'inherit' }}>
            <Card>
              <div className="flex items-center gap-10" style={{ marginBottom: 10 }}>
                <span className="avatar sm" style={{ background: 'var(--brand-soft)' }}>
                  <GraduationCap size={16} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b>{course.name}</b>
                  <div className="muted t-xs">{course.ownerName || '教师'}</div>
                </div>
                <Badge tone={STATUS_TONE[course.status] ?? 'gray'}>{course.status === 'published' ? '进行中' : course.status}</Badge>
              </div>
              <div className="muted t-sm" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Users size={14} /> {course.memberCount} 人
              </div>
            </Card>
          </a>
        ))}
      </div>
      {!courses.length ? (
        <EmptyState title="还没有加入课程" detail="点击右上角「加入课程」，输入老师提供的加课码。" />
      ) : null}

      <Modal title="加入课程" open={joinOpen} onClose={() => setJoinOpen(false)}>
        <div className="edit-form">
          <p className="t-sm muted">输入老师提供的加课码即可加入课程（公开课程也可在详情页直接加入）。</p>
          <div className="form-field"><label>加课码</label><input className="input mono" placeholder="如 AB12CD" value={code} onChange={(e) => setCode(e.target.value)} /></div>
          <Button className="btn-primary btn-block" icon={<Plus />} onClick={join}>加入课程</Button>
        </div>
      </Modal>
    </div>
  );
}
