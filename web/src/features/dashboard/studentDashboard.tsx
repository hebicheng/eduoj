import { isUnavailable } from '../../shared/api/http';
import { RequestFailure } from '../../shared/components/RequestFailure';
import { useListRequest } from '../../shared/hooks/useListRequest';
import { Skeleton } from '../../shared/ui/Skeleton';
import { AppLink } from '../../shared/ui/AppLink';
import {
  AlignLeft,
  Award,
  ArrowLeft,
  BadgeCheck,
  BarChart3,
  Bell,
  Braces,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleDot,
  Clock,
  Code2,
  Copy,
  Download,
  Eye,
  FileText,
  Flag,
  Flame,
  History,
  Info,
  Layers,
  Bookmark,
  BookmarkPlus,
  Lightbulb,
  List,
  ListChecks,
  ListTodo,
  Lock,
  Maximize2,
  Medal,
  Megaphone,
  MessageSquare,
  NotebookPen,
  Play,
  Presentation,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Signal,
  Settings2,
  ShieldAlert,
  Shuffle,
  SquareTerminal,
  Tag,
  Target,
  Terminal,
  Timer,
  TrendingUp,
  Trophy,
  Upload,
  UserPlus,
  UserRound,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type AnnouncementItem } from '../../shared/api';
import { AnnouncementDetailModal, AnnouncementList, type AnnouncementListItem } from '../../shared/components/AnnouncementList';
import { Badge, Button, Card, CardHeader, diffName, EmptyState, Modal, Pagination, RichText, Switch, verdictTone } from '../../shared/ui';
import type { Assignment, ContestListItem, Problem, Submission, User, UserRecommendedProblem, UserStats, UserSubmissionActivity } from '../../shared/types';
import { problemCanonicalId } from '../../shared/lib/problemIdentity';
import { displayName } from '../../shared/lib/userIdentity';
import { ActivityHeroCarousel } from '../activities/ActivityHeroCarousel';
import type { ActivityListItem } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

function isStats(value: unknown): value is UserStats {
  return !!value && typeof value === 'object' && 'solvedCount' in value && 'monthlySubmissions' in value;
}

const ANNO_GROUP: Record<string, string> = { system: '系统公告', course: '课程公告', contest: '比赛公告' };

