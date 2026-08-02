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

export function SuperSystemPage({ user, toast }: { user: User; toast: ToastFn }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.systemData>> | null>(null);
  useEffect(() => { api.systemData().then(setData); }, [user]);
  if (!data) return <EmptyState title="正在加载系统配置" />;
  return (
    <div>
      <div className="page-head"><div className="copy"><h2>系统设置</h2><p>仅超级管理员可管理站点、注册、安全、评测机、备份和审计。</p></div><Button className="btn-ghost btn-sm" icon={<HistoryIcon />}>配置历史</Button><Button className="btn-primary btn-sm" icon={<Save />} onClick={async () => { await api.saveSystemConfig(); toast('success', '系统配置已保存'); }}>保存更改</Button></div>
      <div className="split wide">
        <Card className="card-pad"><div className="setting-nav">{['站点设置', '账号与注册', '邮件通知', '评测机配置', '安全策略', '数据库', '第三方集成', '审计日志'].map((item, i) => <button key={item} className={i === 0 ? 'active' : ''}>{item}</button>)}</div></Card>
        <div className="grid">
          <Card className="card-pad"><h3>站点设置</h3><div className="field mt-12"><label>站点名称</label><input className="input" defaultValue={data.config.siteName} /></div><div className="field"><label>站点副标题</label><input className="input" defaultValue={data.config.subtitle} /></div><SwitchLine label="维护模式" on={data.config.maintenance} /><SwitchLine label="开放注册" on={data.config.openRegister} /><SwitchLine label="校园 SSO" on={data.config.ssoEnabled} /><SwitchLine label="强制双因素认证" on={data.config.force2fa} /></Card>
          <Card><CardHeader title="最近审计日志" icon={<ShieldAlert style={{ color: 'var(--brand)' }} />} action={<a className="filter-pill" href="/super/audit">查看全部</a>} /><table className="table"><tbody>{data.auditLogs.slice(0, 5).map((log) => <tr key={log.id}><td>{formatDate(log.createdAt)}</td><td>{log.operatorRole}</td><td>{log.action}</td><td>{log.detail}</td></tr>)}</tbody></table></Card>
          <Card className="card-pad"><div className="flex items-center gap-10"><Server style={{ color: 'var(--brand)' }} /><b>评测机集群</b><div className="sp" /><Badge tone="ac">2 在线</Badge></div><div className="grid mt-12">{data.judgeNodes.map((node) => <div className="work-item" key={node.id}><div><b>{node.name}</b><p className="muted">负载 {node.load}%</p></div><Badge tone={node.status === 'online' ? 'ac' : 'tle'}>{node.status}</Badge></div>)}</div></Card>
          <Card className="danger-zone"><div className="flex items-center gap-10"><Trash2 /><b>危险操作</b><div className="sp" /><Button className="btn-danger btn-sm" icon={<Trash2 />} onClick={() => toast('error', 'mock 环境不会执行删除全部数据')}>删除全部数据</Button></div></Card>
        </div>
      </div>
    </div>
  );
}

function SwitchLine({ label, on }: { label: string; on: boolean }) {
  return <div className="work-item"><b>{label}</b><span className={`switch ${on ? 'on' : ''}`}><i /></span></div>;
}

function HistoryIcon() { return <RefreshCw />; }
