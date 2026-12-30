import { appHref } from '../shared/lib/basePath';
import { AppLink } from '../shared/ui/AppLink';
import {
  ArrowLeft,
  Braces,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Shield,
  User as UserIcon,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ApiError, api } from '../shared/api';
import { session } from '../shared/auth';
import { AppShell, Button, RichText, SliderCaptcha, Toasts } from '../shared/ui';
import { LoadingIndicator } from '../shared/components/LoadingIndicator';
import { ResourceNotFound } from '../shared/components/ResourceNotFound';
import { lazyPanel } from '../shared/ui/lazyPanel';
import { ProblemsPage } from '../features/problems/listPage';
import { setLanguageCatalog } from '../features/problems/utils/languageCatalog';
import { hasCapability } from '../shared/auth';
import { currentAppRoute, hasPendingLeave, navigate, notifyRouteBlocked } from '../shared/lib/router';
import { fitBrandFontSize, splitBrand } from '../shared/lib/siteBrand';
import { useSiteInfo } from '../shared/lib/useSiteInfo';
import { displayName } from '../shared/lib/userIdentity';
import type { Capability, PublicSiteInfo, Role, Toast, User } from '../shared/types';
import { parseProblemEditorRoute } from '../features/problems/editorRoutes';

const StudentDashboard = lazyPanel(() => import('../features/dashboard').then(m => m.StudentDashboard));
const ProblemSolvePage = lazyPanel(() => import('../features/problems/solvePage').then(m => m.ProblemSolvePage));
const TeacherProblemsPage = lazyPanel(() => import('../features/problems/teacherProblemsPage').then(m => m.TeacherProblemsPage));
const AdminProblemsPage = lazyPanel(() => import('../features/problems/adminProblemsPage').then(m => m.AdminProblemsPage));
const SuperProblemsPage = lazyPanel(() => import('../features/problems/superProblemsPage').then(m => m.SuperProblemsPage));
const ProblemEditPage = lazyPanel(() => import('../features/problems/ProblemEditPage').then(m => m.ProblemEditPage));
const ContestsPage = lazyPanel(() => import('../features/contests').then(m => m.ContestsPage));
const ContestDetailPage = lazyPanel(() => import('../features/contests').then(m => m.ContestDetailPage));
const AdminContestsPage = lazyPanel(() => import('../features/contests').then(m => m.AdminContestsPage));
const ContestEditPage = lazyPanel(() => import('../features/contests').then(m => m.ContestEditPage));
const PracticeListPage = lazyPanel(() => import('../features/practices').then(m => m.PracticeListPage));
const PracticeDetailPage = lazyPanel(() => import('../features/practices').then(m => m.PracticeDetailPage));
const PracticeAdminPage = lazyPanel(() => import('../features/practices').then(m => m.PracticeAdminPage));
const PracticeEditPage = lazyPanel(() => import('../features/practices').then(m => m.PracticeEditPage));
const PracticeCollectionListPage = lazyPanel(() => import('../features/practices').then(m => m.PracticeCollectionListPage));
const PracticeCollectionDetailPage = lazyPanel(() => import('../features/practices').then(m => m.PracticeCollectionDetailPage));
const PracticeCollectionAdminPage = lazyPanel(() => import('../features/practices').then(m => m.PracticeCollectionAdminPage));
const PracticeCollectionEditPage = lazyPanel(() => import('../features/practices').then(m => m.PracticeCollectionEditPage));
const FeedbackPage = lazyPanel(() => import('../features/feedback/FeedbackPage').then(m => m.FeedbackPage));
const ActivitiesPage = lazyPanel(() => import('../features/activities').then(m => m.ActivitiesPage));
const ActivityDetailPage = lazyPanel(() => import('../features/activities').then(m => m.ActivityDetailPage));
const ActivityManagePage = lazyPanel(() => import('../features/activities').then(m => m.ActivityManagePage));
const ActivityEditPage = lazyPanel(() => import('../features/activities').then(m => m.ActivityEditPage));
const ActivityRegistrationsPage = lazyPanel(() => import('../features/activities').then(m => m.ActivityRegistrationsPage));
const CourseListPage = lazyPanel(() => import('../features/courses').then(m => m.CourseListPage));
const CourseBrowsePage = lazyPanel(() => import('../features/courses').then(m => m.CourseBrowsePage));
const CourseDetailPage = lazyPanel(() => import('../features/courses').then(m => m.CourseDetailPage));
const SuperCoursesPage = lazyPanel(() => import('../features/courses').then(m => m.SuperCoursesPage));
const TeacherCoursesPage = lazyPanel(() => import('../features/courses').then(m => m.TeacherCoursesPage));
const AssignmentDetailPage = lazyPanel(() => import('../features/courses').then(m => m.AssignmentDetailPage));
const CourseExamDetailPage = lazyPanel(() => import('../features/courses').then(m => m.CourseExamDetailPage));
const CourseEditPage = lazyPanel(() => import('../features/courses').then(m => m.CourseEditPage));
const AssignmentEditPage = lazyPanel(() => import('../features/courses').then(m => m.AssignmentEditPage));
const SuperUsersPage = lazyPanel(() => import('../features/users').then(m => m.SuperUsersPage));
const SuperSystemPage = lazyPanel(() => import('../features/system').then(m => m.SuperSystemPage));
const ProfilePage = lazyPanel(() => import('../features/profile').then(m => m.ProfilePage));
const FavoritesPage = lazyPanel(() => import('../features/favorites').then(m => m.FavoritesPage));
const NotificationsPage = lazyPanel(() => import('../features/notifications/NotificationsPage').then(m => m.NotificationsPage));
const AnnouncementManagePage = lazyPanel(() => import('../features/announcements/AnnouncementManagePage').then(m => m.AnnouncementManagePage));
const RankingPage = lazyPanel(() => import('../features/ranking').then(m => m.RankingPage));
const SubmissionsPage = lazyPanel(() => import('../features/submissions/SubmissionsPage').then(m => m.SubmissionsPage));
const ForgotPasswordPage = lazyPanel(() => import('../features/auth/pages').then(m => m.ForgotPasswordPage));
const ResetPasswordPage = lazyPanel(() => import('../features/auth/pages').then(m => m.ResetPasswordPage));
const RegisterPage = lazyPanel(() => import('../features/auth/pages').then(m => m.RegisterPage));
const ActivatePage = lazyPanel(() => import('../features/auth/pages').then(m => m.ActivatePage));
const VerifyEmailPage = lazyPanel(() => import('../features/auth/pages').then(m => m.VerifyEmailPage));

