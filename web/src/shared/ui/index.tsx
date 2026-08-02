import {
  AlertTriangle,
  BarChart3,
  Bell,
  BookOpen,
  Braces,
  Building2,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  ChevronUp,
  ClipboardCheck,
  FileText,
  Gauge,
  GraduationCap,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Megaphone,
  NotebookPen,
  Send,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Trophy,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { Capability, NavItem, Role, Toast, User } from '../types';
import { hasCapability } from '../auth';
import { navigate } from '../lib/router';
import { RichText } from './RichText';

export function Badge({ children, tone = 'gray' }: { children: ReactNode; tone?: string }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function Button({ children, className = '', icon, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: ReactNode }) {
  return (
    <button className={`btn ${className}`} {...props}>
      {icon}
      {children}
    </button>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>;
}

export function CardHeader({ title, icon, action }: { title: string; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card-hd">
      {icon}
      <h3>{title}</h3>
      <div className="sp" />
      {action}
    </div>
  );
}

export function EmptyState({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="empty-state">
      <AlertTriangle />
      <b>{title}</b>
      {detail ? <span>{detail}</span> : null}
    </div>
  );
}

export { RichText } from './RichText';
export { MarkdownToolbarEditor } from './MarkdownToolbarEditor';
export { CodeEditor } from './CodeEditor';
export { Tag, TagLabel } from './Tag';

export function Modal({
  title,
  open,
  onClose,
  children,
  footer,
  wide = false,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  if (!open) return null;
  return (
    <div className="overlay" role="presentation" onMouseDown={onClose}>
      <section className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-hd">
          <h3>{title}</h3>
          <Button className="btn-icon btn-sm btn-ghost" icon={<X />} aria-label="关闭" onClick={onClose} />
        </div>
        <div className="modal-bd">{children}</div>
        {footer ? <div className="modal-ft">{footer}</div> : null}
      </section>
    </div>
  );
}

export function Drawer({
  title,
  open,
  onClose,
  children,
  footer,
  header,
  half = false,
}: {
  title?: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  header?: ReactNode;
  /** 半屏宽度（约 50% 视口），默认全宽约 520px */
  half?: boolean;
}) {
  if (!open) return null;
  return (
    <div className="overlay drawer-overlay" role="presentation" onMouseDown={onClose}>
      <aside className={`drawer ${half ? 'drawer-half' : ''}`} role="dialog" aria-modal="true" aria-label={title || ''} onMouseDown={(event) => event.stopPropagation()}>
        {header ? <div className="modal-hd notif-drawer-hd">{header}</div> : (
          <div className="modal-hd">
            <h3>{title}</h3>
            <Button className="btn-icon btn-sm btn-ghost" icon={<X />} aria-label="关闭" onClick={onClose} />
          </div>
        )}
        <div className="drawer-bd">{children}</div>
        {footer ? <div className="modal-ft">{footer}</div> : null}
      </aside>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  detail,
  confirmText = '确认',
  danger = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  detail: string;
  confirmText?: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      title={title}
      open={open}
      onClose={onCancel}
      footer={(
        <>
          <Button className="btn-ghost" onClick={onCancel}>取消</Button>
          <Button className={danger ? 'btn-danger' : 'btn-primary'} onClick={onConfirm}>{confirmText}</Button>
        </>
      )}
    >
      <p className="muted-2">{detail}</p>
    </Modal>
  );
}

export function Switch({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (checked: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button className={`switch ${checked ? 'on' : ''}`} type="button" aria-pressed={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}>
      <i />
    </button>
  );
}

export function PermissionGate({ user, capability, children, fallback = null }: { user: User | null; capability?: Capability; children: ReactNode; fallback?: ReactNode }) {
  return hasCapability(user, capability) ? <>{children}</> : <>{fallback}</>;
}

export function RoleBadge({ role }: { role: Role }) {
  const map: Record<Role, { label: string; tone: string; icon: ReactNode }> = {
    user: { label: '学生', tone: 'student', icon: <UserRound /> },
    teacher: { label: '教师', tone: 'teacher', icon: <GraduationCap /> },
    admin: { label: '管理员', tone: 'admin', icon: <Shield /> },
    super: { label: '超管', tone: 'super', icon: <ShieldCheck /> },
  };
  const item = map[role];
  return <Badge tone={item.tone}>{item.icon}{item.label}</Badge>;
}

export function Toasts({ toasts, onClose }: { toasts: Toast[]; onClose: (id: Toast['id']) => void }) {
  return (
    <div className="toasts">
      {toasts.map((toast) => (
        <button key={toast.id} className={`toast ${toast.type}`} onClick={() => onClose(toast.id)}>
          {toast.message}
          <X />
        </button>
      ))}
    </div>
  );
}

const studentNav: NavItem[] = [
  { label: '工作台', path: '/', icon: LayoutDashboard },
  { label: '题库', path: '/problems', icon: ListChecks, capability: 'problem.list.public' },
  { label: '比赛', path: '/contests', icon: Trophy, capability: 'contest.list.public' },
  { label: '课程', path: '/courses', icon: GraduationCap, capability: 'course.read.joined' },
  { label: '排行榜', path: '/ranking', icon: BarChart3 },
  { label: '提交中心', path: '/submissions', icon: Send },
  { label: '个人主页', path: '/profile', icon: UserRound, capability: 'profile.read.own' },
];

const teacherNav: NavItem[] = [
  { label: '教学看板', path: '/teacher', icon: Gauge, capability: 'course.analytics.read.own' },
  { label: '我的题目', path: '/teacher/problems', icon: FileText, capability: 'problem.course.create' },
  { label: '作业与批改', path: '/teacher/homework', icon: ClipboardCheck, capability: 'homework.create.own' },
];

const adminNav: NavItem[] = [
  { label: '出题工作台', path: '/admin', icon: LayoutDashboard, capability: 'problem.create.own' },
  { label: '我的题目', path: '/admin/problems', icon: FileText, capability: 'problem.create.own' },
  { label: '我的比赛', path: '/admin/contests', icon: Trophy, capability: 'contest.create.own' },
];

const superNav: NavItem[] = [
  { label: '用户管理', path: '/super/users', icon: Users, capability: 'user.list.all' },
  { label: '全站题目', path: '/super/problems', icon: FileText, capability: 'problem.manage.all' },
  { label: '全站比赛', path: '/super/contests', icon: Trophy, capability: 'contest.manage.all' },
  { label: '全站课程', path: '/super/courses', icon: Building2, capability: 'course.manage.all' },
  { label: '教学监督', path: '/super/analytics', icon: Gauge, capability: 'course.manage.all' },
  { label: '系统设置', path: '/super/system', icon: Settings, capability: 'system.config.manage' },
];

function NavGroup({ label, items, user, route, allowAnonymous = false }: { label: string; items: NavItem[]; user: User; route: string; allowAnonymous?: boolean }) {
  const visible = items.filter((item) => allowAnonymous || hasCapability(user, item.capability));
  if (!visible.length) return null;
  // 路径匹配：精确命中，或作为子路径前缀（需保证路径边界，避免 '/admin' 误匹配 '/admin/problems'）。
  // 在可见项中取最长匹配路径（最具体的导航项被激活），避免父项被误点亮。
  const matchesPath = (item: NavItem) =>
    route === item.path || (item.path !== '/' && route.startsWith(item.path + '/'));
  const longestMatch = visible
    .filter(matchesPath)
    .reduce<string | null>((best, it) => (!best || it.path.length > best.length ? it.path : best), null);
  return (
    <nav className="nav-group">
      <div className="lbl">{label}</div>
      {visible.map((item) => {
        const Icon = item.icon;
        const active = item.path === longestMatch;
        return (
          <a key={item.path} className={`nav-item ${active ? 'active' : ''}`} href={item.path}>
            <Icon />
            {item.label}
            {item.badge ? <span className="tag-num">{item.badge}</span> : null}
          </a>
        );
      })}
    </nav>
  );
}

export function AppShell({
  user,
  route,
  title,
  crumb,
  children,
  onLogout,
  onSearch,
  fullscreen = false,
}: {
  user: User | null;
  route: string;
  title: string;
  crumb: string;
  children: ReactNode;
  onLogout: () => void;
  onSearch: (keyword: string) => void;
  fullscreen?: boolean;
}) {
  const shellUser: User = user ?? {
    id: '__guest__',
    username: 'guest',
    realName: '游客',
    avatarText: '游',
    email: '',
    role: 'user',
    roles: [],
    status: 'active',
    rating: 0,
    solved: 0,
    submissions: 0,
  };
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([
    { id: 'n1', avatar: '王', tone: 'g4', name: '王建国', group: '数据结构', time: '2 小时前', text: '作业六将于本周四 23:59 截止，请尽快完成二叉树重建部分，重建题为本章重点考点，建议结合课堂讲解视频复习后再提交。', unread: true, expanded: false },
    { id: 'n2', avatar: '李', tone: 'g5', name: '李慧敏', group: '竞赛组', time: '昨天', text: '第 9 届校赛个人排位赛第 3 场今晚 20:00 开始，排位前 16 名晋级总决赛，欢迎参与。比赛时长 2 小时，共 5 道题目，涵盖数据结构、动态规划、图论等知识点。请提前 15 分钟进入比赛页面完成签到。', unread: true, expanded: false },
    { id: 'n3', avatar: '教', tone: 'g3', name: '教务处', group: '平台通知', time: '3 天前', text: '## 暑期训练营报名开放\n- 报名截止：7 月 8 日 18:00\n- 训练周期：6 周\n- 内容包含算法基础、进阶专题和赛前冲刺\n\n报名后可在比赛模块查看训练赛安排，已加入课程的同学会自动同步训练任务。', unread: false, expanded: false },
    { id: 'n4', avatar: '系', tone: 'g2', name: '系统通知', group: 'EduOJ', time: '1 周前', text: '你的 Rating 已更新为 1647，较上次 +23。', unread: false, expanded: false },
  ]);
  const unreadCount = notifications.filter((item) => item.unread).length;
  const markAllRead = () => setNotifications((items) => items.map((item) => ({ ...item, unread: false })));
  const markNotificationRead = (id: string) => setNotifications((items) => items.map((item) => item.id === id ? { ...item, unread: false } : item));
  const toggleExpand = (id: string) => setNotifications((items) => items.map((item) => item.id === id ? { ...item, expanded: !item.expanded } : item));
  const anonymousStudentNav = studentNav.filter((item) => ['/problems', '/contests', '/ranking', '/submissions'].includes(item.path));
  return (
    <div className={fullscreen ? 'app app-fullscreen' : 'app'}>
      {fullscreen ? null : (
        <aside className="sidebar">
          <a className="brand" href="/">
            <span className="mark"><Braces /></span>
            <span className="name">Edu<span>OJ</span></span>
          </a>
          <div className="nav-scroll">
            <NavGroup label="学习" items={user ? studentNav : anonymousStudentNav} user={shellUser} route={route} allowAnonymous={!user} />
            {user ? <NavGroup label="教师" items={teacherNav} user={shellUser} route={route} /> : null}
            {user ? <NavGroup label="出题管理" items={adminNav} user={shellUser} route={route} /> : null}
            {user ? <NavGroup label="超级管理员" items={superNav} user={shellUser} route={route} /> : null}
          </div>
          <div className="foot">
            <div className="user-mini">
              <span className="avatar sm">{shellUser.avatarText}</span>
              <span className="meta"><b>{shellUser.realName}</b><small>{shellUser.className || shellUser.department || 'EduOJ'} · {roleName(shellUser.role)}</small></span>
              <ChevronsUpDown />
            </div>
            {user ? (
              <button className="logout" onClick={onLogout}><LogOut />退出登录</button>
            ) : (
              <a className="logout" href="/login"><LogOut />登录</a>
            )}
          </div>
        </aside>
      )}
      <div className="main">
        {fullscreen ? null : (
          <header className="topbar">
            <div className="crumb"><span>{crumb}</span><ChevronRight /><span>{title}</span></div>
            <div className="sp" />
            <label className="searchbox">
              <Search />
              <input placeholder="搜索题目、比赛、用户" onKeyDown={(event) => {
                if (event.key === 'Enter') onSearch((event.target as HTMLInputElement).value);
              }} />
              <span className="kbd">↵</span>
            </label>
            {user && user.role !== 'user' ? <RoleBadge role={user.role} /> : null}
            {user ? (
              <button className="btn btn-icon btn-ghost bell-wrap" onClick={() => setNotifOpen(true)}>
                <Bell />
                {unreadCount > 0 ? <span className="bell-dot">{unreadCount}</span> : null}
              </button>
            ) : (
              <a className="btn btn-ghost" href="/login">登录</a>
            )}
          </header>
        )}
        <main className={fullscreen ? 'content content-full' : 'content narrow'}>{children}</main>
      </div>
      <Drawer
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        header={
          <div className="notif-hd">
            <div className="title-row">
              <Bell style={{ color: 'var(--brand)' }} />
              <span className="t-sm fw7">通知中心</span>
              {unreadCount > 0 ? <span className="notif-badge">{unreadCount} 条未读</span> : null}
            </div>
            <Button className="btn-icon btn-sm btn-ghost" icon={<X />} aria-label="关闭通知中心" onClick={() => setNotifOpen(false)} />
          </div>
        }
        footer={
          unreadCount > 0 ? (
            <Button className="btn-soft" icon={<CheckCheck />} onClick={markAllRead}>全部标为已读</Button>
          ) : (
            <span className="muted t-xs">已全部阅读</span>
          )
        }
      >
        <div className="notif-list">
          {notifications.map((item) => {
            const isLong = item.text.length > 78 || item.text.includes('\n');
            const collapsed = isLong && !item.expanded;
            return (
              <div
                className={`notif-item ${item.unread ? 'unread' : ''}`}
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => markNotificationRead(item.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    markNotificationRead(item.id);
                  }
                }}
              >
                <span className={`avatar sm ${item.tone}`}>{item.avatar}</span>
                <div className="c">
                  <div className="head">
                    <b>{item.name}</b>
                    <span className="dot-sep" />
                    <span className="muted t-xs">{item.group}</span>
                    <div className="sp" />
                    {item.unread ? <span className="unread-dot" /> : null}
                    <small className="muted t-xs">{item.time}</small>
                  </div>
                  <RichText text={item.text} compact collapsed={collapsed} />
                  {isLong ? (
                    <span
                      className="expand-btn"
                      role="button"
                      tabIndex={0}
                      aria-expanded={item.expanded}
                      onClick={(event) => {
                        event.stopPropagation();
                        markNotificationRead(item.id);
                        toggleExpand(item.id);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          event.stopPropagation();
                          markNotificationRead(item.id);
                          toggleExpand(item.id);
                        }
                      }}
                    >
                      {item.expanded ? '收起' : '展开全文'}
                      {item.expanded ? <ChevronUp /> : <ChevronDown />}
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </Drawer>
    </div>
  );
}

export function roleName(role: Role) {
  return ({ user: '学生', teacher: '教师', admin: '管理员', super: '超级管理员' } as Record<Role, string>)[role];
}

export function diffName(diff: string) {
  return ({ easy: '简单', mid: '中等', hard: '困难' } as Record<string, string>)[diff] ?? diff;
}

/**
 * 题目评测结果 → Badge 色板
 *   AC(通过)=绿  PE(格式错)=蓝  CE(编译错)=黄  PA(部分正确)=蓝(同PE)  其他错误(WA/TLE/MLE/OLE/RE/SE)=红
 */
export function verdictTone(verdict: string) {
  return verdict === 'AC' ? 'ac' : verdict === 'PE' ? 'pe' : verdict === 'CE' ? 'ce' : verdict === 'PA' || verdict === 'SUBMITTED' ? 'pe' : (verdict === 'PENDING' || verdict === 'SKIPPED') ? 'pending' : 'wa';
}

export function StatusLine({ ok, text }: { ok: boolean; text: string }) {
  return <span className={`inline-status ${ok ? 'ok' : 'warn'}`}>{ok ? <CheckCircle2 /> : <AlertTriangle />}{text}</span>;
}
