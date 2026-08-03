import {
  Braces,
  Eye,
  Lock,
  LogIn,
  Shield,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError } from '../shared/api';
import { session } from '../shared/auth';
import { AppShell, Button, EmptyState, Toasts } from '../shared/ui';
import {
  StudentDashboard,
} from '../features/dashboard';
import { ProblemsPage, ProblemSolvePage, TeacherProblemsPage, AdminProblemsPage, SuperProblemsPage, ProblemEditPage } from '../features/problems';
import { ContestsPage, ContestDetailPage, AdminContestsPage, ContestEditPage } from '../features/contests';
import { HomeworkPage, TeacherHomeworkPage } from '../features/homework';
import { CourseListPage, CourseDetailPage, SuperCoursesPage, TeacherCoursesPage, AssignmentManagePage, AssignmentDetailPage, CourseEditPage, AssignmentEditPage } from '../features/courses';
import { SuperUsersPage } from '../features/users';
import { SuperSystemPage } from '../features/system';
import { ProfilePage } from '../features/profile';
import { RankingPage } from '../features/ranking';
import { SubmissionsPage } from '../features/submissions/SubmissionsPage';
import { hasCapability } from '../shared/auth';
import { currentAppRoute, navigate } from '../shared/lib/router';
import type { Capability, Role, Toast, User } from '../shared/types';
import { parseProblemEditorRoute } from '../features/problems/editorRoutes';

/** 演示模式账号提示(仅作为输入框 placeholder,不再决定登录账号)。 */
const DEMO_ACCOUNTS = '演示账号:super / 密码:admin123';

type PageMeta = { title: string; crumb: string; capability?: Capability };

export function App() {
  const [route, setRoute] = useState(currentAppRoute());
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    const onRouteChange = () => setRoute(currentAppRoute());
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

  useEffect(() => {
    if (!authChecked || currentUser || route.startsWith('/login') || !isKnownRoute(route) || canAccessAnonymously(route)) return;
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

  if (!authChecked) return <EmptyState title="正在进入 EduOJ" detail="正在校验登录状态。" />;

  if (route.startsWith('/login')) {
    return <><LoginPage onLogin={setCurrentUser} toast={toast} /><Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} /></>;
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
      const anonymousContent = route.startsWith('/problems')
        ? <ProblemsPage user={null} toast={toast} />
        : route.startsWith('/submissions')
          ? <SubmissionsPage user={null} />
          : route.startsWith('/ranking')
            ? <RankingPage user={null} />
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
    return <EmptyState title="正在进入 EduOJ" detail="未登录，正在跳转到登录页。" />;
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
            <AssignmentDetailPage user={currentUser} courseId={courseId} assignmentId={subId} mode="homework" toast={toast} />
          </AppShell>
          <Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
        </>
      );
    }
    if (subType === 'exam' && subId) {
      // /courses/:id/exam/:examId → 考试详情（真实后端，题目列表+入场）
      return (
        <>
          <AppShell user={currentUser} route={route} title="考试详情" crumb="学习" onLogout={logout} onSearch={(keyword) => toast('info', keyword ? `搜索：${keyword}` : '请输入搜索关键字')}>
            <AssignmentDetailPage user={currentUser} courseId={courseId} assignmentId={subId} mode="exam" toast={toast} />
          </AppShell>
          <Toasts toasts={toasts} onClose={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
        </>
      );
    }
  }

  const meta = pageMeta(route);
  const page = renderPage(route, currentUser, toast);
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
  if (route.startsWith('/problems')) return true;
  if (route.startsWith('/contests') || route.startsWith('/contest/')) return true;
  if (route.startsWith('/ranking')) return true;
  if (route.startsWith('/submissions')) return true;
  return false;
}

