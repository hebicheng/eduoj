import { Archive, GraduationCap, Plus, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { navigate } from '../../shared/lib/router';
import { Badge, Button, Card, ConfirmDialog, EmptyState } from '../../shared/ui';
import type { Course, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const STATUS_META: Record<string, { label: string; tone: string }> = {
  draft: { label: '草稿', tone: 'gray' },
  published: { label: '已发布', tone: 'ac' },
  archived: { label: '已归档', tone: 'muted' },
  closed: { label: '已关闭', tone: 'gray' },
  graded: { label: '已发布成绩', tone: 'ac' },
};

/** 教师：我的课程（列表 + 创建走编辑页 + 发布/归档） */
export function TeacherCoursesPage({ user, toast }: { user: User; toast: ToastFn }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [confirm, setConfirm] = useState<{ title: string; detail: string; action: () => void } | null>(null);

  const load = () => {
    api.listCourses().then(setCourses).catch(() => toast('error', '课程加载失败'));
  };
  useEffect(() => { load(); }, [user]);

  return (
    <div>
      <div className="page-head">
        <div className="copy"><h2>我的课程</h2><p>创建与维护课程，布置作业与考试。</p></div>
        <Button className="btn-primary btn-sm" icon={<Plus />} onClick={() => navigate('/teacher/courses/new')}>创建课程</Button>
      </div>
      <Card>
        {courses.length ? (
          <table className="table">
            <thead><tr><th>课程</th><th>加课码</th><th>成员</th><th>状态</th><th>可见性</th><th /></tr></thead>
            <tbody>
              {courses.map((course) => (
                <tr key={course.id}>
                  <td><a className="title" href={`/teacher/courses/${course.id}/edit`}>{course.name}</a>
                    <div className="muted t-xs">{course.description || '暂无描述'}</div></td>
                  <td className="mono muted">{course.joinCode}</td>
                  <td className="num">{course.memberCount}</td>
                  <td><Badge tone={STATUS_META[course.status]?.tone ?? 'gray'}>{STATUS_META[course.status]?.label ?? course.status}</Badge></td>
                  <td><Badge tone={course.visibility === 'public' ? 'ac' : 'gray'}>{course.visibility === 'public' ? '公开加入' : '加课码'}</Badge></td>
                  <td>
                    <div className="row-actions">
                      <a className="btn btn-sm btn-ghost" href={`/teacher/courses/${course.id}/edit`}>管理</a>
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
          <div className="empty-state" style={{ border: 0 }}>
            <GraduationCap />
            <b>还没有课程</b>
            <span>点击右上角「创建课程」开始授课。</span>
            <Button className="btn-primary btn-sm" icon={<Plus />} onClick={() => navigate('/teacher/courses/new')}>创建课程</Button>
          </div>
        )}
      </Card>

      {confirm ? (
        <ConfirmDialog open title={confirm.title} detail={confirm.detail} onCancel={() => setConfirm(null)}
          onConfirm={async () => { try { await confirm.action(); } finally { setConfirm(null); } }} />
      ) : null}
    </div>
  );
}