/** 统一公告 → 工作台公告列表项：头像用图标，group 标记来源（系统/课程名/比赛名） */
function toAnnListItem(it: AnnouncementItem): AnnouncementListItem {
  const time = it.createdAt
    ? new Date(it.createdAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '';
  const preview = (it.contentMd || '').replace(/[#>*_`\n]/g, ' ').trim().slice(0, 80) || '点击查看公告详情';
  const group = `${ANNO_GROUP[it.scope] || '公告'}${it.targetName ? ` · ${it.targetName}` : ''}`;
  return {
    id: String(it.id),
    avatar: <Megaphone size={14} style={{ color: 'var(--brand)' }} />,
    tone: 'g5',
    name: group,
    group,
    time,
    title: it.title,
    preview,
    body: it.contentMd || '',
  };
}

type DashboardTask = {
  id: string;
  title: string;
  meta: string;
  badge: string;
  badgeTone: 'gray' | 'ac' | 'wa';
  href: string;
  icon: React.ReactNode;
  /** 排序时间（作业=截止时间；比赛=未开始用开始时间、进行中用结束时间；越小越靠前） */
  sortAt?: number;
};

/** 待办作业/考试：后端已过滤（published 且未截止，逾期仅可补交时保留），这里只做展示转换 */
type TodoAssignment = Awaited<ReturnType<typeof api.myTodos>>[number];

async function loadActiveAssignments() {
  const todos = await api.myTodos();
  const now = Date.now();
  return todos.map((t) => buildAssignmentTask(t, now)).sort((a, b) => (a.sortAt ?? Infinity) - (b.sortAt ?? Infinity));
}

function buildAssignmentTask(a: TodoAssignment, now: number): DashboardTask {
  const isExam = a.type === 'exam';
  const start = a.startsAt ? new Date(a.startsAt).getTime() : null;
  const end = a.endsAt ? new Date(a.endsAt).getTime() : null;
  let badge: string;
  let badgeTone: DashboardTask['badgeTone'];
  if (end != null && Number.isFinite(end) && now >= end) {
    badge = '已逾期 · 可补交';
    badgeTone = 'wa';
  } else if (start != null && Number.isFinite(start) && now < start) {
    badge = '未开始';
    badgeTone = 'gray';
  } else {
    badge = '进行中';
    badgeTone = 'ac';
  }
  return {
    id: a.id,
    title: a.title,
    meta: `${a.courseName} · ${isExam ? '考试' : '作业'} · ${a.problemCount ?? 0} 题`,
    badge,
    badgeTone,
    href: isExam ? `/courses/${a.courseId}/exam/${a.id}` : `/courses/${a.courseId}/homework/${a.id}`,
    icon: isExam ? <ShieldAlert /> : <NotebookPen />,
    sortAt: end ?? start ?? Infinity,
  };
}

/** 已参赛比赛 → 待办任务（未开始按开始时间、进行中按结束时间排序） */
function buildContestTask(contest: ContestListItem): DashboardTask {
  const waiting = contest.status === 'waiting';
  const startMs = Number.isFinite(new Date(contest.startAt).getTime()) ? new Date(contest.startAt).getTime() : null;
  const endMs = Number.isFinite(new Date(contest.endAt).getTime()) ? new Date(contest.endAt).getTime() : null;
  return {
    id: contest.id,
    title: contest.title,
    meta: `${contest.participants} 人参赛`,
    badge: waiting ? '未开始' : '进行中',
    badgeTone: waiting ? 'gray' : 'ac',
    href: `/contests/${contest.id}`,
    icon: <Trophy />,
    sortAt: waiting ? (startMs ?? endMs ?? Infinity) : (endMs ?? startMs ?? Infinity),
  };
}

async function loadContestTodos() {
  async function loadPhase(status: 'waiting' | 'running') {
    const items: ContestListItem[] = [];
    for (let pageNo = 1; ; pageNo++) {
      const page = await api.listContests({ status, participated: true, pageNo, pageSize: 100 });
      if (!Array.isArray(page?.items) || !Number.isFinite(page.total)) throw new Error('比赛待办数据异常');
      items.push(...page.items.filter(c => c.status === status));
      if (!page.items.length || pageNo * (page.pageSize || 100) >= page.total) return items;
    }
  }
  const groups = await Promise.all([loadPhase('waiting'), loadPhase('running')]);
  return [...new Map(groups.flat().map(c => [c.id, c])).values()];
}

async function loadDailyProblem() {
  const unsolved = await api.getRandomProblem('unsolved');
  if (unsolved) return unsolved;
  return api.getRandomProblem();
}

function dashboardDateLabel(now = new Date()) {
  const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()] ?? '';
  return `${now.getMonth() + 1} 月 ${now.getDate()} 日 · ${weekday}`;
}

export function StudentDashboard({ user, toast }: { user: User; toast: ToastFn }) {
  const [dashboard, setDashboard] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [tasks, setTasks] = useState<DashboardTask[]>([]);
  const [runningContests, setRunningContests] = useState<ContestListItem[]>([]);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [errors, setErrors] = useState<Record<string, unknown>>({});
  const [recommended, setRecommended] = useState<UserRecommendedProblem[]>([]);
  const [activity, setActivity] = useState<UserSubmissionActivity[]>([]);
  const [dailyProblem, setDailyProblem] = useState<Problem | null>(null);
  const [activityBanners, setActivityBanners] = useState<ActivityListItem[]>([]);
  const [annOpen, setAnnOpen] = useState(false);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<AnnouncementListItem | null>(null);
  const [viewingAnn, setViewingAnn] = useState<AnnouncementListItem | null>(null);
  const [announcements, setAnnouncements] = useState<AnnouncementListItem[]>([]);
  const [annTotal, setAnnTotal] = useState(0);
  const [annPage, setAnnPage] = useState(1);
  // 待办分页（默认每页 5 条）
  const [todoPage, setTodoPage] = useState(1);
  const announcementRequest = useListRequest();
  const [activityDay, setActivityDay] = useState('今天');
  useEffect(() => {
    // 关闭分页弹窗后，首页继续展示最新三条。
    announcementRequest.run(() => api.listMyAnnouncements({ pageNo: annOpen ? annPage : 1, pageSize: 10 }), res => {
      setAnnouncements((res.items ?? []).map(toAnnListItem));
      setAnnTotal(res.total ?? 0);
    });
  }, [user.id, annOpen, annPage]);
  // 工作台活动横幅:已发布 + 开启横幅 + 在报名窗内的活动(后端已过滤)
  useEffect(() => {
    api.listActivityBanners().then(setActivityBanners).catch(() => setActivityBanners([]));
  }, [user?.id]);
  useEffect(() => {
    let active = true;
    setDashboard('loading');
    Promise.allSettled([
      loadActiveAssignments(),
      loadContestTodos(),
      api.getMyStats(),
      api.getMyRecommendedProblems(4),
      api.getMySubmissionActivity(7),
      loadDailyProblem(),
    ]).then(([nextTasks, nextContests, nextStats, nextRecommended, nextActivity, nextDaily]) => {
      if (!active) return;
      const failures: Record<string, unknown> = {};
      for (const [name, result] of Object.entries({
        课程待办: nextTasks, 比赛待办: nextContests, 个人统计: nextStats, 推荐练习: nextRecommended,
        提交活动: nextActivity, 每日一题: nextDaily,
      })) {
        if (result.status === 'rejected') failures[name] = result.reason;
      }
      setErrors(failures);
      if (Object.keys(failures).length === 6 && Object.values(failures).every(error => !isUnavailable(error))) {
        setDashboard('failed');
        return;
      }
      setDashboard('ready');
      const activeTasks = nextTasks.status === 'fulfilled' && Array.isArray(nextTasks.value)
        ? nextTasks.value
        : [];
      const contestItems = nextContests.status === 'fulfilled' ? nextContests.value : [];
      const statsData = nextStats.status === 'fulfilled' && isStats(nextStats.value) ? nextStats.value : null;
      const recommendedItems = nextRecommended.status === 'fulfilled' && Array.isArray(nextRecommended.value)
        ? nextRecommended.value
        : [];
      const activityItems = nextActivity.status === 'fulfilled' && Array.isArray(nextActivity.value)
        ? nextActivity.value
        : [];
      const nextDailyProblem = nextDaily.status === 'fulfilled' ? nextDaily.value ?? null : null;
      setTasks(activeTasks);
      setRunningContests(contestItems);
      setStats(statsData);
      setRecommended(recommendedItems);
      setActivity(activityItems);
      setDailyProblem(nextDailyProblem);
      setActivityDay(activityItems[activityItems.length - 1]?.dayLabel || '今天');
    });
    return () => { active = false; };
  }, [user.id, attempt]);
  // 待办统一列表：作业/考试 + 已参赛比赛，按时间升序（作业=截止；比赛=未开始用开始/进行中用结束）
  const todoItems = [...tasks, ...runningContests.map(buildContestTask)]
    .sort((a, b) => (a.sortAt ?? Infinity) - (b.sortAt ?? Infinity));
  // 待办分页（默认每页 5 条）
  const TODO_PAGE_SIZE = 5;
  const todoTotalPages = Math.max(1, Math.ceil(todoItems.length / TODO_PAGE_SIZE));
  const safeTodoPage = Math.min(todoPage, todoTotalPages);
  const pageTodos = todoItems.slice((safeTodoPage - 1) * TODO_PAGE_SIZE, safeTodoPage * TODO_PAGE_SIZE);
  const openAnnouncement = (announcement: AnnouncementListItem) => {
    setSelectedAnnouncement(announcement);
  };
  if (dashboard === 'loading') return <Skeleton layout="dashboard" label="正在加载工作台" />;
  if (dashboard === 'failed') return <EmptyState title="工作台加载失败" tone="warn"
    action={<Button onClick={() => setAttempt(n => n + 1)}>重试</Button>} />;
  const todayLabel = dashboardDateLabel();
  const hour = new Date().getHours();
  const greeting = hour < 6 ? '夜深了' : hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好';
  const retry = () => setAttempt(n => n + 1);
  const todoErrors = Object.keys(errors).filter(label => label.endsWith('待办'));
  return (
    <div>
      {activityBanners?.length ? <ActivityHeroCarousel activities={activityBanners} /> : null}

      <div className="greet">
        <div>
          <h2>{greeting}，{displayName(user)}</h2>
          <p><Flame />{todayLabel}{stats ? ' · 你已连续打卡 ' + stats.currentStreak + ' 天' : ''}</p>
        </div>
        <div className="sp" />
        <AppLink href="/problems" className="btn btn-primary"><Play />开始刷题</AppLink>
      </div>

      {stats ? <div className="grid grid-3">
        <StatTile icon={<CircleCheck />} label="已解决题目" value={stats.solvedCount} delta={`当前连续 ${stats.currentStreak} 天`} />
        <StatTile icon={<TrendingUp />} label="当前 Rating" value={stats.rating} delta={stats.rank ? '学生榜 #' + stats.rank : '未上榜'} />
        <StatTile icon={<Send />} label="本月提交" value={stats.monthlySubmissions} delta={`累计通过率 ${stats.acceptanceRate}%`} />
      </div> : <RequestFailure resource="个人统计" error={errors.个人统计} retry={retry} />}

      <div className="dash">
        <div className="flex col gap-16">
          <Card>
            <CardHeader title="待办" icon={<ListTodo style={{ color: 'var(--brand)' }} />} action={todoErrors.length ? null : <span className="muted t-xs">{tasks.length} 项作业/考试 · {runningContests.length} 场比赛</span>} />
            {todoErrors.map(label => <RequestFailure key={label} resource={label} error={errors[label]} retry={retry} />)}
            {!todoErrors.length && todoItems.length === 0 ? (
              <div className="card-bd"><EmptyState title="暂无待办任务" detail="这里会显示课程预告、进行中和可补交的任务，以及即将开始和进行中的已报名比赛。" icon={<ListTodo />} /></div>
            ) : null}
            {pageTodos.map((task) => (
              <div className="task-row" key={task.href}>
                <span className="tico">{task.icon}</span>
                <div className="body">
                  <b>{task.title}</b>
                  <small>{task.meta}</small>
                </div>
                <Badge tone={task.badgeTone}>{task.badge}</Badge>
                <AppLink className="btn btn-sm btn-primary" href={task.href}>{task.badge === '未开始' ? '查看' : '继续'}</AppLink>
              </div>
            ))}
            {todoItems.length > TODO_PAGE_SIZE ? (
              <div className="card-bd" style={{ paddingTop: 0 }}>
                <Pagination page={safeTodoPage} totalPages={todoTotalPages} total={todoItems.length} pageSize={TODO_PAGE_SIZE} onChange={setTodoPage} />
              </div>
            ) : null}
          </Card>

          <Card>
            <CardHeader title="推荐练习" icon={<Target style={{ color: 'var(--brand)' }} />} action={<span className="muted t-xs">基于最近练习与公开题热度</span>} />
            {'推荐练习' in errors ? <RequestFailure resource="推荐练习" error={errors.推荐练习} retry={retry} /> : recommended.length > 0
              ? recommended.map((problem) => <RecommendedProblem key={problem.id} problem={problem} />)
              : <div className="card-bd"><EmptyState title="暂无推荐练习" detail="先去题库做几道题，系统会逐步给出更合适的推荐。" /></div>}
          </Card>
        </div>

        <div className="flex col gap-16">
          <Card className="card-pad daily">
            <div className="lbl"><ZapIcon />每日一题</div>
            {'每日一题' in errors ? <RequestFailure resource="每日一题" error={errors.每日一题} retry={retry} /> : dailyProblem ? (
              <>
                <h3>{dailyProblem.title}</h3>
                <div className="dchips">
                  <span>{diffName(dailyProblem.difficulty ?? 'mid')}</span>
                  {(dailyProblem.tags ?? []).slice(0, 2).map((tag) => <span key={tag}>{tag}</span>)}
                </div>
                <AppLink href={`/problems/${problemCanonicalId(dailyProblem)}`} className="btn btn-white"><Play />去挑战</AppLink>
              </>
            ) : (
              <EmptyState title="今日暂无推荐" detail="每日一题稍后更新，可以先做推荐练习。" />
            )}
          </Card>

          <Card className="card-pad">
            <div className="flex items-center gap-10 mb-12">
              <PrototypeMegaphone />
              <b className="t-sm">公告</b>
              <div className="sp" />
              <button className="filter-pill" onClick={() => { setAnnPage(1); setAnnOpen(true); }}>查看全部</button>
            </div>
            {announcementRequest.failed ? <RequestFailure resource="公告" error={announcementRequest.error} retry={announcementRequest.retry} />
              : announcementRequest.loading ? <Skeleton layout="text" /> : announcements.length ? (
              <AnnouncementList announcements={announcements.slice(0, 3)} onOpen={openAnnouncement} />
            ) : <EmptyState title="暂无公告" icon={<Megaphone />} />}
          </Card>

          <Card>
            <CardHeader title="提交活动" icon={<BarChart3 style={{ color: 'var(--brand)' }} />} action={<span className="muted t-xs">近 7 天</span>} />
            <div className="card-bd">
              {'提交活动' in errors ? <RequestFailure resource="提交活动" error={errors.提交活动} retry={retry} /> : null}
              <div className="bars">
                {activity.map((item) => {
                  const label = item.dayLabel ?? item.day ?? item.date ?? '今天';
                  return (
                  <button key={item.date ?? label} className={`col ${activityDay === label ? 'today' : ''}`} onClick={() => { setActivityDay(label); toast('info', `${label} 提交 ${item.count} 次`); }}>
                    <b>{item.count}</b>
                    <span className="bar" style={{ height: `${item.percent ?? 0}%` }} />
                    <small>{label}</small>
                  </button>
                  );
                })}
              </div>
            </div>
          </Card>
        </div>
      </div>
      <Modal
        title="全部公告"
        open={annOpen}
        onClose={() => { setAnnOpen(false); setViewingAnn(null); }}
        wide
        headerExtra={viewingAnn ? (
          <Button className="btn-ghost btn-sm" icon={<ArrowLeft />} onClick={() => setViewingAnn(null)}>返回列表</Button>
        ) : undefined}
      >
        {viewingAnn ? (
          <article className="ann-detail">
            <div className="ann-detail-meta">
              <span className="ann-avatar">{viewingAnn.avatar}</span>
              <span className="ann-detail-author">{viewingAnn.name}</span>
              <small><Clock />{viewingAnn.time} · {viewingAnn.group}</small>
            </div>
            <RichText text={viewingAnn.body || viewingAnn.preview} />
          </article>
        ) : announcementRequest.failed ? (
          <RequestFailure resource="公告" error={announcementRequest.error} retry={announcementRequest.retry} />
        ) : announcementRequest.loading ? (
          <Skeleton layout="list" />
        ) : !announcements.length ? (
          <EmptyState title="暂无公告" detail="系统公告与您参与的课程/比赛公告会汇总显示在这里。" icon={<Megaphone />} />
        ) : (
          <>
            <AnnouncementList announcements={announcements} onOpen={setViewingAnn} showTitle />
            {annTotal > 0 ? (
              <div className="mt-16">
                <Pagination page={annPage} totalPages={Math.max(1, Math.ceil(annTotal / 10))} total={annTotal} pageSize={10} onChange={setAnnPage} />
              </div>
            ) : null}
          </>
        )}
      </Modal>
      <AnnouncementDetailModal announcement={selectedAnnouncement} onClose={() => setSelectedAnnouncement(null)} />
    </div>
  );
}

function StatTile({ icon, label, value, delta, neutral = false }: { icon: React.ReactNode; label: string; value: number; delta: string; neutral?: boolean }) {
  return (
    <div className="card stat">
      <div className="top"><span className="ico">{icon}</span>{label}</div>
      <div className="num">{value}<span className={`delta ${neutral ? '' : 'up'}`}>{delta}</span></div>
    </div>
  );
}

function RecommendedProblem({ problem }: { problem: UserRecommendedProblem }) {
  const problemId = problem.id ?? problem.problemId;
  const tag = problem.tag ?? problem.tags?.[0] ?? '未分类';
  const difficulty = problem.difficulty ?? 'mid';
  return (
    <div className="rec-row">
      <span className={`ddot ${difficulty}`} />
      <div className="t">
        <AppLink href={`/problems/${problemId}`}>{problem.title}</AppLink>
        <div className="m">
          <span className={`diff ${difficulty}`}>{diffName(difficulty)}</span>
          <span className="tag kp">{tag}</span>
          <span className="muted t-xs tabnum">正确率 {problem.acceptance ?? 0}%</span>
        </div>
      </div>
      <AppLink href={`/problems/${problemId}`} className="btn btn-sm btn-ghost btn-icon"><ChevronRight /></AppLink>
    </div>
  );
}

function PrototypeMegaphone() {
  return (
    <svg
      className="lucide lucide-megaphone"
      data-lucide="megaphone"
      xmlns="http://www.w3.org/2000/svg"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ color: 'var(--brand)' }}
      aria-hidden="true"
    >
      <path d="M11 6a13 13 0 0 0 8.4-2.8A1 1 0 0 1 21 4v12a1 1 0 0 1-1.6.8A13 13 0 0 0 11 14H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z" />
      <path d="M6 14a12 12 0 0 0 2.4 7.2 2 2 0 0 0 3.2-2.4A8 8 0 0 1 10 14" />
      <path d="M8 6v8" />
    </svg>
  );
}

function ZapIcon() { return <Zap />; }
