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

export function SuperUsersPage({ user, toast }: { user: User; toast: ToastFn }) {
  const [users, setUsers] = useState<User[]>([]);
  const refresh = () => api.listUsers('all').then(setUsers);
  useEffect(() => { refresh(); }, [user]);
  return (
    <div>
      <div className="page-head"><div className="copy"><h2>用户管理</h2><p>超级管理员管理全站用户、角色和账号状态。</p></div><Button className="btn-ghost btn-sm" icon={<Upload />}>批量导入</Button><Button className="btn-ghost btn-sm" icon={<Download />}>导出</Button><Button className="btn-primary btn-sm" icon={<UserPlus />} onClick={async () => { await api.createUser({ realName: '新建学生', username: `new${Date.now()}` }); toast('success', '账号已创建并发送激活邮件'); refresh(); }}>添加用户</Button></div>
      <div className="toolbar">{['全部', '超级管理员', '管理员', '教师', '学生'].map((item, i) => <button className={`filter-pill ${i === 0 ? 'active' : ''}`} key={item}>{item}</button>)}</div>
      <Card><table className="table"><thead><tr><th>用户</th><th>角色</th><th>院系/班级</th><th>状态</th><th>Rating</th><th></th></tr></thead><tbody>{users.map((target) => <tr key={target.id}><td><b>{target.realName}</b><div className="muted">{target.username} · {target.email}</div></td><td><Badge tone={target.role === 'super' ? 'super' : target.role}>{target.role}</Badge></td><td>{target.className || target.department || '-'}</td><td><StatusLine ok={target.status === 'active'} text={target.status} /></td><td>{target.rating}</td><td><div className="row-actions"><select className="select" value={target.role} onChange={async (e) => { await api.assignRole(target.id, e.target.value as User['role']); toast('success', '角色已更新'); refresh(); }}><option value="user">学生</option><option value="teacher">教师</option><option value="admin">管理员</option><option value="super">超管</option></select><Button className="btn-icon btn-sm btn-ghost" icon={<SquarePen />} /></div></td></tr>)}</tbody></table></Card>
    </div>
  );
}
