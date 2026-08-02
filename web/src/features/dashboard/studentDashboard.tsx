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
  const tasks = [
    { id: pendingHomeworks[0]?.id || 'hw-tree', title: '作业六 · 二叉树的遍历与重建', meta: '数据结构 · 王建国老师', progress: '完成 3 / 5 题', tone: 'tle', badge: '还剩 1 天', icon: <NotebookPen />, href: `/homework/${pendingHomeworks[0]?.id || 'hw-tree'}` },
    { id: pendingHomeworks[1]?.id || 'hw-graph', title: '作业五 · 栈与队列的应用', meta: '数据结构 · 王建国老师', progress: '完成 4 / 6 题', tone: 'gray', badge: '还剩 4 天', icon: <NotebookPen />, href: `/homework/${pendingHomeworks[1]?.id || 'hw-graph'}` },
  ];
  const announcements: AnnouncementListItem[] = [
    {
      id: 'ann-tree',
      avatar: '王',
      tone: 'g4',
      name: '王建国',
      group: '数据结构',
      time: '2 小时前',
      title: '作业六截止提醒',
      preview: '作业六将于本周四 23:59 截止，请尽快完成二叉树重建部分，重建题为本章重点考点。',
      body: '## 作业六截止提醒\n作业六将于本周四 **23:59** 截止，请尽快完成二叉树重建部分，重建题为本章重点考点。\n\n- 未提交同学请先完成 `P1208 二叉树的最近公共祖先`\n- 已提交但未通过的同学建议复看课堂视频 17:20-31:40\n- 截止后仍可补交，但会按课程规则扣除迟交分\n\n```text\n重点复习：先序 + 中序重建、后序 + 中序重建、递归边界\n```',
    },
    {
      id: 'ann-contest',
      avatar: '李',
      tone: 'g5',
      name: '李慧敏',
      group: '竞赛组',
      time: '昨天',
      title: '第 9 届校赛排位赛提醒',
      preview: '第 9 届校赛个人排位赛第 3 场今晚 20:00 开始，排位前 16 名晋级总决赛，欢迎参与。',
      body: '## 第 9 届校赛排位赛提醒\n第 9 届校赛个人排位赛第 3 场今晚 **20:00** 开始，排位前 16 名晋级总决赛。\n\n- 19:45 开放签到\n- 20:00-22:00 正式比赛\n- 比赛包含 5 道题，覆盖数据结构、动态规划、图论\n\n请提前检查浏览器、网络和本地 IDE，比赛开始后可在比赛页查看实时榜单。',
    },
    {
      id: 'ann-camp',
      avatar: '教',
      tone: 'g3',
      name: '教务处',
      group: '平台通知',
      time: '3 天前',
      title: '暑期训练营报名开放',
      preview: '暑期训练营报名已开放，报名后可在比赛模块查看训练赛安排。',
      body: '## 暑期训练营报名开放\n暑期训练营报名已开放，报名后可在比赛模块查看训练赛安排。\n\n1. 第一阶段：算法基础与复杂度分析\n2. 第二阶段：动态规划、图论、字符串专题\n3. 第三阶段：模拟赛与赛后讲评\n\n报名入口位于 [比赛模块](/contests)，课程内学生账号可直接报名。',
    },
  ];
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
                  <b>第 9 届校赛 · 个人排位赛 (第 3 场)</b>
                  <small><Users />已报名 {Math.max(activeContest.participants, 286)} 人 <span className="dot-sep" /> 当前排名 第 31 名</small>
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
            <h3>最长回文子串</h3>
            <div className="meta">已有 1,284 人尝试 · 通过率 39.2%</div>
            <div className="dchips"><span>中等</span><span>动态规划</span><span>字符串</span></div>
            <div className="grid grid-2">
              <a href="/problems/P1208" className="btn btn-white btn-block"><Play />去挑战</a>
              <Button className="btn-white btn-block" icon={<Check />} onClick={() => toast('success', '已收藏每日一题')}>收藏</Button>
            </div>
          </Card>

          <Card>
            <CardHeader title="提交活动" icon={<BarChart3 style={{ color: 'var(--brand)' }} />} action={<span className="muted t-xs">近 7 天</span>} />
            <div className="card-bd">
              <div className="bars">
                {activity.map((item) => (
                  <button key={item.date} className={`col ${activityDay === item.dayLabel ? 'today' : ''}`} onClick={() => { setActivityDay(item.dayLabel); toast('info', `${item.dayLabel} 提交 ${item.count} 次`); }}>
                    <b>{item.count}</b>
                    <span className="bar" style={{ height: `${item.percent}%` }} />
                    <small>{item.dayLabel}</small>
                  </button>
                ))}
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

function RecommendedProblem({ problem }: { problem: { id: string; title: string; difficulty: string; tag: string; acceptance: number } }) {
  return (
    <div className="rec-row">
      <span className={`ddot ${problem.difficulty}`} />
      <div className="t">
        <a href={`/problems/${problem.id}`}>{problem.title}</a>
        <div className="m">
          <span className={`diff ${problem.difficulty}`}>{diffName(problem.difficulty)}</span>
          <span className="tag kp">{problem.tag}</span>
          <span className="muted t-xs tabnum">正确率 {problem.acceptance}%</span>
        </div>
      </div>
      <a href={`/problems/${problem.id}`} className="btn btn-sm btn-ghost btn-icon"><ChevronRight /></a>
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