function anonymousPageMeta(route: string): PageMeta {
  if (route.startsWith('/problems')) return { title: '题库', crumb: '学习' };
  if (route.startsWith('/contests') || route.startsWith('/contest/')) return { title: '比赛', crumb: '学习' };
  if (route.startsWith('/ranking')) return { title: '排行榜', crumb: '学习' };
  if (route.startsWith('/submissions')) return { title: '提交中心', crumb: '学习' };
  return { title: 'EduOJ', crumb: '学习' };
}

function isKnownRoute(route: string) {
  if (route === '/' || route === '/login') return true;
  if (route.startsWith('/problems')) return true;
  if (route.startsWith('/contests') || route.startsWith('/contest/')) return true;
  if (route.startsWith('/courses') || route.startsWith('/course')) return true;
  if (route.startsWith('/homework') || route.startsWith('/homeworks')) return true;
  if (route.startsWith('/exam') || route.startsWith('/exams')) return true;
  if (route.startsWith('/ranking')) return true;
  if (route.startsWith('/submissions')) return true;
  if (route.startsWith('/profile')) return true;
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
  if (path.startsWith('/homework')) return { title: '作业', crumb: '学习', capability: 'homework.read.joined' };
  if (path.startsWith('/course')) return { title: '我的课程', crumb: '学习', capability: 'course.read.joined' };
  if (path.startsWith('/courses/')) return { title: '课程详情', crumb: '学习', capability: 'course.read.joined' };
  if (path.startsWith('/ranking')) return { title: '排行榜', crumb: '学习' };
  if (path.startsWith('/submissions')) return { title: '提交中心', crumb: '学习' };
  if (path.startsWith('/profile')) return { title: '个人主页', crumb: '学习', capability: 'profile.read.own' };
  if (path.startsWith('/teacher/problems/') && path.endsWith('/edit')) return { title: '编辑题目', crumb: '教师', capability: 'problem.course.create' };
  if (path === '/teacher/problems/new') return { title: '新建题目', crumb: '教师', capability: 'problem.course.create' };
  if (path.startsWith('/teacher/courses/') && path.includes('/assignments/')) return { title: '编辑作业', crumb: '教师', capability: 'homework.update.own' };
  if (path.startsWith('/teacher/courses/') && path.split('/').length > 3) return { title: '课程管理', crumb: '教师', capability: 'course.update.own' };
  if (path.startsWith('/teacher/courses')) return { title: '我的课程', crumb: '教师', capability: 'course.create.own' };
  if (path.startsWith('/teacher/problems')) return { title: '我的题目', crumb: '教师', capability: 'problem.course.create' };
  if (path.startsWith('/teacher/homework')) return { title: '作业与批改', crumb: '教师', capability: 'homework.create.own' };
  if (path.startsWith('/admin/contests/') && path.includes('/problems/')) return { title: '编辑比赛题', crumb: '出题管理', capability: 'contest.create.own' };
  if (path.startsWith('/admin/problems/') && path.endsWith('/edit')) return { title: '编辑题目', crumb: '出题管理', capability: 'problem.create.own' };
  if (path === '/admin/problems/new') return { title: '新建题目', crumb: '出题管理', capability: 'problem.create.own' };
  if (path.startsWith('/admin/problems')) return { title: '我的题目', crumb: '出题管理', capability: 'problem.create.own' };
  if (path.startsWith('/admin/contests')) return { title: '我的比赛', crumb: '出题管理', capability: 'contest.create.own' };
  if (path.startsWith('/super/users')) return { title: '用户管理', crumb: '超级管理员', capability: 'user.list.all' };
  if (path.startsWith('/super/contests/') && path.includes('/problems/')) return { title: '编辑比赛题', crumb: '超级管理员', capability: 'contest.manage.all' };
  if (path.startsWith('/super/problems/') && path.endsWith('/edit')) return { title: '编辑题目', crumb: '超级管理员', capability: 'problem.manage.all' };
  if (path.startsWith('/super/problems')) return { title: '全站题目', crumb: '超级管理员', capability: 'problem.manage.all' };
  if (path.startsWith('/super/contests')) return { title: '全站比赛', crumb: '超级管理员', capability: 'contest.manage.all' };
  if (path.startsWith('/super/courses/') && path.includes('/assignments/')) return { title: '编辑作业', crumb: '超级管理员', capability: 'course.manage.all' };
  if (path.startsWith('/super/courses/') && path.split('/').length > 3) return { title: '课程管理', crumb: '超级管理员', capability: 'course.manage.all' };
  if (path.startsWith('/super/courses')) return { title: '全站课程', crumb: '超级管理员', capability: 'course.manage.all' };
  if (path.startsWith('/super/system')) return { title: '系统设置', crumb: '超级管理员', capability: 'system.config.manage' };
  return { title: '工作台', crumb: '学习' };
}

