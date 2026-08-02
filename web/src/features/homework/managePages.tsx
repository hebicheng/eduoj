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

function formatDate(value: string) { return new Date(value).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); }

export function TeacherHomeworkPage({ user, toast }: { user: User; toast: ToastFn }) {
  const [tab, setTab] = useState<'list' | 'grade' | 'plagiarism'>('list');
  const [homeworks, setHomeworks] = useState<Homework[]>([]);
  const [students, setStudents] = useState<User[]>([]);
  const [code, setCode] = useState<string>('');
  const refresh = () => api.listHomeworks('teaching').then(setHomeworks);
  useEffect(() => { refresh(); api.listUsers('course', 'c-ds').then(setStudents); }, [user]);
  return (
    <div>
      <div className="page-head"><div className="copy"><h2>作业与批改</h2><p>布置作业、批改提交、查看代码查重结果。</p></div><Button className="btn-ghost" icon={<Download />} onClick={() => toast('success', '成绩单已导出')}>导出成绩单</Button></div>
      <div className="tabs mb-16">{[['list', '作业列表'], ['grade', '批改矩阵'], ['plagiarism', '代码查重']].map(([key, label]) => <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key as typeof tab)}>{label}</button>)}</div>
      {tab === 'list' ? <HomeworkList user={user} homeworks={homeworks} refresh={refresh} toast={toast} /> : null}
      {tab === 'grade' ? <GradeMatrix user={user} students={students} setCode={setCode} toast={toast} /> : null}
      {tab === 'plagiarism' ? <PlagiarismPanel toast={toast} /> : null}
      {code ? <Card className="card-pad mt-16"><div className="flex items-center gap-10"><Code /><b>学生代码</b><div className="sp" /><Button className="btn-icon btn-sm btn-ghost" icon={<X />} onClick={() => setCode('')} /></div><pre className="sample mt-12">{code}</pre></Card> : null}
    </div>
  );
}

function HomeworkList({ user, homeworks, refresh, toast }: { user: User; homeworks: Homework[]; refresh: () => void; toast: ToastFn }) {
  return (
    <div className="split">
      <Card>
        <div className="card-hd">
          <h3>作业列表</h3><div className="sp" />
          <Button className="btn-primary btn-sm" icon={<Plus />} onClick={async () => { await api.createHomework({ courseId: 'c-ds', title: '第 8 次作业 · 图的遍历与最短路径' }); toast('success', '作业草稿已创建'); refresh(); }}>布置新作业</Button>
        </div>
        <table className="table"><thead><tr><th>作业</th><th>状态</th><th>提交</th><th></th></tr></thead><tbody>{homeworks.map((homework) => <tr key={homework.id}><td><b>{homework.title}</b><div className="muted">截止 {formatDate(homework.deadlineAt)}</div></td><td><Badge tone={homework.status === 'graded' ? 'ac' : 'brand'}>{homework.status}</Badge></td><td>{homework.submittedCount}/{homework.totalStudents}</td><td><div className="row-actions"><Button className="btn-sm btn-soft" icon={<CheckCheck />} onClick={() => toast('info', '已切换到批改矩阵')}>批改</Button><Button className="btn-icon btn-sm btn-ghost" icon={<BarChart3 />} /><Button className="btn-icon btn-sm btn-ghost" icon={<SquarePen />} /></div></td></tr>)}</tbody></table>
      </Card>
      <Card className="card-pad">
        <h3>快速布置</h3>
        <div className="field mt-12"><label>作业标题</label><input className="input" defaultValue="第 8 次作业 · 图的遍历与最短路径" /></div>
        <div className="field"><label>发布班级</label><select className="select"><option>数据结构 · 计算机2301</option></select></div>
        <div className="field"><label>题目</label><div className="work-item"><span>P1427 网络流最大流</span><span className="score-in">40 分</span></div><Button className="btn-soft btn-sm btn-block mt-8" icon={<Plus />}>从题库添加题目</Button></div>
        <div className="grid grid-2"><div className="field"><label>开始时间</label><input className="input" type="datetime-local" defaultValue="2026-07-01T08:00" /></div><div className="field"><label>截止时间</label><input className="input" type="datetime-local" defaultValue="2026-07-14T23:59" /></div></div>
        <div className="hero-actions"><Button className="btn-ghost grow" icon={<Save />} onClick={() => toast('success', '草稿已保存')}>存为草稿</Button><Button className="btn-primary grow" icon={<Send />} onClick={() => toast('success', '作业已发布')}>发布作业</Button></div>
      </Card>
    </div>
  );
}

