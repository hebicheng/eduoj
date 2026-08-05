import Editor from '@monaco-editor/react';
import {
  AlignLeft,
  Award,
  BadgeCheck,
  BarChart3,
  Bell,
  Braces,
  Building2,
  Calendar,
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
  GraduationCap,
  History,
  Info,
  Layers,
  Bookmark,
  BookmarkPlus,
  Lightbulb,
  List,
  ListChecks,
  Loader,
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
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../shared/api';
import { AnnouncementDetailModal, AnnouncementList, type AnnouncementListItem } from '../../shared/components/AnnouncementList';
import { Badge, Button, Card, CardHeader, diffName, EmptyState, Modal, Switch, verdictTone } from '../../shared/ui';
import type { Contest, Course, Homework, Problem, Submission, User, UserRecommendedProblem, UserStats, UserSubmissionActivity } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const EMPTY_DASHBOARD_DATA = {
  myCourses: [],
  myHomeworks: [],
  mySubmissions: [],
  recommended: [],
  activeContest: undefined,
} satisfies Awaited<ReturnType<typeof api.dashboard>>;

const EMPTY_STATS: UserStats = {
  solvedCount: 0,
  triedCount: 0,
  totalSubmissions: 0,
  acceptanceRate: 0,
  currentStreak: 0,
  longestStreak: 0,
  contestCount: 0,
  rating: 0,
  rank: 0,
  solvedByDiff: { easy: 0, mid: 0, hard: 0 },
  monthlySubmissions: 0,
  yearlySubmissions: 0,
  activeDaysPastYear: 0,
  peakDailySubmissionsPastYear: 0,
};

function isStats(value: unknown): value is UserStats {
  return !!value && typeof value === 'object' && 'solvedCount' in value && 'monthlySubmissions' in value;
}

export function StudentDashboard({ user, toast }: { user: User; toast: ToastFn }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.dashboard>> | null>(null);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [recommended, setRecommended] = useState<UserRecommendedProblem[] | null>(null);
  const [activity, setActivity] = useState<UserSubmissionActivity[] | null>(null);
  const [annOpen, setAnnOpen] = useState(false);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<AnnouncementListItem | null>(null);
  const [activityDay, setActivityDay] = useState('今天');
  useEffect(() => {
    Promise.allSettled([
      api.dashboard(),
      api.getMyStats(),
      api.getMyRecommendedProblems(4),
      api.getMySubmissionActivity(7),
    ]).then(([dashboard, nextStats, nextRecommended, nextActivity]) => {
      const dashboardData = dashboard.status === 'fulfilled' && dashboard.value && typeof dashboard.value === 'object'
        ? dashboard.value
        : EMPTY_DASHBOARD_DATA;
      const statsData = nextStats.status === 'fulfilled' && isStats(nextStats.value)
        ? nextStats.value
        : EMPTY_STATS;
      const recommendedItems = nextRecommended.status === 'fulfilled' && Array.isArray(nextRecommended.value)
        ? nextRecommended.value
        : [];
      const activityItems = nextActivity.status === 'fulfilled' && Array.isArray(nextActivity.value)
        ? nextActivity.value
        : [];
      setData(dashboardData);
      setStats(statsData);
      setRecommended(recommendedItems);
      setActivity(activityItems);
      if (dashboard.status === 'rejected') {
        console.warn('[dashboard] /api/dashboard unavailable, using fallback shell data.', dashboard.reason);
      }
      setActivityDay(activityItems[activityItems.length - 1]?.dayLabel || '今天');
    });
  }, [user]);
  if (!data || !stats || !recommended || !activity) return <EmptyState title="正在加载工作台" />;
  const activeContest = data.activeContest;
  const pendingHomeworks = data.myHomeworks.filter((item) => item.status !== 'graded');
  // P1-7（docs/19）：移除写死作业（hw-tree/hw-graph）与演示公告，作业任务由真实数据映射，无数据时空态
  const tasks = pendingHomeworks.map((hw) => ({
    id: hw.id,
    title: hw.title,
    meta: `作业 · ${(hw.problems ?? []).length} 题`,
    progress: hw.status === 'published' ? '进行中' : '待完成',
    tone: 'gray' as const,
    badge: hw.deadlineAt ? `截止 ${new Date(hw.deadlineAt).toLocaleDateString()}` : '进行中',
    icon: <NotebookPen />,
    href: `/courses/${hw.courseId}`,
  }));
  // 公告：dashboard 接口暂无公告数据源，置空（公告由课程/比赛详情承载），不再写死演示公告
  const announcements: AnnouncementListItem[] = [];
  const openAnnouncement = (announcement: AnnouncementListItem) => {
    setSelectedAnnouncement(announcement);
  };
  return (
    <div>
      <div className="greet">
        <div>
          <h2>下午好，{user.realName}</h2>
          <p><Flame />7 月 1 日 · 周三 · 你已连续打卡 {stats.currentStreak} 天</p>
        </div>
        <div className="sp" />
        <a href="/problems" className="btn btn-primary"><Play />开始刷题</a>
      </div>

      <div className="grid grid-3">
        <StatTile icon={<CircleCheck />} label="已解决题目" value={stats.solvedCount} delta={`当前连续 ${stats.currentStreak} 天`} />
        <StatTile icon={<TrendingUp />} label="当前 Rating" value={stats.rating} delta={`全校 #${stats.rank}`} />
        <StatTile icon={<Send />} label="本月提交" value={stats.monthlySubmissions} delta={`通过率 ${stats.acceptanceRate}%`} />
      </div>

      <div className="dash">
        <div className="flex col gap-16">
          <Card>
            <CardHeader title="进行中" icon={<Loader style={{ color: 'var(--brand)' }} />} action={<span className="muted t-xs">{pendingHomeworks.length} 项作业 · {activeContest ? 1 : 0} 场比赛</span>} />
            {tasks.length === 0 && !activeContest ? (
              <div className="card-bd"><EmptyState title="暂无进行中的任务" detail="去题库刷题，或参加比赛吧。" /></div>
            ) : null}
            {tasks.map((task, index) => (
              <div className="task-row" key={task.id}>
                <span className="tico">{task.icon}</span>
                <div className="body">
                  <b>{task.title}</b>
                  <small><GraduationCap />{task.meta} <span className="dot-sep" /> {task.progress}</small>
                </div>
                <Badge tone={task.tone}>{index === 0 ? <Clock /> : <Calendar />}{task.badge}</Badge>
                <a className="btn btn-sm btn-soft" href={task.href}>继续</a>
              </div>
            ))}
            {activeContest ? (
              <div className="task-row">
                <span className="tico c"><Trophy /></span>
                <div className="body">
                  <b>{activeContest.title}</b>
                  <small><Users />{activeContest.participants} 人参赛 <span className="dot-sep" /> <a href={`/contests/${activeContest.id}`}>查看榜单</a></small>
                </div>
                <Badge tone="live">进行中</Badge>
                <a className="btn btn-sm btn-primary" href={`/contests/${activeContest.id}`}>继续</a>
              </div>
            ) : null}
          </Card>

          <Card>
            <CardHeader title="推荐练习" icon={<Target style={{ color: 'var(--brand)' }} />} action={<span className="muted t-xs">根据你的薄弱知识点</span>} />
            {recommended.length > 0
              ? recommended.map((problem) => <RecommendedProblem key={problem.id} problem={problem} />)
              : <div className="card-bd"><EmptyState title="暂无推荐练习" detail="先去题库做几道题，系统会逐步给出更合适的推荐。" /></div>}
          </Card>
        </div>

        <div className="flex col gap-16">
          <Card className="card-pad daily">
            <div className="lbl"><ZapIcon />每日一题</div>
            {/* P1-7（docs/19）：移除写死的"最长回文子串"演示题，改为空态（每日一题数据源后续接入） */}
            <EmptyState title="今日题目待开放" detail="每日一题数据接入后展示。" />
          </Card>

          <Card>
            <CardHeader title="提交活动" icon={<BarChart3 style={{ color: 'var(--brand)' }} />} action={<span className="muted t-xs">近 7 天</span>} />
            <div className="card-bd">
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

          <Card className="card-pad">
            <div className="flex items-center gap-10 mb-12">
              <PrototypeMegaphone />
              <b className="t-sm">公告</b>
              <div className="sp" />
              <button className="filter-pill" onClick={() => setAnnOpen(true)}>查看全部</button>
            </div>
            <AnnouncementList announcements={announcements.slice(0, 2)} onOpen={openAnnouncement} />
          </Card>
        </div>
      </div>
      <Modal title="全部公告" open={annOpen} onClose={() => setAnnOpen(false)} wide>
        <AnnouncementList announcements={announcements} onOpen={openAnnouncement} showTitle />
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
        <a href={`/problems/${problemId}`}>{problem.title}</a>
        <div className="m">
          <span className={`diff ${difficulty}`}>{diffName(difficulty)}</span>
          <span className="tag kp">{tag}</span>
          <span className="muted t-xs tabnum">正确率 {problem.acceptance ?? 0}%</span>
        </div>
      </div>
      <a href={`/problems/${problemId}`} className="btn btn-sm btn-ghost btn-icon"><ChevronRight /></a>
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
