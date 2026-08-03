import { ArrowLeft, Check, CircleDashed, Clock, ListChecks, Timer, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../shared/api';
import { Badge, Button, Card, EmptyState } from '../../shared/ui';
import { problemHref } from '../problems/utils/routing';
import type { Assignment, AssignmentProblem, Course, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 学生端：作业/考试详情（题目列表 + 做题入口，参考比赛详情页模式） */
export function AssignmentDetailPage({ user, toast, courseId, assignmentId, mode }: {
  user: User; toast: ToastFn; courseId: string; assignmentId: string; mode: 'homework' | 'exam';
}) {
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [course, setCourse] = useState<Course | null>(null);
  const [problems, setProblems] = useState<AssignmentProblem[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = () => {
    api.getAssignment(assignmentId).then(setAssignment).catch(() => toast('error', '加载失败')).finally(() => setLoaded(true));
    api.listAssignmentProblems(assignmentId).then(setProblems).catch(() => {});
    api.getCourse(courseId).then(setCourse).catch(() => {});
  };
  useEffect(() => { load(); }, [user, assignmentId]);

  if (!loaded) return <EmptyState title="正在加载" detail="正在读取题目列表。" />;
  if (!assignment) return <EmptyState title="作业不存在或未加入课程" detail="请联系课程教师。" />;

  const phase = useMemo(() => {
    const now = Date.now();
    const start = assignment.startsAt ? new Date(assignment.startsAt).getTime() : null;
    const end = assignment.endsAt ? new Date(assignment.endsAt).getTime() : null;
    if (start && now < start) return 'waiting';
    if (end && now > end) return 'ended';
    return 'running';
  }, [assignment]);

  const phaseMeta = {
    waiting: { label: '未开始', tone: 'gray', icon: Clock },
    running: { label: '进行中', tone: 'ac', icon: Timer },
    ended: { label: '已截止', tone: 'muted', icon: X },
  }[phase];

  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <a className="muted t-sm" href={`/course/${courseId}`} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <ArrowLeft size={14} /> {course?.name || '返回课程'}
          </a>
          <div className="flex items-center gap-10" style={{ marginTop: 4 }}>
            <h2 style={{ margin: 0 }}>{assignment.title}</h2>
            <Badge tone="gray">{mode === 'exam' ? '考试' : '作业'}</Badge>
            <Badge tone={phaseMeta.tone}><phaseMeta.icon size={12} /> {phaseMeta.label}</Badge>
          </div>
          <p className="muted t-sm">{fmt(assignment.startsAt)} ~ {fmt(assignment.endsAt)} · {problems.length} 题
            {phase === 'ended' && assignment.allowLate !== false ? ' · 已截止，仍可提交（逾期）' : ''}
            {phase === 'ended' && assignment.allowLate === false ? ' · 已截止，不可提交' : ''}</p>
        </div>
      </div>

      <Card>
        <div className="sec-h"><ListChecks /> 题目</div>
        <table className="table">
          <thead><tr><th style={{ width: 64 }}>题号</th><th>标题</th><th style={{ width: 120 }}></th></tr></thead>
          <tbody>
            {problems.map((p, i) => (
              <tr key={i}>
                <td className="num muted">{p.label}</td>
                <td>{p.title || `题目 ${p.label}`}</td>
                <td>
                  <a className="btn btn-sm btn-ghost" href={problemHref(mode, p.problemId, assignmentId, courseId)}>去解题 →</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {problems.length === 0 ? <EmptyState title="题目尚未开放" detail="教师配置题目后即可开始。" /> : null}
      </Card>
    </div>
  );
}

function fmt(iso?: string) {
  if (!iso) return '-';
  return iso.slice(0, 16).replace('T', ' ');
}