function renderPage(route: string, user: User, toast: (type: Toast['type'], message: string) => void) {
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
  if (path.startsWith('/courses')) return <CourseListPage user={user} toast={toast} />;
  if (path.startsWith('/course/')) return <CourseDetailPage user={user} courseId={path.split('/')[2] ?? ''} toast={toast} />;
  if (path.startsWith('/course')) return <CourseListPage user={user} toast={toast} />;
  if (path.startsWith('/ranking')) return <RankingPage user={user} />;
  if (path.startsWith('/submissions')) return <SubmissionsPage user={user} />;
  if (path.startsWith('/profile')) return <ProfilePage user={user} />;
  if (path.startsWith('/teacher/courses/') && path.includes('/assignments/')) {
    const parts = path.split('/');
    return <AssignmentEditPage user={user} toast={toast} courseId={parts[3] ?? ''} assignmentId={parts[5] ?? ''} />;
  }
  if (path === '/teacher/courses/new') return <CourseEditPage user={user} courseId="new" toast={toast} />;
  if (path.startsWith('/teacher/courses/') && path.endsWith('/edit')) return <CourseEditPage user={user} courseId={path.split('/')[3] ?? ''} toast={toast} />;
  if (path.startsWith('/teacher/courses/') && path.split('/').length > 3) return <CourseEditPage user={user} courseId={path.split('/')[3] ?? ''} toast={toast} />;
  if (path.startsWith('/teacher/courses')) return <TeacherCoursesPage user={user} toast={toast} />;
  if (path.startsWith('/teacher/problems')) return <TeacherProblemsPage user={user} toast={toast} />;
  if (path.startsWith('/teacher/homework')) return <TeacherHomeworkPage user={user} toast={toast} />;
  if (path.startsWith('/admin/problems')) return <AdminProblemsPage user={user} toast={toast} />;
  if (path === '/admin/contests/new') return <ContestEditPage user={user} contestId="new" toast={toast} />;
  if (path.startsWith('/admin/contests/') && path.endsWith('/edit')) return <ContestEditPage user={user} contestId={path.split('/')[3] ?? ''} toast={toast} />;
  if (path.startsWith('/admin/contests')) return <AdminContestsPage user={user} toast={toast} />;
  if (path.startsWith('/super/users')) return <SuperUsersPage user={user} toast={toast} />;
  if (path.startsWith('/super/problems')) return <SuperProblemsPage user={user} toast={toast} />;
  if (path.startsWith('/super/contests/') && path.endsWith('/edit')) return <ContestEditPage user={user} contestId={path.split('/')[3] ?? ''} toast={toast} superMode />;
  if (path.startsWith('/super/contests')) return <AdminContestsPage user={user} toast={toast} superMode />;
  if (path.startsWith('/super/courses/') && path.includes('/assignments/')) {
    const parts = path.split('/');
    return <AssignmentEditPage user={user} toast={toast} courseId={parts[3] ?? ''} assignmentId={parts[5] ?? ''} superMode />;
  }
  if (path.startsWith('/super/courses/') && path.endsWith('/edit')) return <CourseEditPage user={user} courseId={path.split('/')[3] ?? ''} toast={toast} superMode />;
  if (path.startsWith('/super/courses/') && path.split('/').length > 3) return <CourseEditPage user={user} courseId={path.split('/')[3] ?? ''} toast={toast} superMode />;
  if (path.startsWith('/super/courses')) return <SuperCoursesPage user={user} toast={toast} />;
  if (path.startsWith('/super/system')) return <SuperSystemPage user={user} toast={toast} />;
  if (!isKnownRoute(route)) return <NotFoundPage />;
  return <StudentDashboard user={user} toast={toast} />;
}