function GradeMatrix({ user, students, setCode, toast }: { user: User; students: User[]; setCode: (code: string) => void; toast: ToastFn }) {
  return (
    <Card>
      <div className="card-hd"><h3>批改矩阵</h3><div className="sp" /><button className="filter-pill"><Users />全部学生</button><button className="filter-pill"><Bell />仅看未交</button></div>
      <table className="table"><thead><tr><th>学生</th><th>P1001</th><th>P1208</th><th>P1427</th><th>操作</th></tr></thead><tbody>{students.map((student, i) => <tr key={student.id}><td>{student.realName}<div className="muted">{student.studentNo}</div></td><td><input className="input score-input" defaultValue={i === 2 ? '0' : '100'} /></td><td><input className="input score-input" defaultValue={i === 1 ? '90' : '80'} /></td><td><input className="input score-input" defaultValue={i === 2 ? '30' : '70'} /></td><td>{i === 2 ? <Button className="btn-sm btn-ghost" icon={<Bell />} onClick={() => toast('success', `已提醒 ${student.realName}`)}>提醒</Button> : <Button className="btn-sm btn-ghost" icon={<Code />} onClick={async () => setCode(await api.getSubmissionCode('s3'))}>查看代码</Button>}</td></tr>)}</tbody></table>
    </Card>
  );
}

function PlagiarismPanel({ toast }: { toast: ToastFn }) {
  return (
    <div className="split">
      <Card>
        <div className="card-hd"><h3>查重报告</h3><div className="sp" /><button className="filter-pill active"><TriangleAlert />仅高风险</button><Button className="btn-sm btn-ghost" icon={<RefreshCw />} onClick={() => toast('success', '查重任务已重新提交')}>重新检测</Button></div>
        <table className="table"><thead><tr><th>学生 A</th><th>学生 B</th><th>相似度</th><th>状态</th><th></th></tr></thead><tbody>{[['陈思远', '周启航', 92], ['林可欣', '吴雨桐', 78]].map((row, i) => <tr key={String(row[0])}><td>{row[0]}</td><td>{row[1]}</td><td><Badge tone={Number(row[2]) > 85 ? 'wa' : 'tle'}>{row[2]}%</Badge></td><td>{i === 0 ? '待处理' : '观察'}</td><td><Button className={Number(row[2]) > 85 ? 'btn-sm btn-danger' : 'btn-sm btn-ghost'} icon={<GitCompare />} onClick={() => toast('info', '已打开代码对比')}>对比</Button></td></tr>)}</tbody></table>
      </Card>
      <Card className="card-pad">
        <div className="flex items-center gap-10"><GitCompare style={{ color: 'var(--brand)' }} /><b>相似片段</b><div className="sp" /><Badge tone="wa">相似度 92%</Badge></div>
        <pre className="sample mt-12">for(int i=1;i&lt;=n;i++)&#123; d[i]=min(d[i], d[u]+w); &#125;</pre>
        <div className="hero-actions"><Button className="btn-ghost" icon={<X />} onClick={() => toast('success', '已标记为误报')}>标记为误报</Button><Button className="btn-danger" icon={<Flag />} onClick={() => toast('success', '已记录违规')}>记录违规</Button></div>
      </Card>
    </div>
  );
}