/** 演示模式账号提示(仅作为输入框 placeholder,不再决定登录账号)。 */
// 演示账号参考（README/开发联调用）：super / 密码:admin123。登录页不再展示。

type PageMeta = { title: string; crumb: string; capability?: Capability };

/** 登录态失效时记录来源页，登录成功后回跳（做题/比赛途中被踢时找回现场） */
const AUTH_REDIRECT_KEY = 'auth_redirect_after_login';

export function App() {
  const [route, setRoute] = useState(currentAppRoute());
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const prevRouteRef = useRef(currentAppRoute());
  useEffect(() => {
    const onRouteChange = () => {
      const next = currentAppRoute();
      if (hasPendingLeave()) {
        // 浏览器前进/后退且当前编辑页有未保存修改：回滚 URL 并触发全局确认
        const target = next;
        history.pushState({}, '', appHref(prevRouteRef.current));
        notifyRouteBlocked(target);
        return;
      }
      prevRouteRef.current = next;
      setRoute(next);
    };
    window.addEventListener('popstate', onRouteChange);
    return () => window.removeEventListener('popstate', onRouteChange);
  }, []);

  // 用本地 token 换取登录态（GET /api/auth/me），刷新页面后不需要重新登录
  useEffect(() => {
    session.me().then((user) => {
      setCurrentUser(user);
      setAuthChecked(true);
    });
  }, []);

  // 站点公开信息：站点名/Logo/副标题/维护模式/备案版权（useSiteInfo 带缓存 + 保存后事件刷新）
  const site = useSiteInfo();

  // 语言目录：全站语言下拉/语法高亮的唯一来源，拉一次写入本地目录缓存；
  // 失败时沿用内置兜底目录，不阻塞渲染（见 features/problems/utils/languageCatalog.ts）
  useEffect(() => {
    api.languages().then(setLanguageCatalog).catch(() => {});
  }, []);

  // 网站图标：随配置立即生效（未配置回退默认 /favicon.svg）
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (link) link.href = site?.faviconUrl?.trim() || appHref('/favicon.svg');
  }, [site?.faviconUrl]);

  // 浏览器标签名：随站点名称配置即时生效（未配置回退默认 EduOJ）
  useEffect(() => {
    document.title = site?.siteName?.trim() || 'EduOJ';
  }, [site?.siteName]);

  useEffect(() => {
    // 未登录访问首页：跳转题库（公开落地页）。须等 authChecked（登录态校验完成）后再判断，
    // 否则登录用户刷新首页会被误重定向到题库；渲染层另有 '/' 兜底显示题库内容（见匿名分支）。
    if (route === '/' && !currentUser && authChecked) {
      navigate('/problems', { replace: true });
      return;
    }
    if (!authChecked || currentUser
        || route.startsWith('/login')
        || route.startsWith('/forgot-password') || route.startsWith('/reset-password')
        || route.startsWith('/register') || route.startsWith('/activate')
        || !isKnownRoute(route) || canAccessAnonymously(route)) return;
    navigate('/login', { replace: true });
  }, [authChecked, currentUser, route]);

  const toast = (type: Toast['type'], message: string) => {
    const id = Date.now() + Math.random();
    setToasts((items) => [...items, { id, type, message }]);
    window.setTimeout(() => setToasts((items) => items.filter((item) => item.id !== id)), 3200);
  };

  const logout = () => {
    session.logout().finally(() => {
      setCurrentUser(null);
      navigate('/login', { replace: true });
    });
  };

  // 静默续期彻底失败（refresh 明确失效）时由 http 层广播 auth:expired：
  // 同步 currentUser、提示并记录来源页跳登录，避免 http 层直接跳转造成登录态与 UI 不同步。
  useEffect(() => {
    const onAuthExpired = () => {
      setCurrentUser(null);
      const id = Date.now() + Math.random();
      setToasts((items) => [...items, { id, type: 'error', message: '登录已过期，请重新登录' }]);
      window.setTimeout(() => setToasts((items) => items.filter((t) => t.id !== id)), 4000);
      if (!currentAppRoute().startsWith('/login')) {
        sessionStorage.setItem(AUTH_REDIRECT_KEY, currentAppRoute());
        navigate('/login', { replace: true });
      }
    };
    window.addEventListener('auth:expired', onAuthExpired);
    return () => window.removeEventListener('auth:expired', onAuthExpired);
  }, []);

  if (!authChecked) return <RouteLoading />;

  // 维护模式：所有页面（含登录页）非超管一律显示维护公告；超管登录后可在系统设置关闭
  if (site?.maintenance && (!currentUser || !(currentUser.roles ?? []).includes('super'))) {
    return <MaintenancePage site={site} />;
  }

  if (route.startsWith('/login')) {
    return <><LoginPage onLogin={setCurrentUser} toast={toast} site={site} /><Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} /></>;
  }

  // 忘记密码 / 重置密码 / 注册 / 激活：匿名独立页（token 来自邮件链接 query）
  if (route.startsWith('/forgot-password')) {
    return <><ForgotPasswordPage toast={toast} /><Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} /></>;
  }
  if (route.startsWith('/reset-password')) {
    const token = new URLSearchParams(route.split('?')[1] ?? '').get('token') ?? '';
    return <><ResetPasswordPage token={token} toast={toast} /><Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} /></>;
  }
  if (route.startsWith('/register')) {
    return <><RegisterPage openRegister={site?.openRegister ?? false} toast={toast} /><Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} /></>;
  }
  if (route.startsWith('/activate')) {
    const token = new URLSearchParams(route.split('?')[1] ?? '').get('token') ?? '';
    return <><ActivatePage token={token} toast={toast} /><Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} /></>;
  }
  if (route.startsWith('/verify-email')) {
    const token = new URLSearchParams(route.split('?')[1] ?? '').get('token') ?? '';
    return <><VerifyEmailPage token={token} toast={toast} /><Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} /></>;
  }

  if (!isKnownRoute(route)) {
    return (
      <>
        <AppShell
          user={currentUser}
          route={route}
          title="页面不存在"
          crumb="导航"
          onLogout={logout}
          onSearch={(keyword) => toast('info', keyword ? `搜索：${keyword}` : '请输入搜索关键字')}
        >
          <NotFoundPage />
        </AppShell>
        <Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
      </>
    );
  }

  // 1. 做题页(所有 scope: public / course / homework / exam / contest)
  const problemRoute = parseProblemRoute(route);
  if (problemRoute) {
    // 越权防护：作业/考试/课程内题目须登录（题面与提交均不应匿名可见）；公开题与比赛题匿名可看题面
    if (!currentUser && problemRoute.mode !== 'public' && problemRoute.mode !== 'contest') {
      return (
        <CardLike>
          <Lock style={{ width: 40, height: 40, color: 'var(--wa)' }} />
          <h2>请先登录</h2>
          <p>作业、考试与课程内题目需要登录后查看和作答。</p>
          <Button className="btn-primary" icon={<LogIn />} onClick={() => navigate('/login', { replace: true })}>前往登录</Button>
        </CardLike>
      );
    }
    return (
      <>
        <AppShell
          user={currentUser}
          route={route}
          title="题目"
          crumb="学习"
          onLogout={logout}
          onSearch={(keyword) => toast('info', keyword ? `搜索：${keyword}` : '请输入搜索关键字')}
          fullscreen
        >
          <ProblemSolvePage
            key={JSON.stringify([currentUser?.id, problemRoute.mode, problemRoute.contextId, problemRoute.problemId])}
            user={currentUser ?? GUEST_USER}
            problemId={problemRoute.problemId}
            toast={toast}
            mode={problemRoute.mode}
            contextId={problemRoute.contextId}
            courseId={problemRoute.courseId}
          />
        </AppShell>
        <Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
      </>
    );
  }

  if (!currentUser) {
    if (canAccessAnonymously(route)) {
      const meta = anonymousPageMeta(route);
      const anonymousContent = route === '/' || route.startsWith('/problems')
        ? <ProblemsPage user={null} toast={toast} />
        : route.startsWith('/submissions')
          ? <SubmissionsPage user={null} />
          : route.startsWith('/ranking')
            ? <RankingPage user={null} />
            : route.startsWith('/courses/browse')
              ? <CourseBrowsePage user={GUEST_USER} toast={toast} />
              : route.startsWith('/profile')
              ? <ProfilePage user={GUEST_USER} toast={toast} />
              : route.startsWith('/activities/')
                ? <ActivityDetailPage user={null} activityId={route.split('/')[2] ?? ''} toast={toast} />
                : route.startsWith('/activities')
                  ? <ActivitiesPage user={null} toast={toast} />
                  : route.startsWith('/contests') && !route.startsWith('/contests/')
                    ? <ContestsPage user={null} toast={toast} />
                    : route.startsWith('/practices') && !route.startsWith('/practices/')
                      ? <PracticeListPage user={null} toast={toast} />
                      : renderPage(route, GUEST_USER, toast);
      return (
        <>
          <AppShell
            user={null}
            route={route}
            title={meta.title}
            crumb={meta.crumb}
            onLogout={logout}
            onSearch={(keyword) => toast('info', keyword ? `搜索：${keyword}` : '请输入搜索关键字')}
          >
            {anonymousContent}
          </AppShell>
          <Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
        </>
      );
    }
    return <RouteLoading />;
  }

  // 2. 课程相关页面(课程详情、作业详情、考试详情)
  const courseRoute = parseCourseRoute(route);
  if (courseRoute) {
    const { courseId, subType, subId } = courseRoute;
    if (!subType) {
      // /courses/:id → 课程详情
      return (
        <>
          <AppShell user={currentUser} route={route} title="课程详情" crumb="学习" onLogout={logout} onSearch={(keyword) => toast('info', keyword ? `搜索：${keyword}` : '请输入搜索关键字')}>
            <CourseDetailPage user={currentUser} courseId={courseId} toast={toast} />
          </AppShell>
          <Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
        </>
      );
    }
    if (subType === 'homework' && subId) {
      // /courses/:id/homework/:hwId → 作业详情（真实后端）
      return (
        <>
          <AppShell user={currentUser} route={route} title="作业详情" crumb="学习" onLogout={logout} onSearch={(keyword) => toast('info', keyword ? `搜索：${keyword}` : '请输入搜索关键字')}>
            <AssignmentDetailPage user={currentUser} courseId={courseId} assignmentId={subId} toast={toast} />
          </AppShell>
          <Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
        </>
      );
    }
    if (subType === 'exam' && subId) {
      // /courses/:id/exam/:examId → 考试详情（复用比赛详情壳考试模式，题目列表+入场+倒计时）
      return (
        <>
          <AppShell user={currentUser} route={route} title="考试详情" crumb="学习" onLogout={logout} onSearch={(keyword) => toast('info', keyword ? `搜索：${keyword}` : '请输入搜索关键字')}>
            <CourseExamDetailPage user={currentUser} courseId={courseId} examId={subId} toast={toast} />
          </AppShell>
          <Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
        </>
      );
    }
  }

  const meta = pageMeta(route);
  const page = renderPage(route, currentUser, toast, setCurrentUser);
  const content = meta.capability && !hasCapability(currentUser, meta.capability)
    ? <PermissionDenied capability={meta.capability} />
    : page;

  return (
    <>
      <AppShell
        user={currentUser}
        route={route}
        title={meta.title}
        crumb={meta.crumb}
        onLogout={logout}
        onSearch={(keyword) => toast('info', keyword ? `搜索：${keyword}` : '请输入搜索关键字')}
      >
        {content}
      </AppShell>
      <Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
    </>
  );
}