function PermissionDenied({ capability }: { capability: Capability }) {
  return (
    <CardLike>
      <ShieldAlertIcon />
      <h2>没有访问权限</h2>
      <p>当前账号缺少能力：<code>{capability}</code>。请切换到拥有该能力的角色，或联系超级管理员授权。</p>
      <a className="btn btn-primary" href="/">返回工作台</a>
    </CardLike>
  );
}

function NotFoundPage() {
  return (
    <CardLike>
      <ShieldAlertIcon />
      <h2>页面不存在</h2>
      <p>当前地址没有对应页面。请检查链接，或返回首页、题库继续操作。</p>
      <div style={{ display: 'flex', gap: 12 }}>
        <a className="btn btn-ghost" href="/">返回首页</a>
        <a className="btn btn-primary" href="/problems">返回题库</a>
      </div>
    </CardLike>
  );
}

function LoginPage({ onLogin, toast }: { onLogin: (user: User) => void; toast: (type: Toast['type'], message: string) => void }) {
  const [username, setUsername] = useState('super');
  const [password, setPassword] = useState('admin123');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [loading, setLoading] = useState(false);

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
    setLoading(true);
    try {
      const user = await session.login(username.trim(), password);
      onLogin(user);
      toast('success', `已登录：${user.realName}`);
      redirectForRole(user.role);
    } catch (error) {
      toast('error', error instanceof ApiError ? error.message : '登录失败，请稍后再试');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <section className="login-intro">
          <div className="brand"><span className="mark"><Braces /></span><span className="name">Edu<span>OJ</span></span></div>
          <h1>在线评测与教学一体化平台</h1>
          <p>从公开刷题、课程作业、比赛训练到教学统计，统一账号和统一权限边界。</p>
        </section>
        <section className="login-form">
          <h2>登录</h2>
          <p className="muted">{DEMO_ACCOUNTS}</p>
          <div className="field">
            <label>账号</label>
            <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="学号 / 用户名 / 邮箱" autoFocus />
          </div>
          <div className="field">
            <label>密码</label>
            <div className="password-wrap">
              <input className="input" type={passwordVisible ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="请输入密码" onKeyDown={(e) => e.key === 'Enter' && login()} />
              <Button className="btn-ghost btn-icon" icon={<Eye />} onClick={() => setPasswordVisible(!passwordVisible)} />
            </div>
          </div>
          <div className="flex items-center gap-10 mb-16">
            <Lock style={{ color: 'var(--ink-3)' }} />
            <span className="muted">演示账号已预填,可直接登录。</span>
            <div className="sp" />
            <a className="muted" href="/login">忘记密码？</a>
          </div>
          <Button className="btn-primary btn-lg btn-block" disabled={loading} icon={<LogIn />} onClick={login}>{loading ? '登录中' : '登录'}</Button>
          <Button className="btn-ghost btn-lg btn-block mt-12" icon={<Shield />} onClick={() => toast('info','SSO 接入中,请使用账号密码登录')}>使用校园统一身份认证登录</Button>
        </section>
      </div>
    </div>
  );
}

function CardLike({ children }: { children: React.ReactNode }) {
  return <div className="card card-pad" style={{ maxWidth: 620, margin: '60px auto', textAlign: 'center', display: 'grid', gap: 12, justifyItems: 'center' }}>{children}</div>;
}

function ShieldAlertIcon() {
  return <Shield style={{ width: 44, height: 44, color: 'var(--wa)' }} />;
}
