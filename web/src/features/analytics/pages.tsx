import {
  Archive,
  BarChart3,
  Bell,
  BookOpen,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Code,
  Copy,
  Database,
  Download,
  Eye,
  FileDown,
  FileText,
  FilePlus2,
  Flag,
  Gauge,
  GitCompare,
  GraduationCap,
  HardDrive,
  ListChecks,
  Mail,
  Megaphone,
  MoreHorizontal,
  SquarePen,
  Play,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ScrollText,
  Search,
  Send,
  Server,
  Settings,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
  Trophy,
  Upload,
  UserCog,
  UserPlus,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../shared/api';
import { Badge, Button, Card, CardHeader, diffName, EmptyState, Modal, StatusLine } from '../../shared/ui';
import { canManageContest, canManageProblem } from '../../shared/auth';
import type { Contest, Course, Homework, Problem, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

function Metric({ icon, label, value, suffix = '' }: { icon: React.ReactNode; label: string; value: number; suffix?: string }) {
  return <div className="metric"><div className="label">{icon}{label}</div><div className="value">{value}{suffix}</div></div>;
}

export function TeacherDashboard({ user, toast }: { user: User; toast: ToastFn }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [homeworks, setHomeworks] = useState<Homework[]>([]);
  const [period, setPeriod] = useState<'week' | 'month' | 'term'>('month');
  const [courseId, setCourseId] = useState('');
  const [focusOpen, setFocusOpen] = useState(false);
  useEffect(() => { api.listCourses().then(setCourses); api.listHomeworks('teaching').then(setHomeworks); }, [user]);
  useEffect(() => { if (!courseId && courses[0]) setCourseId(courses[0].id); }, [courses, courseId]);
  const course = courses.find((item) => item.id === courseId) || courses[0];
  const periodFactor = period === 'week' ? 1 : period === 'month' ? 2 : 3;
  const focusStudents = ['周启航', '吴雨桐', '赵一鸣', '孙小萌', '郑新宇', '刘晨曦'];
  return (
    <div className="grid">
      <div className="page-head">
        <div className="copy"><h2>教学看板</h2><p>查看自己课程的完成率、知识点掌握和待关注学生。</p></div>
        <select className="select" style={{ maxWidth: 180 }} value={courseId} onChange={(event) => setCourseId(event.target.value)}>{courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <div className="segmented">{[['week', '本周'], ['month', '本月'], ['term', '本学期']].map(([key, label]) => <button key={key} className={period === key ? 'active' : ''} onClick={() => setPeriod(key as typeof period)}>{label}</button>)}</div>
        <Button className="btn-ghost btn-sm" icon={<Upload />} onClick={() => toast('success', '教学报告已生成')}>导出报告</Button>
      </div>
      <div className="metric-grid">
        <Metric icon={<Users />} label="班级人数" value={course?.studentIds.length || 0} />
        <Metric icon={<Gauge />} label="活跃学生" value={Math.min((course?.studentIds.length || 0) * periodFactor + 28, 96)} />
        <Metric icon={<BarChart3 />} label="平均完成率" value={period === 'week' ? 68 : period === 'month' ? 78 : 84} suffix="%" />
        <Metric icon={<ClipboardCheck />} label="待批改" value={period === 'week' ? 8 : period === 'month' ? 12 : 23} />
      </div>
      <div className="split">
        <Card><CardHeader title="知识点掌握热力图" icon={<Gauge style={{ color: 'var(--brand)' }} />} /><div className="card-bd"><div className="heat-grid">{Array.from({ length: 64 }).map((_, i) => <span key={i} className={`heat-cell lv${(i % 4) + 1}`} />)}</div></div></Card>
        <Card><CardHeader title="待关注学生" icon={<ShieldAlert style={{ color: 'var(--wa)' }} />} action={<button className="filter-pill" onClick={() => setFocusOpen(true)}>查看全部 6 人</button>} /><table className="table"><tbody>{focusStudents.slice(0, 3).map((name, i) => <tr key={name}><td>{name}</td><td><Badge tone={i === 0 ? 'wa' : 'tle'}>{i === 0 ? '连续未交' : '完成率偏低'}</Badge></td><td className="num">{52 + i * 8}%</td></tr>)}</tbody></table></Card>
      </div>
      <div className="split">
        <Card><CardHeader title="题目正确率" icon={<BarChart3 style={{ color: 'var(--brand)' }} />} /><div className="card-bd"><div className="chart-placeholder">正确率柱状图预留</div></div></Card>
        <Card className="card-pad">
          <b>近期任务</b>
          <div className="grid mt-12">
            {homeworks.slice(0, 3).map((homework) => <div className="work-item" key={homework.id}><div><b>{homework.title}</b><p className="muted">已提交 {homework.submittedCount}/{homework.totalStudents}</p></div><a className="btn btn-sm btn-soft" href="/teacher/homework">批改</a></div>)}
          </div>
          <a className="btn btn-soft btn-block mt-16" href="/teacher/homework"><ClipboardCheck />前往批改 (12)</a>
        </Card>
      </div>
      <Modal title="待关注学生" open={focusOpen} onClose={() => setFocusOpen(false)} wide>
        <table className="table">
          <thead><tr><th>学生</th><th>风险原因</th><th>完成率</th><th>最近登录</th><th></th></tr></thead>
          <tbody>{focusStudents.map((name, i) => <tr key={name}><td><b>{name}</b><div className="muted">计算机2301</div></td><td><Badge tone={i % 2 === 0 ? 'wa' : 'tle'}>{i % 2 === 0 ? '连续未交' : '完成率偏低'}</Badge></td><td>{52 + i * 6}%</td><td>{i + 1} 天前</td><td className="num"><Button className="btn-sm btn-ghost" icon={<Bell />} onClick={() => toast('success', `已提醒 ${name}`)}>提醒</Button></td></tr>)}</tbody>
        </table>
      </Modal>
    </div>
  );
}

export function SuperAnalyticsPage({ toast }: { toast: ToastFn }) {
  return (
    <div className="grid">
      <div className="page-head"><div className="copy"><h2>教学监督</h2><p>全校教学完成率、知识点掌握和异常班级跟踪。</p></div><Button className="btn-ghost btn-sm" icon={<Download />} onClick={() => toast('success', '学情报告已导出')}>导出学情报告</Button><Button className="btn-primary btn-sm" icon={<FilePlus2 />} onClick={() => toast('success', '督导任务已创建')}>新建督导任务</Button></div>
      <div className="toolbar"><div className="segmented"><button className="active">全校</button><button>学院</button><button>课程</button><button>班级</button></div><select className="select" style={{ maxWidth: 170 }}><option>2026 春</option></select><div className="segmented"><button>本周</button><button className="active">本月</button><button>本学期</button><button>自定义</button></div></div>
      <div className="metric-grid"><Metric icon={<Users />} label="活跃学生" value={8240} /><Metric icon={<BookOpen />} label="活跃课程" value={64} /><Metric icon={<ClipboardCheck />} label="作业完成率" value={82} suffix="%" /><Metric icon={<TriangleAlert />} label="风险班级" value={6} /></div>
      <div className="split"><Card><CardHeader title="学院知识点热力图" icon={<Gauge style={{ color: 'var(--brand)' }} />} /><div className="card-bd"><div className="heat-grid">{Array.from({ length: 80 }).map((_, i) => <span key={i} className={`heat-cell lv${(i % 4) + 1}`} />)}</div></div></Card><Card><CardHeader title="教师工作量概览" action={<button className="filter-pill">查看全部教师</button>} /><div className="card-bd grid">{['王建国', '李教务', '赵海'].map((name, i) => <div className="work-item" key={name}><div><b>{name}</b><p className="muted">课程 {2 + i} 门 · 作业 {8 + i * 2} 次</p></div><Button className="btn-sm btn-ghost" icon={<Eye />}>查看详情</Button></div>)}</div></Card></div>
    </div>
  );
}
