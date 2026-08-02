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

export function AdminDashboard({ user, toast }: { user: User; toast: ToastFn }) {
  const [problems, setProblems] = useState<Problem[]>([]);
  const [contests, setContests] = useState<Contest[]>([]);
  useEffect(() => { api.listProblems({ owner: 'mine' }).then(setProblems); api.listContests({ scope: 'manage' }).then(setContests); }, [user]);
  return (
    <div className="grid">
      <div className="page-head"><div className="copy"><h2>出题工作台</h2><p>管理员只管理自己创建的题目和比赛。</p></div><Button className="btn-ghost btn-sm" icon={<Download />} onClick={() => toast('success', '个人出题报表已导出')}>导出报表</Button></div>
      <div className="metric-grid"><Metric icon={<BookOpen />} label="我的题目" value={problems.length} /><Metric icon={<Trophy />} label="我的比赛" value={contests.length} /><Metric icon={<Send />} label="今日提交" value={146} /><Metric icon={<Server />} label="评测状态" value={3} /></div>
      <div className="split">
        <Card><CardHeader title="最近动态" icon={<FileText style={{ color: 'var(--brand)' }} />} /><div className="card-bd grid">{[...problems, ...contests].slice(0, 5).map((item) => <div className="work-item" key={item.id}><div><b>{item.title}</b><p className="muted">由你创建 · 最近更新</p></div><Badge tone="brand">我的</Badge></div>)}</div></Card>
        <Card className="card-pad"><b>快捷操作</b><div className="grid mt-12"><a className="qk" href="/admin/problems"><FilePlus2 />新建题目</a><a className="qk" href="/admin/contests"><Trophy />创建比赛</a><Button className="btn-ghost btn-block" icon={<Settings />} onClick={() => toast('info', '管理员不能访问系统设置')}>系统设置不可用</Button></div></Card>
      </div>
    </div>
  );
}
