import {
  Award,
  BarChart3,
  Bookmark,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  Code2,
  Eye,
  Flag,
  GraduationCap,
  History,
  Info,
  Layers,
  ListChecks,
  Megaphone,
  NotebookPen,
  Play,
  Search,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../shared/api';
import { AnnouncementList, AnnouncementDetailModal } from '../../shared/components/AnnouncementList';
import type { AnnouncementListItem } from '../../shared/components/AnnouncementList';
import { FilterSelect } from '../../shared/components/FilterSelect';
import { Badge, Button, Card, CardHeader, diffName, EmptyState } from '../../shared/ui';
import type { Contest, Course, Homework, Problem, Submission, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

type Tab = 'overview' | 'homework' | 'exam' | 'problems';

// 公告分类 → 视觉token（g2~g5 = 公告组件的头像色板）
const annToneVisual: Record<string, string> = {
  homework: 'g5',
  exam: 'g2',
  info: 'g3',
  warning: 'g4',
};
// 公告分类 → Badge 文案
const annLabel: Record<string, string> = {
  homework: '作业',
  exam: '考试',
  info: '通知',
  warning: '重要',
};

// 作业状态（统一用 info）
const hwTone: Record<string, string> = {
  submitting: 'info',
  published: 'info',
  graded: 'info',
  closed: 'info',
  draft: 'info',
};
const hwLabel: Record<string, string> = {
  submitting: '提交中',
  published: '已发布',
  graded: '已批改',
  closed: '已关闭',
  draft: '草稿',
};

// 比赛状态 → 视觉token
const contestTone: Record<string, string> = {
  upcoming: 'brand',
  running: 'wa',
  ended: 'gray',
};
const contestLabel: Record<string, string> = {
  upcoming: '未开始',
  running: '进行中',
  ended: '已结束',
};

function formatRelative(iso: string) {
  const now = new Date('2026-07-06T10:00:00+08:00');
  const then = new Date(iso);
  const diffMin = Math.round((now.getTime() - then.getTime()) / 60000);
  if (diffMin < 60) return `${diffMin || 1} 分钟前`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  return then.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
}

function formatDeadline(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }) + ' ' + d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

function homeworkBadge(status: Homework['status']) {
  const tone = hwTone[status] ?? 'gray';
  const label = hwLabel[status] ?? status;
  return <Badge tone={tone}>{label}</Badge>;
}

function courseProblemHref(courseId: string, problemId: string) {
  return `/course/${courseId}/problems/${problemId}`;
}

/** 课程作业页内题面链接 —— 复用 ProblemSolvePage 的 homework 模式 */
function homeworkProblemHref(homeworkId: string, problemId: string) {
  return `/homework/${homeworkId}/problems/${problemId}`;
}

export function CourseDetailPage({ user, courseId, toast }: { user: User; courseId: string; toast: ToastFn }) {
  const [course, setCourse] = useState<Course | null>(null);
  const [announcements, setAnnouncements] = useState<AnnouncementListItem[]>([]);
  const [homeworks, setHomeworks] = useState<Homework[]>([]);
  const [contests, setContests] = useState<Contest[]>([]);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [tab, setTab] = useState<Tab>('overview');
  const [loading, setLoading] = useState(true);
  const [hwFilter, setHwFilter] = useState<'all' | 'pending' | 'graded'>('all');

  useEffect(() => {
    Promise.all([
      api.getCourse(courseId),
      api.listAnnouncements(courseId),
      api.listHomeworks('my'),
      api.listContests(),
      api.listProblems({}),
      api.listSubmissions({}).then((res) => res.data ?? []),
    ]).then(([c, ann, allHw, allC, allP, allS]) => {
      setCourse(c);
      setAnnouncements(ann.map((a) => ({
        id: a.id,
        avatar: a.authorAvatar,
        tone: annToneVisual[a.kind] ?? 'g4',
        name: a.authorName,
        group: annLabel[a.kind] ?? a.kind,
        time: formatRelative(a.createdAt),
        title: a.title,
        preview: a.title,
        body: a.detail || a.title,
      })));
      setHomeworks(allHw.filter((hw) => hw.courseId === courseId));
      setContests(allC.filter((ct) => ct.visibility === 'password' || ct.title.includes('测验') || ct.title.includes('期中') || ct.title.includes('期末')));
      setProblems(allP.filter((p) => p.courseId === courseId));
      setSubmissions(allS.filter((s) => s.contextType === 'course' && s.contextId === courseId));
      setLoading(false);
    }).catch(() => setLoading(false));
  }, [courseId, user]);

  const teacherName = '王建国';
  const teacherAvatar = '王';

  const filteredHomeworks = useMemo(() => {
    if (hwFilter === 'pending') return homeworks.filter((hw) => hw.status === 'published' || hw.status === 'submitting');
    if (hwFilter === 'graded') return homeworks.filter((hw) => hw.status === 'graded');
    return homeworks;
  }, [homeworks, hwFilter]);

  if (loading) return <EmptyState title="正在加载课程详情" detail="请稍候。" />;
  if (!course) return <EmptyState title="课程不存在" detail="该课程可能已被归档或删除。" />;

  const pendingHwCount = homeworks.filter((hw) => hw.status === 'published' || hw.status === 'submitting').length;

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>{course.name}</h2>
          <p>{course.code} · {course.term} · 任课教师 {teacherName} · {course.studentIds.length} 名学生</p>
        </div>
        <div className="sp" />
        <Button className="btn-ghost btn-sm" icon={<History />} onClick={() => toast('info', '学习记录功能开发中')}>学习记录</Button>
        <Button className="btn-primary btn-sm" icon={<GraduationCap />} onClick={() => setTab('overview')}>进入课程</Button>
      </div>

      <div className="course-hero">
        <div className="hero-main">
          <Badge tone="info"><BookOpen />{course.term}</Badge>
          <h1>{course.name}</h1>
          <p className="muted">课程代码 {course.code} · 班级 {user.className || '计算机2301'} · 状态 {course.status === 'active' ? '进行中' : '未开课'}</p>
          <div className="hero-actions">
            <Button className="btn-primary" icon={<Play />} onClick={() => setTab('homework')}>查看作业</Button>
            <Button className="btn-ghost" icon={<Eye />} onClick={() => setTab('overview')}>课程详情</Button>
          </div>
        </div>
        <div className="hero-stats">
          <div className="stat">
            <div className="top"><span className="ico"><BarChart3 /></span>章节进度</div>
            <div className="num">{course.progress}%</div>
            <div className="progress mt-12"><i style={{ width: `${course.progress}%` }} /></div>
          </div>
          <div className="stat">
            <div className="top"><span className="ico"><Award /></span>当前成绩</div>
            <div className="num">{course.score}<small>分</small></div>
            <span className="delta up">班级 #9</span>
          </div>
          <div className="stat">
            <div className="top"><span className="ico c"><NotebookPen /></span>待交作业</div>
            <div className="num">{pendingHwCount}</div>
            <span className="muted t-sm">共 {homeworks.length} 次</span>
          </div>
        </div>
      </div>

      <div className="tabs mt-16">
        {([
          ['overview', '课程详情', BookOpen],
          ['homework', '课程作业', NotebookPen],
          ['exam', '课程考试', Trophy],
          ['problems', '课程题目', Code2],
        ] as [Tab, string, typeof BookOpen][]).map(([key, label, Icon]) => (
          <button key={key} className={`tab ${tab === key ? 'active' : ''}`} onClick={() => setTab(key)}><Icon />{label}</button>
        ))}
      </div>

      {tab === 'overview' ? (
        <OverviewTab course={course} announcements={announcements} teacherName={teacherName} teacherAvatar={teacherAvatar} user={user} homeworks={homeworks} contests={contests} onOpenHw={() => setTab('homework')} />
      ) : tab === 'homework' ? (
        <HomeworkTab
          homeworks={filteredHomeworks}
          allCount={homeworks.length}
          filter={hwFilter}
          onFilter={setHwFilter}
          courseId={courseId}
          toast={toast}
        />
      ) : tab === 'exam' ? (
        <ExamTab contests={contests} courseId={courseId} toast={toast} />
      ) : (
        <ProblemsTab problems={problems} courseId={courseId} toast={toast} />
      )}
    </div>
  );
}

