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

export function SuperCoursesPage({ user, toast }: { user: User; toast: ToastFn }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const refresh = () => api.listCourses('all').then(setCourses);
  useEffect(() => { refresh(); }, [user]);
  return (
    <div>
      <div className="page-head"><div className="copy"><h2>全站课程</h2><p>创建课程实例，分配教师，归档课程。</p></div><Button className="btn-ghost btn-sm" icon={<Upload />}>批量导入</Button><Button className="btn-ghost btn-sm" icon={<Download />}>导出</Button><Button className="btn-primary btn-sm" icon={<Plus />} onClick={async () => { await api.createCourse({ name: '新建课程', code: 'CS-NEW' }); toast('success', '课程已创建'); refresh(); }}>新建课程</Button></div>
      <div className="toolbar"><button className="filter-pill active">全部</button><button className="filter-pill">本学期</button><button className="filter-pill">已归档</button><button className="filter-pill">无授课教师</button></div>
      <Card><table className="table"><thead><tr><th>课程</th><th>学期</th><th>教师数</th><th>学生数</th><th>状态</th><th></th></tr></thead><tbody>{courses.map((course) => <tr key={course.id}><td><a className="title" href="/course">{course.name}</a><div className="muted mono">{course.code}</div></td><td>{course.term}</td><td>{course.teacherIds.length}</td><td>{course.studentIds.length}</td><td><Badge tone={course.status === 'active' ? 'ac' : 'gray'}>{course.status}</Badge></td><td><div className="row-actions"><Button className="btn-icon btn-sm btn-ghost" icon={<SquarePen />} /><Button className="btn-icon btn-sm btn-ghost" icon={<Archive />} onClick={async () => { await api.updateCourse(course.id, { status: 'archived' }); toast('success', '课程已归档'); refresh(); }} /></div></td></tr>)}</tbody></table></Card>
    </div>
  );
}
