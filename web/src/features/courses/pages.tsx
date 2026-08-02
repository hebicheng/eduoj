import {
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  GraduationCap,
  ListChecks,
  NotebookPen,
  Play,
  Search,
  Tag,
  Trophy,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../shared/api';
import { navigate } from '../../shared/lib/router';
import { Badge, Button, Card, CardHeader, EmptyState } from '../../shared/ui';
import type { Course, Homework, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

function formatRelative(iso: string) {
  const now = new Date('2026-07-06T10:00:00+08:00');
  const then = new Date(iso);
  const diffMin = Math.round((now.getTime() - then.getTime()) / 60000);
  if (diffMin < 60) return `${diffMin || 1} 分钟前`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  return then.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
}

function Greeting({ user, courseCount }: { user: User; courseCount: number }) {
  const hour = 10;
  const greet = hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好';
  return (
    <div className="hero-panel">
      <div className="copy">
        <Badge tone="info"><GraduationCap />本学期</Badge>
        <h2>{greet}，{user.realName}</h2>
        <p>你已加入 {courseCount} 门课程，继续保持节奏，把每天的小进步积累成能力。</p>
        <div className="hero-actions">
          <Button className="btn-primary" icon={<Play />} onClick={() => { navigate('/courses'); }}>继续学习</Button>
          <Button className="btn-ghost" icon={<Search />}>搜索课程</Button>
        </div>
      </div>
      <div className="metric" style={{ minWidth: 160 }}>
        <div className="label"><Trophy />综合表现</div>
        <div className="value">A</div>
        <p className="muted t-sm mt-8">班级前 15%</p>
      </div>
    </div>
  );
}

function CourseCard({ course, homeworks, onClick }: { course: Course; homeworks: Homework[]; onClick: () => void }) {
  const courseHomeworks = homeworks.filter((hw) => hw.courseId === course.id);
  const pendingCount = courseHomeworks.filter((hw) => hw.status === 'published' || hw.status === 'submitting').length;
  const totalCount = courseHomeworks.length;
  return (
    <button className="course-card" onClick={onClick}>
      <div className="head" />
      <div className="body">
        <div className="top-row">
          <Badge tone="info">{course.term}</Badge>
          {course.status === 'active' ? <Badge tone="info">进行中</Badge> : <Badge tone="info">未开课</Badge>}
        </div>
        <h3>{course.name}</h3>
        <p className="muted mono">{course.code}</p>
        <div className="progress-row">
          <div className="progress"><i style={{ width: `${course.progress}%` }} /></div>
          <span className="t-sm tabnum">{course.progress}%</span>
        </div>
        <div className="meta">
          <span className="muted t-sm"><Users />{course.studentIds.length} 人</span>
          <span className="t-sm">作业 {totalCount}</span>
        </div>
        <div className="foot-row">
          <div className="score"><Award />{course.score > 0 ? `${course.score} 分` : '暂无'}</div>
          {pendingCount > 0 ? <Badge tone="info"><Clock />{pendingCount} 待交</Badge> : <Badge tone="info"><CheckCircle2 />已完成</Badge>}
        </div>
      </div>
    </button>
  );
}

export function CourseListPage({ user, toast }: { user: User; toast: ToastFn }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [homeworks, setHomeworks] = useState<Homework[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.listCourses('my'),
      api.listHomeworks('my'),
    ]).then(([c, h]) => {
      setCourses(c.filter((item) => item.status === 'active' || item.studentIds.includes(user.id)));
      setHomeworks(h);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, [user]);

  const stats = useMemo(() => {
    const activeCourses = courses.filter((c) => c.status === 'active');
    const avgScore = activeCourses.length
      ? Math.round(activeCourses.reduce((sum, c) => sum + c.score, 0) / activeCourses.length)
      : 0;
    const avgProgress = activeCourses.length
      ? Math.round(activeCourses.reduce((sum, c) => sum + c.progress, 0) / activeCourses.length)
      : 0;
    const pendingHomeworks = homeworks.filter((hw) => hw.status === 'published' || hw.status === 'submitting').length;
    return { count: activeCourses.length, avgScore, avgProgress, pendingHomeworks };
  }, [courses, homeworks]);

  if (loading) return <EmptyState title="正在加载课程" detail="请稍候。" />;
  if (!courses.length) return <EmptyState title="暂无课程" detail="你可以通过课程码或教师导入加入课程。" />;

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>我的课程</h2>
          <p>已加入 {stats.count} 门课程 · 平均进度 {stats.avgProgress}% · 平均分 {stats.avgScore}</p>
        </div>
        <div className="sp" />
        <Button className="btn-ghost btn-sm" icon={<Search />} onClick={() => toast('info', '搜索课程功能开发中')}>搜索课程</Button>
        <Button className="btn-primary btn-sm" icon={<Tag />} onClick={() => toast('info', '选课码功能开发中')}>通过码加入</Button>
      </div>

      <Greeting user={user} courseCount={stats.count} />

      <div className="metric-grid mt-16">
        <div className="metric">
          <div className="label"><BookOpen />已加入</div>
          <div className="value">{stats.count}</div>
          <p className="muted t-sm mt-8">门课程</p>
        </div>
        <div className="metric">
          <div className="label"><Award />平均分</div>
          <div className="value">{stats.avgScore}</div>
          <p className="muted t-sm mt-8">综合表现</p>
        </div>
        <div className="metric">
          <div className="label"><BarChart3 />平均进度</div>
          <div className="value">{stats.avgProgress}%</div>
          <p className="muted t-sm mt-8">章节完成度</p>
        </div>
        <div className="metric">
          <div className="label"><NotebookPen />待交作业</div>
          <div className="value">{stats.pendingHomeworks}</div>
          <p className="muted t-sm mt-8">需尽快完成</p>
        </div>
      </div>

      <div className="mt-16">
        <Card>
          <CardHeader title="我的课程" icon={<GraduationCap style={{ color: 'var(--brand)' }} />} action={<span className="muted t-sm">{courses.length} 门</span>} />
          <div className="card-bd">
            <div className="course-grid">
              {courses.map((course) => (
                <CourseCard
                  key={course.id}
                  course={course}
                  homeworks={homeworks}
                  onClick={() => { navigate(`/courses/${course.id}`); }}
                />
              ))}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