function OverviewTab({
  course, announcements, teacherName, teacherAvatar, user, homeworks, contests, onOpenHw,
}: {
  course: Course;
  announcements: AnnouncementListItem[];
  teacherName: string;
  teacherAvatar: string;
  user: User;
  homeworks: Homework[];
  contests: Contest[];
  onOpenHw: () => void;
}) {
  // 课程进度时间线:把 homework + contest 按发布时间倒序混排
  type TimelineItem =
    | { kind: 'homework'; date: string; data: Homework }
    | { kind: 'exam'; date: string; data: Contest };

  const items: TimelineItem[] = [
    ...homeworks.map((hw) => ({ kind: 'homework' as const, date: hw.startAt, data: hw })),
    ...contests.map((ct) => ({ kind: 'exam' as const, date: ct.startAt, data: ct })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const [activeAnn, setActiveAnn] = useState<AnnouncementListItem | null>(null);

  return (
    <div className="split mt-16">
      <div className="grid">
        <Card>
          <CardHeader title="课程进度" icon={<ListChecks style={{ color: 'var(--brand)' }} />} action={<span className="muted t-sm">共 {items.length} 项</span>} />
          <div className="card-bd">
            <div className="course-timeline">
              {items.map((item) => (
                <div className="ct-item" key={item.kind + item.data.id}>
                  <div className={`ct-dot ${item.kind}`} />
                  <div className="ct-body">
                    <div className="ct-top">
                      <b className="ct-title">
                        {item.kind === 'homework'
                          ? <><NotebookPen style={{ color: 'var(--brand)', width: 14, height: 14 }} /> {item.data.title}</>
                          : <><Trophy style={{ color: 'var(--wa)', width: 14, height: 14 }} /> {item.data.title}</>}
                      </b>
                      <span className="t-xs muted">{formatRelative(item.date)}</span>
                    </div>
                    <div className="ct-meta">
                      {item.kind === 'homework' ? (
                        <>
                          <Badge tone="info">作业</Badge>
                          <span className="muted t-sm">{item.data.problems.length} 题 · 最高 {item.data.maxSubmissions} 次提交</span>
                          <div className="sp" />
                          {homeworkBadge(item.data.status)}
                          <span className="muted t-sm">截止 {formatDeadline(item.data.deadlineAt)}</span>
                        </>
                      ) : (
                        <>
                          <Badge tone="info">考试</Badge>
                          <span className="muted t-sm">{item.data.problems.length} 题 · {item.data.format}</span>
                          <div className="sp" />
                          <Badge tone="info">
                            {item.data.status === 'running' ? <span className="live-dot" /> : null}
                            {contestLabel[item.data.status] ?? item.data.status}
                          </Badge>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {!items.length ? <p className="muted">暂无作业或考试。</p> : null}
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="课程公告" icon={<Megaphone style={{ color: 'var(--brand)' }} />} />
          <div className="card-bd">
            {announcements.length ? (
              <AnnouncementList announcements={announcements.slice(0, 5)} onOpen={setActiveAnn} showTitle />
            ) : (
              <p className="muted">暂无公告。</p>
            )}
          </div>
        </Card>
      </div>

      <AnnouncementDetailModal announcement={activeAnn} onClose={() => setActiveAnn(null)} />

      <div className="grid">
        <Card className="card-pad course-info-card">
          <div className="sec-h"><BookOpen style={{ width: 14, height: 14 }} /> 课程信息</div>
          <div className="kv">
            <dt>课程名称</dt><dd>{course.name}</dd>
            <dt>课程代码</dt><dd className="mono">{course.code}</dd>
            <dt>学期</dt><dd>{course.term}</dd>
            <dt>任课教师</dt><dd>{teacherName}</dd>
            <dt>班级</dt><dd>{user.className || '计算机2301'}</dd>
            <dt>学生数</dt><dd>{course.studentIds.length} 人</dd>
            <dt>状态</dt><dd><Badge tone="info">{course.status === 'active' ? '进行中' : '未开课'}</Badge></dd>
          </div>
          <div className="divider" />
          <div className="sec-h">课程简介</div>
          <p className="muted" style={{ lineHeight: 1.7 }}>
            本课程是计算机专业的核心基础课，系统讲授线性表、栈、队列、树、图等基本数据结构的逻辑结构、存储结构与应用，
            并训练算法设计与分析能力。课程强调理论与实践结合，通过编程作业和实验巩固所学内容。
          </p>
        </Card>
      </div>
    </div>
  );
}

function HomeworkTab({
  homeworks, allCount, filter, onFilter, courseId, toast,
}: {
  homeworks: Homework[];
  allCount: number;
  filter: 'all' | 'pending' | 'graded';
  onFilter: (f: 'all' | 'pending' | 'graded') => void;
  courseId: string;
  toast: ToastFn;
}) {
  return (
    <div className="mt-16">
      <Card>
        <CardHeader title="课程作业" icon={<NotebookPen style={{ color: 'var(--brand)' }} />} action={<Badge tone="info">{allCount} 次作业</Badge>} />
        <div className="card-bd">
          <div className="toolbar problem-toolbar">
            <button className={`filter-pill ${filter === 'all' ? 'active' : ''}`} onClick={() => onFilter('all')}>全部 ({allCount})</button>
            <button className={`filter-pill ${filter === 'pending' ? 'active' : ''}`} onClick={() => onFilter('pending')}>待完成</button>
            <button className={`filter-pill ${filter === 'graded' ? 'active' : ''}`} onClick={() => onFilter('graded')}>已批改</button>
          </div>

          <table className="table problem-table">
            <thead>
              <tr>
                <th style={{ width: 40 }}></th>
                <th>作业</th>
                <th style={{ width: 170 }}>截止时间</th>
                <th style={{ width: 110 }} className="num">题目</th>
                <th style={{ width: 90 }}>状态</th>
                <th style={{ width: 110 }} className="num">我的得分</th>
                <th style={{ width: 90 }}></th>
              </tr>
            </thead>
            <tbody>
              {homeworks.map((hw) => (
                <tr key={hw.id}>
                  <td className="muted mono">{hw.id.replace('hw-', '#')}</td>
                  <td>
                    <a className="title" href={`/courses/${courseId}/homework/${hw.id}`}>{hw.title}</a>
                    <div className="muted t-sm mt-4">最高 {hw.maxSubmissions} 次提交 · {hw.allowLate ? `允许迟交（扣 ${hw.latePenaltyPercent}%）` : '不允许迟交'}</div>
                  </td>
                  <td className="muted"><Calendar style={{ width: 14, height: 14 }} />{formatDeadline(hw.deadlineAt)}</td>
                  <td className="num tabnum">{hw.problems.length}</td>
                  <td>{homeworkBadge(hw.status)}</td>
                  <td className="num tabnum">{hw.status === 'graded' ? <span style={{ color: 'var(--ac)', fontWeight: 700 }}>86</span> : <span className="muted">—</span>}</td>
                  <td><a className="btn btn-sm btn-primary" href={`/courses/${courseId}/homework/${hw.id}`}>进入 <ChevronRight style={{ width: 14, height: 14 }} /></a></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!homeworks.length ? <EmptyState title="没有符合条件的作业" detail="请调整筛选条件。" /> : null}
        </div>
      </Card>
    </div>
  );
}

const fmtLabel: Record<string, string> = { ACM: 'ACM', OI: 'OI', CF: 'CF', LC: 'LC' };

function ExamTab({ contests, courseId, toast }: { contests: Contest[]; courseId: string; toast: ToastFn }) {
  const examContests = contests.filter((ct) => ct.visibility === 'password' || /测验|期中|期末|机试/.test(ct.title));
  // 按时间倒序，running 优先
  const sorted = [...examContests].sort((a, b) => {
    if (a.status === 'running' && b.status !== 'running') return -1;
    if (b.status === 'running' && a.status !== 'running') return 1;
    return b.startAt.localeCompare(a.startAt);
  });
  const upcomingCount = sorted.filter((c) => c.status === 'upcoming').length;
  const endedCount = sorted.filter((c) => c.status === 'ended').length;

  function contestPeriod(startAt: string, endAt: string) {
    const s = new Date(startAt);
    const e = new Date(endAt);
    const fmt = (d: Date) => `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return `${fmt(s)} – ${fmt(e)}`;
  }

  function ExamCard({ contest }: { contest: Contest }) {
    const tone = contestTone[contest.status] ?? 'gray';
    const label = contestLabel[contest.status] ?? contest.status;
    const live = contest.status === 'running';
    const myRank = contest.registeredUserIds.includes('u-stu') ? (contest.id === 'ct-graph' ? 31 : 14) : null;
    const tagLine = contest.status === 'ended' && myRank ? `我的排名 #${myRank}` : contest.description;
    return (
      <div className="card ccard">
        <div className="cc-top">
          <div className="cc-title">
            <div>
              <h4><a href={`/courses/${courseId}/exam/${contest.id}`}>{contest.title}</a></h4>
              <div className="flex items-center gap-8 mt-8">
                <span className={`fmt ${contest.format.toLowerCase()}`}>{fmtLabel[contest.format] || contest.format} 赛制</span>
                <Badge tone={tone}>
                  {live ? <span className="live-dot" /> : <Flag style={{ width: 12, height: 12 }} />}
                  {label}
                </Badge>
              </div>
            </div>
            <span className="cc-sp" />
          </div>
          <div className="cc-info">
            <div className="li"><Calendar />{contestPeriod(contest.startAt, contest.endAt)}</div>
            <div className="li"><ListChecks /><b>{contest.problems.length}</b> 道题目<span className="dot-sep" /><Users style={{ marginLeft: 0 }} /><b>{contest.participants}</b> 人参赛</div>
            <div className="li"><Bookmark /><span className="muted">{tagLine}</span></div>
          </div>
        </div>
        <div className="cc-foot">
          {contest.status === 'running'
            ? <a className="btn btn-sm btn-accent" href={`/courses/${courseId}/exam/${contest.id}`}><Play />进入考试</a>
            : contest.status === 'ended'
              ? <a className="btn btn-sm btn-soft" href={`/courses/${courseId}/exam/${contest.id}`}><BarChart3 />查看榜单</a>
              : <span className="muted t-sm"><Clock style={{ width: 13, height: 13 }} />请在比赛开始前 10 分钟入场</span>}
          {contest.status === 'upcoming' && !contest.registeredUserIds.includes('u-stu') ? <button className="btn btn-sm btn-ghost" onClick={() => { toast('success', `已报名：${contest.title}`); }}>报名</button> : null}
          <span className="sp" />
          <a className="btn btn-sm btn-ghost" href={`/courses/${courseId}/exam/${contest.id}`}><Info />详情</a>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-16">
      <Card className="card-pad mb-16">
        <div className="flex items-center gap-10">
          <Info style={{ color: 'var(--brand)' }} />
          <b>考试须知</b>
          <span className="muted t-sm">考试模式下切屏、复制粘贴、离开全屏将被记录。请在规定时间内完成并交卷。</span>
          <div className="sp" />
          <Badge tone="info">{sorted.length} 场</Badge>
          {upcomingCount > 0 ? <Badge tone="info">未开始 {upcomingCount}</Badge> : null}
          {endedCount > 0 ? <Badge tone="info">已结束 {endedCount}</Badge> : null}
        </div>
      </Card>

      <div className="clist">
        {sorted.map((ct) => <ExamCard key={ct.id} contest={ct} />)}
      </div>
      {!examContests.length ? <EmptyState title="暂无考试" detail="课程尚未发布任何考试。" /> : null}
    </div>
  );
}

function ProblemsTab({ problems, courseId, toast }: { problems: Problem[]; courseId: string; toast: ToastFn }) {
  const [search, setSearch] = useState('');
  const [difficulty, setDifficulty] = useState('all');
  const [status, setStatus] = useState('all');

  const filtered = useMemo(() => {
    return problems.filter((p) => {
      if (difficulty !== 'all' && p.difficulty !== difficulty) return false;
      if (status === 'solved' && !p.solved) return false;
      if (status === 'tried' && (!p.tried || p.solved)) return false;
      if (status === 'todo' && (p.solved || p.tried)) return false;
      if (search && !p.title.includes(search) && !p.id.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [problems, difficulty, status, search]);

  const categoryLabels: Record<string, string> = { difficulty: '难度', status: '状态' };
  const activeFilters = [
    difficulty !== 'all' ? { key: 'difficulty', label: diffName(difficulty), clear: () => setDifficulty('all') } : null,
    status !== 'all' ? { key: 'status', label: ({ solved: '已通过', tried: '尝试过', todo: '未开始' } as Record<string, string>)[status], clear: () => setStatus('all') } : null,
  ].filter(Boolean) as Array<{ key: string; label: string; clear: () => void }>;

  const clearFilters = () => {
    setDifficulty('all');
    setStatus('all');
    setSearch('');
  };

  return (
    <div className="mt-16">
      <Card>
        <CardHeader title="课程题目" icon={<Code2 style={{ color: 'var(--brand)' }} />} action={<Badge tone="info">{problems.length} 题</Badge>} />
        <div className="card-bd">
          <div className="toolbar problem-toolbar">
            <FilterSelect icon={<Layers />} label="难度" value={difficulty} onChange={setDifficulty} options={[
              { value: 'all', label: '全部难度' },
              { value: 'easy', label: '简单' },
              { value: 'mid', label: '中等' },
              { value: 'hard', label: '困难' },
            ]} />
            <FilterSelect icon={<CheckCircle2 />} label="状态" value={status} onChange={setStatus} options={[
              { value: 'all', label: '全部状态' },
              { value: 'solved', label: '已通过' },
              { value: 'tried', label: '尝试过' },
              { value: 'todo', label: '未开始' },
            ]} />
            <div className="sp" />
            <label className="searchbox problem-searchbox"><Search /><input placeholder="搜索题目" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
          </div>

          {activeFilters.length ? (
            <div className="filter-chips">
              {activeFilters.map((f) => (
                <button key={f.key} className="chip" onClick={f.clear}>
                  <span className="chip-cat">{categoryLabels[f.key]}</span>
                  <span className="chip-label">{f.label}</span>
                  <X className="chip-x" />
                </button>
              ))}
              <button className="chip-clear" onClick={clearFilters}>清空全部</button>
            </div>
          ) : null}

          <table className="table problem-table">
            <thead>
              <tr>
                <th className="row-status" />
                <th style={{ width: 46 }}>#</th>
                <th>题目</th>
                <th style={{ width: 90 }}>难度</th>
                <th style={{ width: 150 }}>通过率</th>
                <th style={{ width: 80 }} className="num">提交</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => (
                <tr key={p.id}>
                  <td className="row-status">{p.solved ? <CheckCircle2 className="st-ac" /> : p.tried ? <span style={{ color: 'var(--tle)', width: 16, height: 16, display: 'inline-flex' }}><Clock /></span> : <span style={{ color: 'var(--ink-4)', width: 16, height: 16, display: 'inline-flex' }}><span style={{ width: 8, height: 8, borderRadius: '50%', border: '2px solid currentColor', display: 'block' }} /></span>}</td>
                  <td className="muted mono">{p.id.replace(/^P0*/, '')}</td>
                  <td><a className="title" href={courseProblemHref(courseId, p.id)}>{p.title}</a></td>
                  <td><span className={`diff ${p.difficulty}`}>{diffName(p.difficulty)}</span></td>
                  <td>
                    <span className="acc-mini">
                      <span className="progress"><i style={{ width: `${p.acceptance}%` }} /></span>
                      <span className="muted t-xs tabnum">{p.acceptance}%</span>
                    </span>
                  </td>
                  <td className="num muted tabnum">{p.submissions}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!filtered.length ? <EmptyState title="没有题目" detail="本课程暂未发布专属题目。" /> : null}
        </div>
      </Card>
    </div>
  );
}
