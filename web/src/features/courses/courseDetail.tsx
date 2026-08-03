import { ClipboardCheck, GraduationCap, KeyRound, Plus, Timer, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { Badge, Button, Card, EmptyState } from '../../shared/ui';
import type { Assignment, Course, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const STATUS_TONE: Record<string, string> = {
  draft: 'gray', published: 'ac', closed: 'gray', graded: 'ac', archived: 'muted',
};

/** 学生端：课程详情（作业/考试列表，成员可见） */
export function CourseDetailPage({ user, toast, courseId }: { user: User; toast: ToastFn; courseId: string }) {
  const [course, setCourse] = useState<Course | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [joined, setJoined] = useState(false);
  const [code, setCode] = useState('');
  const [notFound, setNotFound] = useState(false);

  const load = () => {
    api.getCourse(courseId).then((c) => {
      setCourse(c);
      setJoined(c.myRole != null);
      if (c.myRole == null) {
        setAssignments([]);
        return;
      }
      api.listAssignments(courseId).then(setAssignments).catch(() => {});
    }).catch(() => setNotFound(true));
  };
  useEffect(() => { load(); }, [user, courseId]);

  if (notFound) {
    return <EmptyState title="课程不存在或未加入" detail="请联系课程教师获取加课码。" />;
  }
  if (!course) return <div className="muted" style={{ padding: 40 }}>加载中…</div>;

  const join = async () => {
    if (!code.trim()) return toast('error', '请输入加课码');
    try {
      await api.joinCourse(courseId, code.trim().toUpperCase());
      toast('success', '已加入课程');
      load();
    } catch {
      toast('error', '加课码不正确');
    }
  };

  const homeworkList = assignments.filter((a) => a.type === 'homework');
  const examList = assignments.filter((a) => a.type === 'exam');

  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <h2>{course.name}</h2>
          <p>{course.description || '暂无描述'} · {course.ownerName || '教师'} · {course.memberCount} 人</p>
        </div>
        {!joined ? (
          course.visibility === 'public' ? (
            <Button className="btn-primary btn-sm" icon={<Plus />}
              onClick={async () => { await api.joinCourse(courseId); toast('success', '已加入课程'); load(); }}>
              加入课程
            </Button>
          ) : (
            <div className="flex gap-6" style={{ alignItems: 'center' }}>
              <input className="input" style={{ width: 130 }} placeholder="加课码" value={code} onChange={(e) => setCode(e.target.value)} />
              <Button className="btn-primary btn-sm" icon={<KeyRound />} onClick={join}>加入</Button>
            </div>
          )
        ) : null}
      </div>

      {joined ? (
        <div className="flex col gap-16">
          <Card>
            <div className="sec-h"><ClipboardCheck /> 作业</div>
            <table className="table">
              <thead><tr><th>标题</th><th>时间窗</th><th>题数</th><th>状态</th></tr></thead>
              <tbody>
                {homeworkList.map((a) => (
                  <tr key={a.id}>
                    <td className="title">{a.title}</td>
                    <td className="muted t-sm">{fmt(a.startsAt)} ~ {fmt(a.endsAt)}</td>
                    <td className="num">{a.problemCount}</td>
                    <td><Badge tone={STATUS_TONE[a.status] ?? 'gray'}>{a.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {homeworkList.length === 0 ? <div className="muted t-sm" style={{ padding: '10px 14px' }}>暂无作业</div> : null}
          </Card>
          <Card>
            <div className="sec-h"><Timer /> 考试</div>
            <table className="table">
              <thead><tr><th>标题</th><th>时间窗</th><th>题数</th><th>状态</th></tr></thead>
              <tbody>
                {examList.map((a) => (
                  <tr key={a.id}>
                    <td className="title">{a.title}</td>
                    <td className="muted t-sm">{fmt(a.startsAt)} ~ {fmt(a.endsAt)}</td>
                    <td className="num">{a.problemCount}</td>
                    <td><Badge tone={STATUS_TONE[a.status] ?? 'gray'}>{a.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {examList.length === 0 ? <div className="muted t-sm" style={{ padding: '10px 14px' }}>暂无考试</div> : null}
          </Card>
        </div>
      ) : (
        <EmptyState title="加入课程后可见作业与考试" detail={course.visibility === 'public' ? '点击右上角「加入课程」' : '输入加课码加入课程'} />
      )}
    </div>
  );
}

function fmt(iso?: string) {
  if (!iso) return '-';
  return iso.slice(0, 16).replace('T', ' ');
}
