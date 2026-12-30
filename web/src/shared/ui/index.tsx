import { Skeleton } from './Skeleton';
import { PageLoading } from './PageLoading';
import { AppLink } from './AppLink';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Bookmark,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  Braces,
  Building2,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  FileQuestion,
  FileText,
  Gauge,
  GraduationCap,
  Inbox,
  Info,
  LayoutDashboard,
  ListChecks,
  Lock,
  LogOut,
  Megaphone,
  MessageSquarePlus,
  Menu,
  NotebookPen,
  SearchX,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  Target,
  Trophy,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from 'react';
import type { ButtonHTMLAttributes, MouseEvent, ReactNode } from 'react';
import type { Capability, NavItem, Role, Toast, User } from '../types';
import { hasCapability } from '../auth';
import { currentAppRoute, navigate } from '../lib/router';
import { fitBrandFontSize, splitBrand } from '../lib/siteBrand';
import { useSiteInfo } from '../lib/useSiteInfo';
import { displayName } from '../lib/userIdentity';
import { api, type AppNotification } from '../api';
import { AnnouncementDetailModal, type AnnouncementListItem } from '../components/AnnouncementList';
import { lazyPanel } from './lazyPanel';
import { Avatar } from './Avatar';
import { GlobalSearch } from '../components/GlobalSearch';

export function Badge({ children, tone = 'gray', tip }: { children: ReactNode; tone?: string; tip?: string }) {
  return <span className={`badge ${tone}${tip ? ' has-tip' : ''}`} data-tip={tip}>{children}</span>;
}

export function Button({ children, className = '', icon, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: ReactNode }) {
  return (
    <button className={`btn ${className}`} {...props} onClickCapture={event => {
      props.onClickCapture?.(event);
      // WebKit 点击按钮时可能把焦点留在 body，弹窗关闭时需要能还焦给触发按钮。
      if (!event.defaultPrevented && props.onClick && document.activeElement === document.body && event.currentTarget.tabIndex >= 0) {
        event.currentTarget.focus({ preventScroll: true });
      }
    }}>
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

export function EmptyState({ title, detail, action, icon, tone = 'neutral' }: {
  title: string;
  detail?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: 'neutral' | 'warn' | 'loading';
}) {
  if (tone === 'loading') return <Skeleton label={title} />;
  const fallback = tone === 'warn' ? <AlertTriangle /> : <Inbox />;
  return (
    <div role={tone === 'warn' ? 'alert' : 'status'} className={`empty-state${tone === 'warn' ? ' is-warn' : ''}`}>
      <span aria-hidden="true" className="empty-state-icon">{icon ?? fallback}</span>
      <b>{title}</b>
      {detail ? <span>{detail}</span> : null}
      {action ? <div className="empty-state-action">{action}</div> : null}
    </div>
  );
}

export const RichText = lazyPanel(() => import('./RichText').then(m => m.RichText), <Skeleton layout="text" />);
export const MarkdownToolbarEditor = lazyPanel(() => import('./MarkdownToolbarEditor').then(m => m.MarkdownToolbarEditor), <Skeleton layout="form" />);
export const CodeEditor = lazyPanel(() => import('./CodeEditor').then(m => m.CodeEditor), <Skeleton layout="code" />);
export { Tag, TagLabel } from './Tag';
export { ErrorBoundary } from './ErrorBoundary';
export { Pagination, paginationItems } from './Pagination';
export { SearchBox, type SearchOption } from './SearchBox';
export { useSearchKeywordState } from './useSearchKeywordState';
export { Avatar } from './Avatar';
export { useUpload } from './useUpload';
export { TagInput } from './TagInput';
export { TagList } from './TagList';
export { TipLink } from './TipLink';
export { DateTimePicker } from './DateTimePicker';
export { Select, type SelectOption } from './Select';
export { SliderCaptcha } from './SliderCaptcha';

const dialogStack: HTMLElement[] = [];
let previousOverflow = '';

function useDialogFocus<T extends HTMLElement>(open: boolean, onClose: () => void) {
  const ref = useRef<T>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!open || !panel) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialogStack.length) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      document.body.classList.add('has-modal');
    }
    dialogStack.push(panel);
    const top = () => dialogStack[dialogStack.length - 1];
    const focusable = () => Array.from(panel.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea, [tabindex], [contenteditable=true]',
    )).filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || top() !== panel) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close.current();
      } else if (event.key === 'Tab') {
        const nodes = focusable();
        const index = nodes.indexOf(document.activeElement as HTMLElement);
        // WebKit 的默认 Tab 顺序可能跳过按钮，不能只在首尾拦截。
        event.preventDefault();
        const next = event.shiftKey
          ? (index <= 0 ? nodes.length - 1 : index - 1)
          : (index === nodes.length - 1 ? 0 : index + 1);
        (nodes[next] ?? panel).focus();
      }
    };
    document.addEventListener('keydown', handleKey);
    if (!panel.contains(document.activeElement)) {
      (focusable().find(el => el.matches('input, textarea, select')) ?? panel).focus({ preventScroll: true });
    }
    return () => {
      document.removeEventListener('keydown', handleKey);
      const restore = top() === panel;
      dialogStack.splice(dialogStack.indexOf(panel), 1);
      if (!dialogStack.length) {
        document.body.style.overflow = previousOverflow;
        document.body.classList.remove('has-modal');
      }
      if (restore && trigger?.isConnected && (!top() || top().contains(trigger))) trigger.focus({ preventScroll: true });
    };
  }, [open]);
  return ref;
}