const GUEST_USER: User = {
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

function canAccessAnonymously(route: string) {
  if (route === '/') return true; // 首页：未登录重定向到题库（见 redirect effect）
  if (route.startsWith('/problems')) return true;
  if (route.startsWith('/contests') || route.startsWith('/contest/')) return true;
  if (route.startsWith('/practices') || route.startsWith('/practice/')) return true;
  if (route.startsWith('/collections')) return true;
  if (route.startsWith('/ranking')) return true;
  if (route.startsWith('/submissions')) return true;
  if (route.startsWith('/courses/browse')) return true; // 课程浏览列表（详情页保持需登录）
  if (route.startsWith('/activities')) return true; // 活动中心(列表+详情)匿名可浏览,报名需登录
  if (route.startsWith('/profile')) return true; // 他人公开主页（KPI/提交/题解均为公开数据）
  return false;
}

function anonymousPageMeta(route: string): PageMeta {
  if (route === '/' || route.startsWith('/problems')) return { title: '题库', crumb: '学习' };
  if (route.startsWith('/contests') || route.startsWith('/contest/')) return { title: '比赛', crumb: '学习' };
  if (route.startsWith('/practices') || route.startsWith('/practice/')) return { title: '练习', crumb: '学习' };
  if (route.startsWith('/collections')) return { title: '练习合集', crumb: '学习' };
  if (route.startsWith('/ranking')) return { title: '排行榜', crumb: '学习' };
  if (route.startsWith('/submissions')) return { title: '提交中心', crumb: '学习' };
  if (route.startsWith('/courses/browse')) return { title: '课程', crumb: '学习' };
  if (route.startsWith('/activities')) return { title: '活动报名', crumb: '学习' };
  if (route.startsWith('/profile')) return { title: '个人主页', crumb: '个人' };
  return { title: 'EduOJ', crumb: '学习' };
}

function isKnownRoute(route: string) {
  if (route === '/' || route === '/login') return true;
  if (route.startsWith('/forgot-password') || route.startsWith('/reset-password')
    || route.startsWith('/register') || route.startsWith('/activate')) return true;
  if (route.startsWith('/problems')) return true;
  if (route.startsWith('/contests') || route.startsWith('/contest/')) return true;
  if (route.startsWith('/practices') || route.startsWith('/practice/')) return true;
  if (route.startsWith('/collections')) return true;
  if (route.startsWith('/courses') || route.startsWith('/course')) return true;
  if (route.startsWith('/homework') || route.startsWith('/homeworks')) return true;
  if (route.startsWith('/exam') || route.startsWith('/exams')) return true;
  if (route.startsWith('/ranking')) return true;
  if (route.startsWith('/submissions')) return true;
  if (route.startsWith('/profile')) return true;
  if (route.split('?')[0] === '/feedback') return true;
  if (route.startsWith('/favorites')) return true;
  if (route.startsWith('/notifications')) return true;
  if (route.startsWith('/activities')) return true;
  if (route.startsWith('/teacher')) return true;
  if (route.startsWith('/admin')) return true;
  if (route.startsWith('/super')) return true;
  return false;
}

/**
 * 课程路由解析 —— 统一处理课程详情、作业详情、考试详情
 *  - /courses/:id                      → { courseId }
 *  - /courses/:id/homework/:hwId      → { courseId, subType: 'homework', subId }
 *  - /courses/:id/exam/:examId         → { courseId, subType: 'exam', subId }
 */
function parseCourseRoute(route: string) {
  const path = route.split('?')[0].replace(/\/+$/, '');
  const parts = path.split('/').filter(Boolean);
  if (parts[0] !== 'courses' && parts[0] !== 'course') return null;
  if (!parts[1]) return null;
  // 全部课程浏览目录页（/courses/browse），不当作课程详情
  if (parts[1] === 'browse') return null;
  // 做题页(/courses/:id/problems/:pid、/courses/:id/homework/:hid/problems/:pid 等)不在此处处理
  if (parts.includes('problems')) return null;
  if (parts[2] === 'homework' && parts[3]) return { courseId: parts[1], subType: 'homework', subId: parts[3] };
  if (parts[2] === 'exam' && parts[3]) return { courseId: parts[1], subType: 'exam', subId: parts[3] };
  // 纯课程详情:/courses/:id (无子路由)
  if (parts.length === 2) return { courseId: parts[1] };
  return null;
}

/**
 * 做题页路由解析 —— 统一处理所有 scope 的做题页
 * 返回 { problemId, mode, contextId, courseId? }
 *  - /problems/:pid                                          → public
 *  - /courses/:cid/problems/:pid                             → course
 *  - /courses/:cid/homework/:hid/problems/:pid               → homework (courseId = cid)
 *  - /courses/:cid/exam/:eid/problems/:pid                   → exam (courseId = cid)
 *  - /contests/:cid/problems/:pid, /contest/:cid/problems/:pid → contest
 */
function parseProblemRoute(route: string) {
  const path = route.split('?')[0].replace(/\/+$/, '');
  const parts = path.split('/').filter(Boolean);
  const problemIndex = parts.lastIndexOf('problems');
  if (problemIndex < 0) return null;
  const problemId = parts[problemIndex + 1];
  if (!problemId) return null;
  if (problemIndex === 0) return { problemId, mode: 'public' };

  if (parts[0] === 'courses' && parts[1]) {
    const courseId = parts[1];
    if (parts[2] === 'homework' && parts[3] && parts[4] === 'problems') {
      return { problemId, mode: 'homework', contextId: parts[3], courseId };
    }
    if (parts[2] === 'exam' && parts[3] && parts[4] === 'problems') {
      return { problemId, mode: 'exam', contextId: parts[3], courseId };
    }
    if (parts[2] === 'problems') {
      return { problemId, mode: 'course', contextId: courseId };
    }
  }
  if ((parts[0] === 'contest' || parts[0] === 'contests') && parts[1] && parts[2] === 'problems') {
    return { problemId, mode: 'contest', contextId: parts[1] };
  }
  if ((parts[0] === 'practice' || parts[0] === 'practices') && parts[1] && parts[2] === 'problems') {
    return { problemId, mode: 'practice', contextId: parts[1] };
  }
  if ((parts[0] === 'homework' || parts[0] === 'homeworks') && parts[1] && parts[2] === 'problems') {
    return { problemId, mode: 'homework', contextId: parts[1] };
  }
  if ((parts[0] === 'exam' || parts[0] === 'exams') && parts[1] && parts[2] === 'problems') {
    return { problemId, mode: 'exam', contextId: parts[1] };
  }
  return null;
}

function pageMeta(route: string): PageMeta {
  const path = route.split('?')[0];
  if (path === '/') return { title: '工作台', crumb: '学习' };
  if (path.startsWith('/problems')) return { title: '题库', crumb: '学习', capability: 'problem.list.public' };
  if (path.startsWith('/contests/') || path.startsWith('/contest/')) return { title: '比赛详情', crumb: '比赛', capability: 'contest.list.public' };
  if (path.startsWith('/contests')) return { title: '比赛', crumb: '学习', capability: 'contest.list.public' };
  if (path.startsWith('/practices/') || path.startsWith('/practice/')) return { title: '练习详情', crumb: '练习', capability: 'practice.list.public' };
  if (path.startsWith('/practices')) return { title: '练习', crumb: '学习', capability: 'practice.list.public' };
  if (path.startsWith('/collections/')) return { title: '合集详情', crumb: '练习', capability: 'practice.list.public' };
  if (path.startsWith('/collections')) return { title: '练习合集', crumb: '学习', capability: 'practice.list.public' };
  if (path.startsWith('/homework')) return { title: '作业', crumb: '学习', capability: 'homework.read.joined' };
  if (path === '/courses/browse') return { title: '全部课程', crumb: '学习', capability: 'course.read.joined' };
  if (path.startsWith('/course')) return { title: '我的课程', crumb: '学习', capability: 'course.read.joined' };
  if (path.startsWith('/courses/')) return { title: '课程详情', crumb: '学习', capability: 'course.read.joined' };
  if (path.startsWith('/ranking')) return { title: '排行榜', crumb: '学习' };
  if (path.startsWith('/submissions')) return { title: '提交中心', crumb: '学习' };
  if (path.startsWith('/profile')) return { title: '个人主页', crumb: '学习', capability: 'profile.read.own' };
  if (path.startsWith('/favorites')) return { title: '我的收藏', crumb: '学习' };
  if (path.startsWith('/notifications')) return { title: '通知中心', crumb: '学习' };

  if (path.startsWith('/teacher/problems/') && path.endsWith('/edit')) return { title: '编辑题目', crumb: '教师', capability: 'problem.course.create' };
  if (path === '/teacher/problems/new') return { title: '新建题目', crumb: '教师', capability: 'problem.course.create' };
  if (path.startsWith('/teacher/courses/') && path.includes('/assignments/')) return { title: '编辑作业', crumb: '教师', capability: 'homework.update.own' };
  if (path.startsWith('/teacher/courses/') && path.split('/').length > 3) return { title: '课程管理', crumb: '教师', capability: 'course.update.own' };
  if (path.startsWith('/teacher/courses')) return { title: '我的课程', crumb: '教师', capability: 'course.create.own' };
  if (path.startsWith('/teacher/problems')) return { title: '教师题目', crumb: '教师', capability: 'problem.course.create' };
  if (path.startsWith('/admin/contests/') && path.includes('/problems/')) return { title: '编辑比赛题', crumb: '出题管理', capability: 'contest.create.own' };
  if (path.startsWith('/admin/practices/') && path.includes('/problems/')) return { title: '编辑练习题', crumb: '出题管理', capability: 'practice.create.own' };
  if (path.startsWith('/admin/problems/') && path.endsWith('/edit')) return { title: '编辑题目', crumb: '出题管理', capability: 'problem.create.own' };
  if (path === '/admin/problems/new') return { title: '新建题目', crumb: '出题管理', capability: 'problem.create.own' };
  if (path.startsWith('/admin/problems')) return { title: '管理员题目', crumb: '出题管理', capability: 'problem.create.own' };
  if (path.startsWith('/admin/contests')) return { title: '我的比赛', crumb: '出题管理', capability: 'contest.create.own' };
  if (path.startsWith('/admin/collections/') && path.endsWith('/edit')) return { title: '编辑合集', crumb: '出题管理', capability: 'practice.update.own' };
  if (path === '/admin/collections/new') return { title: '新建合集', crumb: '出题管理', capability: 'practice.create.own' };
  if (path.startsWith('/admin/collections')) return { title: '合集管理', crumb: '出题管理', capability: 'practice.update.own' };
  if (path === '/feedback') return { title: '问题反馈', crumb: '学习' };
  if (path === '/super/feedback') return { title: '反馈管理', crumb: '超级管理员', capability: 'system.config.manage' };
  if (path.startsWith('/super/users')) return { title: '用户管理', crumb: '超级管理员', capability: 'user.list.all' };
  if (path.startsWith('/super/contests/') && path.includes('/problems/')) return { title: '编辑比赛题', crumb: '超级管理员', capability: 'contest.manage.all' };
  if (path.startsWith('/super/practices/') && path.includes('/problems/')) return { title: '编辑练习题', crumb: '超级管理员', capability: 'practice.manage.all' };
  if (path.startsWith('/super/problems/') && path.endsWith('/edit')) return { title: '编辑题目', crumb: '超级管理员', capability: 'problem.manage.all' };
  if (path.startsWith('/super/problems')) return { title: '全站题目', crumb: '超级管理员', capability: 'problem.manage.all' };
  if (path.startsWith('/super/announcements')) return { title: '公告管理', crumb: '超级管理员', capability: 'system.config.manage' };
  if (path.startsWith('/super/contests')) return { title: '全站比赛', crumb: '超级管理员', capability: 'contest.manage.all' };
  if (path.startsWith('/super/collections/') && path.endsWith('/edit')) return { title: '编辑合集', crumb: '超级管理员', capability: 'practice.manage.all' };
  if (path.startsWith('/super/collections')) return { title: '全站合集', crumb: '超级管理员', capability: 'practice.manage.all' };
  if (path.startsWith('/super/courses/') && path.includes('/assignments/')) return { title: '编辑作业', crumb: '超级管理员', capability: 'course.manage.all' };
  if (path.startsWith('/super/courses/') && path.split('/').length > 3) return { title: '课程管理', crumb: '超级管理员', capability: 'course.manage.all' };
  if (path.startsWith('/super/courses')) return { title: '全站课程', crumb: '超级管理员', capability: 'course.manage.all' };
  if (path.startsWith('/super/system')) return { title: '系统设置', crumb: '超级管理员', capability: 'system.config.manage' };
  if (path.startsWith('/super/activities')) return { title: '活动管理', crumb: '超级管理员', capability: 'activity.manage.own' };
  if (path.startsWith('/activities')) return { title: '活动报名', crumb: '学习', capability: 'activity.list.public' };
  return { title: '工作台', crumb: '学习' };
}

function renderPage(route: string, user: User, toast: (type: Toast['type'], message: string) => void, onUserChanged?: (u: User) => void) {
  const path = route.split('?')[0];
  const problemEditorRoute = parseProblemEditorRoute(route);
  if (problemEditorRoute) {
    return (
      <ProblemEditPage
        user={user}
        toast={toast}
        scope={problemEditorRoute.scope}
        problemId={problemEditorRoute.problemId}
        manageScope={problemEditorRoute.manageScope}
        createContext={problemEditorRoute.createContext}
      />
    );
  }
  if (path === '/') return <StudentDashboard user={user} toast={toast} />;
  if (path.startsWith('/problems')) return <ProblemsPage user={user} toast={toast} />;
  if (path.startsWith('/contests/') || path.startsWith('/contest/')) return <ContestDetailPage user={user} contestId={path.split('/')[2] || 'ct-week7'} toast={toast} />;
  if (path.startsWith('/contests')) return <ContestsPage user={user} toast={toast} />;
  if (path.startsWith('/practices/') || path.startsWith('/practice/')) return <PracticeDetailPage user={user} practiceId={path.split('/')[2] ?? ''} toast={toast} />;
  if (path.startsWith('/practices')) return <PracticeListPage user={user} toast={toast} />;
  if (path.startsWith('/collections/')) return <PracticeCollectionDetailPage user={user} collectionId={path.split('/')[2] ?? ''} toast={toast} />;
  if (path.startsWith('/collections')) return <PracticeCollectionListPage user={user} toast={toast} />;
  if (path.startsWith('/activities/')) return <ActivityDetailPage user={user} activityId={path.split('/')[2] ?? ''} toast={toast} />;
  if (path === '/activities') return <ActivitiesPage user={user} toast={toast} />;
  if (path === '/courses/browse') return <CourseBrowsePage user={user} toast={toast} />;
  if (path.startsWith('/courses')) return <CourseListPage user={user} toast={toast} />;
  if (path.startsWith('/course/')) return <CourseDetailPage user={user} courseId={path.split('/')[2] ?? ''} toast={toast} />;
  if (path.startsWith('/course')) return <CourseListPage user={user} toast={toast} />;
  if (path.startsWith('/ranking')) return <RankingPage user={user} />;
  if (path.startsWith('/submissions')) return <SubmissionsPage user={user} />;
  // 旧式独立作业/考试路由（提交中心跳转、历史链接）：课程内作业/考试须从课程进入，给出引导而非误挂工作台
  if (path.startsWith('/homework') || path.startsWith('/homeworks')
    || path.startsWith('/exam') || path.startsWith('/exams')) {
    return <HomeworkExamRedirect />;
  }
  if (path.startsWith('/profile')) return <ProfilePage user={user} toast={toast} onUserChanged={onUserChanged} />;
  if (path.startsWith('/favorites')) return <FavoritesPage user={user} toast={toast} />;
  if (path.startsWith('/notifications')) return <NotificationsPage user={user} toast={toast} />;
  if (path.startsWith('/teacher/courses/') && path.includes('/assignments/')) {
    const parts = path.split('/');
    return <AssignmentEditPage key={[user.id, parts[1], parts[3], parts[5]].join('/')} user={user} toast={toast} courseId={parts[3] ?? ''} assignmentId={parts[5] ?? ''} />;
  }
  if (path === '/teacher/courses/new') return <CourseEditPage user={user} courseId="new" toast={toast} />;
  if (path.startsWith('/teacher/courses/') && path.endsWith('/edit')) return <CourseEditPage user={user} courseId={path.split('/')[3] ?? ''} toast={toast} />;
  if (path.startsWith('/teacher/courses/') && path.split('/').length > 3) return <CourseEditPage user={user} courseId={path.split('/')[3] ?? ''} toast={toast} />;
  if (path.startsWith('/teacher/courses')) return <TeacherCoursesPage user={user} toast={toast} />;
  if (path.startsWith('/teacher/problems')) return <TeacherProblemsPage user={user} toast={toast} />;
  if (path.startsWith('/admin/problems')) return <AdminProblemsPage user={user} toast={toast} />;
  if (path === '/admin/contests/new') return <ContestEditPage user={user} contestId="new" toast={toast} />;
  if (path.startsWith('/admin/contests/') && path.endsWith('/edit')) return <ContestEditPage user={user} contestId={path.split('/')[3] ?? ''} toast={toast} />;
  if (path.startsWith('/admin/contests')) return <AdminContestsPage user={user} toast={toast} />;
  if (path === '/admin/practices/new') return <PracticeEditPage user={user} practiceId="new" toast={toast} />;
  if (path.startsWith('/admin/practices/') && path.endsWith('/edit')) return <PracticeEditPage user={user} practiceId={path.split('/')[3] ?? ''} toast={toast} />;
  if (path.startsWith('/admin/practices')) return <PracticeAdminPage user={user} toast={toast} />;
  if (path === '/admin/collections/new') return <PracticeCollectionEditPage user={user} collectionId="new" toast={toast} />;
  if (path.startsWith('/admin/collections/') && path.endsWith('/edit')) return <PracticeCollectionEditPage user={user} collectionId={path.split('/')[3] ?? ''} toast={toast} />;
  if (path.startsWith('/admin/collections')) return <PracticeCollectionAdminPage user={user} toast={toast} />;
  if (path === '/feedback' || path === '/super/feedback') return <FeedbackPage key={user.id + path} manage={path === '/super/feedback'} toast={toast} />;
  if (path.startsWith('/super/users')) return <SuperUsersPage user={user} toast={toast} />;
  if (path.startsWith('/super/problems')) return <SuperProblemsPage user={user} toast={toast} />;
  if (path.startsWith('/super/announcements')) return <AnnouncementManagePage user={user} toast={toast} />;
  if (path.startsWith('/super/contests/') && path.endsWith('/edit')) return <ContestEditPage user={user} contestId={path.split('/')[3] ?? ''} toast={toast} superMode />;
  if (path.startsWith('/super/contests')) return <AdminContestsPage user={user} toast={toast} superMode />;
  if (path.startsWith('/super/practices/') && path.endsWith('/edit')) return <PracticeEditPage user={user} practiceId={path.split('/')[3] ?? ''} toast={toast} superMode />;
  if (path.startsWith('/super/practices')) return <PracticeAdminPage user={user} toast={toast} superMode />;
  if (path.startsWith('/super/collections/') && path.endsWith('/edit')) return <PracticeCollectionEditPage user={user} collectionId={path.split('/')[3] ?? ''} toast={toast} superMode />;
  if (path.startsWith('/super/collections')) return <PracticeCollectionAdminPage user={user} toast={toast} superMode />;
  if (path.startsWith('/super/courses/') && path.includes('/assignments/')) {
    const parts = path.split('/');
    return <AssignmentEditPage key={[user.id, parts[1], parts[3], parts[5]].join('/')} user={user} toast={toast} courseId={parts[3] ?? ''} assignmentId={parts[5] ?? ''} superMode />;
  }
  if (path.startsWith('/super/courses/') && path.endsWith('/edit')) return <CourseEditPage user={user} courseId={path.split('/')[3] ?? ''} toast={toast} superMode />;
  if (path.startsWith('/super/courses/') && path.split('/').length > 3) return <CourseEditPage user={user} courseId={path.split('/')[3] ?? ''} toast={toast} superMode />;
  if (path.startsWith('/super/courses')) return <SuperCoursesPage user={user} toast={toast} />;
  if (path.startsWith('/super/system')) return <SuperSystemPage user={user} toast={toast} />;
  if (path === '/super/activities/new') return <ActivityEditPage user={user} activityId="new" toast={toast} />;
  if (path.startsWith('/super/activities/') && path.endsWith('/edit')) return <ActivityEditPage user={user} activityId={path.split('/')[3] ?? ''} toast={toast} />;
  if (path.startsWith('/super/activities/') && path.endsWith('/registrations')) return <ActivityRegistrationsPage user={user} activityId={path.split('/')[3] ?? ''} toast={toast} />;
  if (path.startsWith('/super/activities')) return <ActivityManagePage user={user} toast={toast} />;
  if (!isKnownRoute(route)) return <NotFoundPage />;
  return <StudentDashboard user={user} toast={toast} />;
}

function PermissionDenied({ capability }: { capability: Capability }) {
  return (
    <CardLike>
      <ShieldAlertIcon />
      <h2>没有访问权限</h2>
      <p>当前账号缺少能力：<code>{capability}</code>。请切换到拥有该能力的角色，或联系超级管理员授权。</p>
      <AppLink className="btn btn-primary" href="/"><ArrowLeft size={16} /> 返回工作台</AppLink>
    </CardLike>
  );
}

function NotFoundPage() {
  return <ResourceNotFound />;
}

/** 路由切换/登录校验的轻量加载态：仅居中小转圈，避免大卡片闪烁干扰。 */
function RouteLoading() {
  return <LoadingIndicator />;
}

function LoginPage({ onLogin, toast, site }: {
  onLogin: (user: User) => void;
  toast: (type: Toast['type'], message: string) => void;
  site: PublicSiteInfo | null | undefined;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [captchaVerification, setCaptchaVerification] = useState('');
  const [captchaReset, setCaptchaReset] = useState(0);
  const [remember, setRemember] = useState(false);
  const brandName = site?.siteName?.trim() || 'EduOJ';
  const brandParts = splitBrand(brandName);
  const brandNameRef = useRef<HTMLSpanElement>(null);
  const [brandSize, setBrandSize] = useState(17);
  // 按登录页品牌区实际可用宽度计算站名字号（中文 1em / ASCII 0.62em），保证完整显示
  useLayoutEffect(() => {
    const brand = brandNameRef.current?.closest('.brand') as HTMLElement | null;
    if (!brand) return;
    setBrandSize(fitBrandFontSize(brandName, Math.max(200, brand.clientWidth - 30 - 10 - 2)));
  }, [brandName]);

  /** 按用户主角色跳转对应工作台(05 §2.1:角色由账号决定,不由前端选择)。对齐 renderPage() 路由。 */
  function redirectForRole(role: Role) {
    if (role === 'teacher') navigate('/teacher', { replace: true });
    else if (role === 'admin') navigate('/admin', { replace: true });
    else if (role === 'super') navigate('/super/system', { replace: true });
    else navigate('/', { replace: true });
  }

  async function login() {
    if (!username.trim() || !password) {
      toast('error', '请输入账号和密码');
      return;
    }
    if (!captchaVerification) {
      toast('error', '请先完成滑动验证');
      return;
    }
    setLoading(true);
    try {
      const user = await session.login(username.trim(), password, captchaVerification, remember);
      onLogin(user);
      toast('success', `已登录：${displayName(user)}`);
      // 登录态失效时记录了来源页则回跳（做题/比赛途中被踢时找回现场）
      const redirectTo = sessionStorage.getItem(AUTH_REDIRECT_KEY);
      if (redirectTo) {
        sessionStorage.removeItem(AUTH_REDIRECT_KEY);
        navigate(redirectTo, { replace: true });
        return;
      }
      redirectForRole((user.roles && user.roles[0]) || 'user');
    } catch (error) {
      // 登录失败（含验证码过期/已用）刷新滑块，作废上一次结果
      setCaptchaReset((n) => n + 1);
      setCaptchaVerification('');
      toast('error', error instanceof ApiError ? error.message : '登录失败，请稍后再试');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <section className="login-intro">
          <AppLink
            className="brand"
            href="/"
            onClick={(e) => { e.preventDefault(); navigate('/'); }}
          >
            <span className="mark">{site?.logoUrl ? <img src={site.logoUrl} alt="logo" /> : <Braces />}</span>
            {site === undefined ? <span className="brand-skeleton" aria-hidden /> : (
              <span className="name" ref={brandNameRef} style={{ fontSize: brandSize }}>
                {brandParts.accent ? <><span>{brandParts.prefix}</span><span>{brandParts.accent}</span></> : brandParts.prefix}
              </span>
            )}
          </AppLink>
          <h1>{site?.subtitle?.trim() || '在线评测与教学一体化平台'}</h1>
          <p>从公开刷题、课程作业、比赛训练到教学统计，统一账号和统一权限边界。</p>
        </section>
        <section className="login-form">
          <div className="login-title">
            <h2>登录</h2>
            <AppLink className="skip-login" href="/problems" onClick={(e) => { e.preventDefault(); navigate('/problems'); }}>暂不登录 ›</AppLink>
          </div>
          <div className="field">
            <label>账号</label>
            <div className="input-suffix">
              <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="账号 / 邮箱" autoFocus />
              <span className="input-suffix-icon"><UserIcon size={16} /></span>
            </div>
          </div>
          <div className="field">
            <label>密码</label>
            <div className="input-suffix">
              <input className="input" type={passwordVisible ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="请输入密码" onKeyDown={(e) => e.key === 'Enter' && login()} />
              <button className="input-suffix-btn" type="button" aria-label={passwordVisible ? '隐藏密码' : '显示密码'} onClick={() => setPasswordVisible(!passwordVisible)}>
                {passwordVisible ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
          <label className="login-remember">
            <input
              type="checkbox"
              className="login-remember-input"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            <span className="login-remember-box" aria-hidden="true">
              <svg className="login-remember-check" viewBox="0 0 12 10" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M1.5 5.5 4.5 8.5 10.5 2" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="login-remember-text">记住我（30 天免登录）</span>
          </label>
          <SliderCaptcha onSuccess={setCaptchaVerification} resetKey={captchaReset} />
          <Button className="btn-primary btn-lg btn-block" disabled={loading} icon={<LogIn />} onClick={login}>{loading ? '登录中' : '登录'}</Button>
          <Button className="btn-ghost btn-lg btn-block mt-12" icon={<Shield />} onClick={() => toast('info','SSO 接入开发中,请使用账号密码登录')}>使用校园统一身份认证登录</Button>
          <div className="login-foot">
            <AppLink href="/forgot-password" onClick={(e) => { e.preventDefault(); navigate('/forgot-password'); }}>忘记密码？</AppLink>
            {site?.openRegister ? (
              <>
                <span className="dot">·</span>
                <AppLink href="/register" onClick={(e) => { e.preventDefault(); navigate('/register'); }}>注册账号</AppLink>
              </>
            ) : null}
          </div>
        </section>
      </div>
      {(site?.icp || site?.copyright) ? (
        <footer className="login-meta">
          {site.icp ? <span>{site.icp}</span> : null}
          {site.copyright ? <span>{site.copyright}</span> : null}
        </footer>
      ) : null}
    </div>
  );
}

/** 维护模式页：site.maintenance 开启且非超管时展示（公告内容支持 Markdown） */
function MaintenancePage({ site }: { site: PublicSiteInfo }) {
  return (
    <div className="login-page">
      <div className="maintenance-card">
        <span className="mark">{site.logoUrl ? <img src={site.logoUrl} alt="logo" /> : <Braces />}</span>
        <h2>{site.siteName || '系统维护中'}</h2>
        <RichText text={site.maintenanceNotice?.trim() || '平台正在进行维护升级，请稍后再试。'} />
        <small className="muted">如有紧急问题，请联系平台管理员。</small>
      </div>
    </div>
  );
}

function CardLike({ children }: { children: React.ReactNode }) {
  return <div className="card card-pad" style={{ maxWidth: 620, margin: '60px auto', textAlign: 'center', display: 'grid', gap: 12, justifyItems: 'center' }}>{children}</div>;
}

/** 旧式 /homework /exam 独立路由引导页：课程内作业/考试须从课程进入 */
function HomeworkExamRedirect() {
  return (
    <CardLike>
      <Braces style={{ width: 44, height: 44, color: 'var(--brand)' }} />
      <h2>请从课程进入</h2>
      <p>作业与考试在课程内进行，提交记录暂不支持直接跳回题目页。请先进入对应课程查看作业/考试。</p>
      <div style={{ display: 'flex', gap: 12 }}>
        <AppLink className="btn btn-primary" href="/courses/browse">前往课程</AppLink>
        <AppLink className="btn btn-ghost" href="/submissions"><ArrowLeft size={16} /> 返回提交中心</AppLink>
      </div>
    </CardLike>
  );
}

function ShieldAlertIcon() {
  return <Shield style={{ width: 44, height: 44, color: 'var(--wa)' }} />;
}