export function Modal({
  title,
  open,
  onClose,
  children,
  footer,
  wide = false,
  headerExtra,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** 标题栏内容（渲染在标题与关闭按钮之间） */
  headerExtra?: ReactNode;
}) {
  const panel = useDialogFocus<HTMLElement>(open, onClose);
  if (!open) return null;
  return (
    <div className="overlay" role="presentation" onMouseDown={onClose}>
      <section ref={panel} tabIndex={-1} className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-hd">
          <h3>{title}</h3>
          {headerExtra ? <div className="modal-hd-extra">{headerExtra}</div> : null}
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
  const panel = useDialogFocus<HTMLElement>(open, onClose);
  if (!open) return null;
  return (
    <div className="overlay drawer-overlay" role="presentation" onMouseDown={onClose}>
      <aside ref={panel} tabIndex={-1} className={`drawer ${half ? 'drawer-half' : ''}`} role="dialog" aria-modal="true" aria-label={title || ''} onMouseDown={(event) => event.stopPropagation()}>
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
  /** 异步确认；抛错时组件内展示错误信息并保持弹窗打开（由调用方在成功后关闭） */
  onConfirm: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 每次打开时重置状态，避免残留上一次的错误/忙态
  useEffect(() => {
    if (open) {
      setBusy(false);
      setError(null);
    }
  }, [open]);

  const handleConfirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (e) {
      // 统一捕获：后端校验错误（如「至少需要配置 1 道赛题」）必须透出给用户，不能静默
      setError(e instanceof Error && e.message ? e.message : '操作失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={title}
      open={open}
      onClose={onCancel}
      footer={(
        <>
          <Button className="btn-ghost" onClick={onCancel}>取消</Button>
          <Button className={danger ? 'btn-danger' : 'btn-primary'} disabled={busy} onClick={() => void handleConfirm()}>{busy ? '处理中…' : confirmText}</Button>
        </>
      )}
    >
      <p className="muted-2" style={{ whiteSpace: 'pre-line', lineHeight: 1.7 }}>{detail}</p>
      {error ? <p className="confirm-error">{error}</p> : null}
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
  const icons = { success: CheckCircle2, error: AlertTriangle, info: Info } as const;
  return (
    <div className="toasts">
      {toasts.map((toast) => {
        const Icon = icons[toast.type] ?? Info;
        return (
          <button key={toast.id} className={`toast ${toast.type}`} onClick={() => onClose(toast.id)}>
            <Icon className="toast-icon" />
            <span>{toast.message}</span>
            <X />
          </button>
        );
      })}
    </div>
  );
}

const studentNav: NavItem[] = [
  { label: '工作台', path: '/', icon: LayoutDashboard },
  { label: '题库', path: '/problems', icon: ListChecks, capability: 'problem.list.public' },
  { label: '练习', path: '/practices', icon: Target, capability: 'practice.list.public' },
  { label: '比赛', path: '/contests', icon: Trophy, capability: 'contest.list.public' },
  { label: '课程', path: '/courses', icon: GraduationCap, capability: 'course.read.joined' },
  { label: '提交中心', path: '/submissions', icon: Send },
  { label: '排行榜', path: '/ranking', icon: BarChart3 },
  { label: '活动报名', path: '/activities', icon: CalendarDays, capability: 'activity.list.public' },
  { label: '我的收藏', path: '/favorites', icon: Bookmark },
  { label: '个人主页', path: '/profile', icon: UserRound, capability: 'profile.read.own' },
  { label: '问题反馈', path: '/feedback', icon: MessageSquarePlus },
];

const teacherNav: NavItem[] = [
  { label: '教师题目', path: '/teacher/problems', icon: FileText, capability: 'problem.course.create' },
  { label: '我的课程', path: '/teacher/courses', icon: GraduationCap, capability: 'course.create.own' },
];

const adminNav: NavItem[] = [
  { label: '管理员题目', path: '/admin/problems', icon: FileText, capability: 'problem.create.own' },
  { label: '我的比赛', path: '/admin/contests', icon: Trophy, capability: 'contest.create.own' },
  { label: '练习管理', path: '/admin/practices', icon: Target, capability: 'practice.create.own' },
];

const superNav: NavItem[] = [
  { label: '用户管理', path: '/super/users', icon: Users, capability: 'user.list.all' },
  { label: '全站题目', path: '/super/problems', icon: FileText, capability: 'problem.manage.all' },
  { label: '全站比赛', path: '/super/contests', icon: Trophy, capability: 'contest.manage.all' },
  { label: '全站练习', path: '/super/practices', icon: Target, capability: 'practice.manage.all' },
  { label: '全站课程', path: '/super/courses', icon: Building2, capability: 'course.manage.all' },
  { label: '公告管理', path: '/super/announcements', icon: Megaphone, capability: 'system.config.manage' },
  { label: '反馈管理', path: '/super/feedback', icon: Inbox, capability: 'system.config.manage' },
  { label: '系统设置', path: '/super/system', icon: Settings, capability: 'system.config.manage' },
];

const activitySuperNav: NavItem[] = [
  { label: '报名管理', path: '/super/activities', icon: CalendarCheck, capability: 'activity.manage.own' },
];

type MenuClick = (event: MouseEvent<HTMLAnchorElement>, path: string) => void;

function NavGroup({ label, items, user, route, allowAnonymous = false, roles, onNavigate }: {
  label: string; items: NavItem[]; user: User; route: string; allowAnonymous?: boolean; roles?: Role[]; onNavigate: MenuClick;
}) {
  // 角色门槛：组内项先按"用户是否持任一指定角色"过滤（如「出题管理」仅 admin/super），再按能力过滤。
  const visible = items.filter((item) =>
    (allowAnonymous || hasCapability(user, item.capability)) &&
    (!roles || (user.roles ?? []).some((r) => roles.includes(r))),
  );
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
          <AppLink key={item.path} className={`nav-item ${active ? 'active' : ''}`} href={item.path}
            onClick={event => onNavigate(event, item.path)}>
            <Icon />
            {item.label}
            {item.badge ? <span className="tag-num">{item.badge}</span> : null}
          </AppLink>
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
  fullscreen = false,
}: {
  user: User | null;
  route: string;
  title: string;
  crumb: string;
  children: ReactNode;
  onLogout: () => void;
  onSearch?: (keyword: string) => void;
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
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifExpanded, setNotifExpanded] = useState<Set<number>>(new Set());
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifError, setNotifError] = useState('');
  const notifRequest = useRef(0);
  const notifPending = useRef(new Set<number>());
  const [allPending, setAllPending] = useState(false);
  const [annDetail, setAnnDetail] = useState<AnnouncementListItem | null>(null);
  // 移动端侧栏抽屉开关
  const [navOpen, setNavOpen] = useState(false);
  const [switching, startSwitch] = useTransition();
  const menuTarget = useRef<string | null>(null);
  const navigateMenu: MenuClick = (event, path) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    startSwitch(() => {
      navigate(path);
      if (currentAppRoute() === path) menuTarget.current = path;
    });
  };
  // 旧页面仍可见时保持滚动位置，目标页面挂载后再回到顶部。
  useLayoutEffect(() => {
    if (menuTarget.current === route) window.scrollTo(0, 0);
    menuTarget.current = null;
  }, [route]);
  const navProps = {
    onNavigate: navigateMenu,
    user: shellUser,
    route: (switching ? currentAppRoute() : route).split('?')[0],
  };
  // 站点公开信息：菜单栏站名 / Logo（useSiteInfo 从系统设置读取；保存后经事件即时刷新）
  const siteInfo = useSiteInfo();
  // 移动端抽屉打开时锁定 body 滚动
  useEffect(() => {
    if (!navOpen) return;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, [navOpen]);
  const brandName = siteInfo?.siteName?.trim() || 'EduOJ';
  const brandParts = splitBrand(brandName);
  const brandNameRef = useRef<HTMLSpanElement>(null);
  const [brandSize, setBrandSize] = useState(17);
  // 按菜单栏实际可用宽度计算站名字号（中文 1em / ASCII 0.62em 估算），保证完整显示
  useLayoutEffect(() => {
    const brand = brandNameRef.current?.closest('.brand') as HTMLElement | null;
    if (!brand) return;
    const available = brand.clientWidth - 36 - 30 - 10 - 2; // padding(18×2) - mark(30) - gap(10) - 余量
    setBrandSize(fitBrandFontSize(brandName, Math.max(120, available)));
  }, [brandName]);

  const refreshUnread = () => {
    const version = notifRequest.current;
    api.notificationUnreadCount().then((r) => {
      if (version === notifRequest.current) setUnreadCount(r.count);
    }).catch(() => {});
  };
  const loadNotifications = () => {
    if (!user) return;
    const version = ++notifRequest.current;
    setNotifLoading(true);
    setNotifError('');
    api.listNotifications({ filter: 'unread', pageNo: 1, pageSize: 15 })
      .then((res) => {
        if (version !== notifRequest.current) return;
        setNotifications(res.items);
        setUnreadCount(res.unreadCount);
      })
      .catch(() => { if (version === notifRequest.current) setNotifError('通知加载失败'); })
      .finally(() => { if (version === notifRequest.current) setNotifLoading(false); });
  };
  useEffect(() => {
    setNotifications([]);
    setUnreadCount(0);
    setAnnDetail(null);
  }, [user?.id]);
  useEffect(() => {
    if (!user) return;
    loadNotifications();
    window.addEventListener('oj:notifications-read', loadNotifications);
    const timer = window.setInterval(refreshUnread, 30000);
    return () => {
      ++notifRequest.current;
      window.removeEventListener('oj:notifications-read', loadNotifications);
      window.clearInterval(timer);
    };
  }, [user?.id, notifOpen]);
  const markAllRead = () => {
    if (allPending) return;
    setAllPending(true);
    api.markAllNotificationsRead()
      .then(() => window.dispatchEvent(new Event('oj:notifications-read')))
      .catch(() => setNotifError('标记已读失败，请重试'))
      .finally(() => setAllPending(false));
  };
  const markNotificationRead = (id: number) => {
    const item = notifications.find((it) => it.id === id);
    if (item && !item.readAt && !notifPending.current.has(id) && !allPending) {
      notifPending.current.add(id);
      api.markNotificationRead(id)
        .then(() => window.dispatchEvent(new Event('oj:notifications-read')))
        .catch(() => setNotifError('标记已读失败，请重试'))
        .finally(() => notifPending.current.delete(id));
    }
    // 公告类通知：点击拉取公告详情（原标题/作者/来源名），复用公告详情弹窗
    if (item?.type === 'announce') {
      const annId = item.bizId ?? String(item.id);
      api.getAnnouncement(annId)
        .then((d) => {
          const group = d.scope === 'system' ? '系统公告'
            : d.scope === 'course' ? `课程公告${d.targetName ? ` · ${d.targetName}` : ''}`
              : d.scope === 'contest' ? `比赛公告${d.targetName ? ` · ${d.targetName}` : ''}`
                : '公告';
          setAnnDetail({
            id: String(d.id),
            avatar: <Megaphone size={16} style={{ color: 'var(--brand)' }} />,
            tone: 'g5',
            name: d.authorName || '系统',
            group,
            time: d.createdAt ? new Date(d.createdAt).toLocaleString('zh-CN', { hour12: false }) : '',
            title: d.title,
            preview: (d.contentMd || '').replace(/[#>*_`\n]/g, ' ').trim().slice(0, 80) || d.title,
            body: d.contentMd || d.title,
            scope: d.scope,
            targetId: d.targetId != null ? String(d.targetId) : null,
          });
        })
        .catch(() => setNotifError('公告暂时无法打开，请检查课程或比赛状态后重试'));
      return;
    }
    if (item?.link) navigate(item.link);
  };
  const toggleExpand = (id: number) => setNotifExpanded((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const notifTime = (iso?: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    const now = new Date();
    const day0 = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diffDays = Math.round((day0(now) - day0(d)) / 86400000);
    if (diffDays <= 0) return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    if (diffDays === 1) return '昨天';
    if (diffDays < 7) return `${diffDays} 天前`;
    return d.toLocaleDateString('zh-CN');
  };
  const anonymousStudentNav = studentNav.filter((item) => ['/problems', '/practices', '/contests', '/ranking', '/submissions', '/activities'].includes(item.path));
  // 游客菜单补「课程」→ 全部课程浏览页（studentNav 课程项带 capability 被过滤；游客无 capability 概念）
  anonymousStudentNav.splice(2, 0, { label: '课程', path: '/courses/browse', icon: GraduationCap });
  return (
    <div className={`app${fullscreen ? ' app-fullscreen' : ''}${navOpen ? ' nav-open' : ''}`}>
      {fullscreen ? null : (
        <aside className="sidebar" onClick={() => setNavOpen(false)}>
          <AppLink className="brand" href="/" onClick={event => navigateMenu(event, '/')}>
            <span className="mark">{siteInfo?.logoUrl ? <img src={siteInfo.logoUrl} alt="logo" /> : <Braces />}</span>
            {siteInfo === undefined ? <span className="brand-skeleton" aria-hidden /> : (
              <span className="name" ref={brandNameRef} style={{ fontSize: brandSize }}>
                {brandParts.accent ? <><span>{brandParts.prefix}</span><span>{brandParts.accent}</span></> : <span className="plain">{brandParts.prefix}</span>}
              </span>
            )}
          </AppLink>
          <div className="nav-scroll">
            <NavGroup {...navProps} label="学习" items={user ? studentNav : anonymousStudentNav} allowAnonymous={!user} />
            {user ? <NavGroup {...navProps} label="活动管理" items={activitySuperNav} roles={['admin', 'super']} /> : null}
            {user ? <NavGroup {...navProps} label="教师" items={teacherNav} /> : null}
            {user ? <NavGroup {...navProps} label="出题管理" items={adminNav} roles={['admin', 'super']} /> : null}
            {user ? <NavGroup {...navProps} label="超级管理员" items={superNav} /> : null}
          </div>
          <div className="foot">
            <div className="user-mini">
              <Avatar size="sm" name={shellUser.realName || shellUser.username} avatarText={shellUser.avatarText} avatarUrl={shellUser.avatarUrl} />
              <span className="meta"><b>{displayName(shellUser)}</b>{user ? <small>{shellUser.className || shellUser.department || siteInfo?.siteName?.trim() || 'EduOJ'} · {roleName(shellUser.role)}</small> : null}</span>
            </div>
            {user ? (
              <button className="logout" onClick={onLogout}><LogOut />退出登录</button>
            ) : (
              <AppLink className="logout" href="/login"><LogOut />登录</AppLink>
            )}
          </div>
        </aside>
      )}
      <div className="main">
        {fullscreen ? null : (
          <header className="topbar">
            <button className="btn btn-icon btn-ghost nav-toggle" type="button" aria-label="打开导航菜单" onClick={() => setNavOpen(true)}><Menu /></button>
            <div className="crumb"><span>{crumb}</span><ChevronRight /><span>{title}</span></div>
            <div className="sp" />
            <GlobalSearch user={user} />
            {user && user.role !== 'user' ? <RoleBadge role={user.role} /> : null}
            {user ? (
              <button className="btn btn-icon btn-ghost bell-wrap" onClick={() => setNotifOpen(true)}>
                <Bell />
                {unreadCount > 0 ? <span className="bell-dot">{unreadCount}</span> : null}
              </button>
            ) : (
              <AppLink className="btn btn-ghost" href="/login">登录</AppLink>
            )}
          </header>
        )}
        {switching && <PageLoading bar />}
        <main className={fullscreen ? 'content content-full' : 'content narrow'} inert={switching} aria-busy={switching}>
          {children}
        </main>
      </div>
      <div className="nav-scrim" onClick={() => setNavOpen(false)} aria-hidden="true" />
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
            <div className="flex items-center gap-8" style={{ width: '100%' }}>
              <span className="muted t-xs">仅显示未读</span>
              <div className="sp" />
              <Button className="btn-soft btn-sm" icon={<CheckCheck />} disabled={allPending || notifLoading} onClick={markAllRead}>全部已读</Button>
            </div>
          ) : null
        }
      >
        <div className="notif-list">
          {notifError && <p role="alert">{notifError} <Button onClick={loadNotifications}>刷新</Button></p>}
          {notifLoading && !notifications.length ? (
            <Skeleton rows={3} label="正在加载通知" />
          ) : !notifications.length && notifError ? null : !notifications.length ? (
            <div className="notif-empty">
              <Bell size={26} style={{ color: 'var(--ink-4)' }} />
              <b>暂无通知消息</b>
              <p className="muted t-sm">已读的通知可在通知中心查看历史记录。</p>
              <Button className="btn-primary btn-sm" onClick={() => { setNotifOpen(false); navigate('/notifications'); }}>前往通知中心</Button>
            </div>
          ) : (
            <>
              {notifications.map((item) => {
                // 公告条目紧凑：只显示标题+时间（详情弹窗看全文），不渲染预览/展开
                const isAnnounce = item.type === 'announce';
                const isLong = !isAnnounce && ((item.content?.length ?? 0) > 78 || item.content?.includes('\n'));
                const expanded = notifExpanded.has(item.id);
                const collapsed = isLong && !expanded;
                return (
                  <div
                    className={`notif-item ${item.readAt ? '' : 'unread'}`}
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
                    <div className="c">
                      <div className="head">
                        <b>{item.title}</b>
                        <div className="sp" />
                        {!item.readAt ? <span className="unread-dot" /> : null}
                        <small className="muted t-xs">{notifTime(item.createdAt)}</small>
                      </div>
                      {!isAnnounce && item.content ? <RichText text={item.content} compact collapsed={collapsed} /> : null}
                      {isLong ? (
                        <span
                          className="expand-btn"
                          role="button"
                          tabIndex={0}
                          aria-expanded={expanded}
                          onClick={(event) => {
                            event.stopPropagation();
                            toggleExpand(item.id);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              event.stopPropagation();
                              toggleExpand(item.id);
                            }
                          }}
                        >
                          {expanded ? '收起' : '展开全文'}
                          {expanded ? <ChevronUp /> : <ChevronDown />}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
              <button className="notif-more" onClick={() => { setNotifOpen(false); navigate('/notifications'); }}>
                查看全部通知<ChevronRight size={14} />
              </button>
            </>
          )}
        </div>
      </Drawer>
      <AnnouncementDetailModal
        announcement={annDetail}
        onClose={() => setAnnDetail(null)}
        headerAction={(a) => (
          a.scope === 'course' && a.targetId ? (
            <AppLink className="btn btn-ghost btn-sm" href={`/courses/${a.targetId}`} onClick={() => setAnnDetail(null)}>进入课程</AppLink>
          ) : a.scope === 'contest' && a.targetId ? (
            <AppLink className="btn btn-ghost btn-sm" href={`/contests/${a.targetId}`} onClick={() => setAnnDetail(null)}>进入比赛</AppLink>
          ) : null
        )}
      />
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
