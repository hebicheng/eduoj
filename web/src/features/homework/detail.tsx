import {
  Calendar,
  CheckCircle2,
  Circle,
  CircleDot,
  Clock,
  Eye,
  History,
  ListChecks,
  NotebookPen,
  Play,
  Table,
  Trophy,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { createDemoHomeworkSubmissions } from '../../shared/demoSubmissions';
import { Badge, Button, Card, CardHeader, diffName, EmptyState } from '../../shared/ui';
import type { Homework, Problem, Submission, User } from '../../shared/types';
import { SubmissionTable } from '../../shared/components/SubmissionTable';
import { SubmissionDetailDrawer } from '../../shared/components/SubmissionDetailDrawer';
import { normalizeProblemIdLike, sameProblem } from '../../shared/lib/problemIdentity';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

function formatDate(value: string) {
  const d = new Date(value);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatRemaining(deadlineAt: string) {
  const remain = new Date(deadlineAt).getTime() - Date.now();
  if (remain <= 0) return '已截止';
  const days = Math.floor(remain / 86400000);
  const hours = Math.floor((remain % 86400000) / 3600000);
  if (days > 0) return `${days} 天 ${hours} 小时`;
  return `${hours} 小时`;
}

function homeworkProblemHref(courseId: string, homeworkId: string, problemId: string) {
  return `/courses/${courseId}/homework/${homeworkId}/problems/${normalizeProblemIdLike(problemId)}`;
}

type Tab = 'problems' | 'submissions';

export function HomeworkPage({ user, courseId, homeworkId, toast }: { user: User; courseId: string; homeworkId: string; toast: ToastFn }) {

  const [homework, setHomework] = useState<Homework | null>(null);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [submissionDemos, setSubmissionDemos] = useState<Submission[]>([]);
  const [tab, setTab] = useState<Tab>('problems');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!homeworkId) { setLoading(false); return; }
    Promise.all([
      // 取全部 homework,再用 id 过滤(因为后端没有 GET /api/homeworks/:id,只有 /api/homeworks/my)
      api.listHomeworks('my').then((items) => items.find((h) => h.id === homeworkId) || null),
      api.listProblems({}),
      api.listSubmissions({ contextType: 'homework', contextId: homeworkId }).then((res) => res.data ?? []).catch(() => []),
    ]).then(([hw, proms, subs]) => {
      setHomework(hw);
      setProblems(proms);
      setSubmissions(subs);
      setSubmissionDemos(hw && !subs.length ? createDemoHomeworkSubmissions(hw, user) : []);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, [homeworkId, user]);

  if (loading) return <EmptyState title="正在加载作业详情" detail="请稍候。" />;
  if (!homework) return <EmptyState title="作业不存在" detail="该作业可能已被删除。" />;

  // 题目完成情况统计
  const problemStats = homework.problems.map((item) => {
    const problem = problems.find((p) => sameProblem(p, item.problemId));
    return { ...item, problem };
  });

  const solvedCount = problemStats.filter((p) => p.problem?.solved).length;
  const triedCount = problemStats.filter((p) => p.problem?.tried && !p.problem?.solved).length;
  const totalProblems = homework.problems.length;

  // 我的提交记录(按时间倒序)
  const mySubmissions = submissions
    .filter((s) => s.userId === user.id)
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  const visibleSubmissions = submissionDemos.length ? submissionDemos : mySubmissions;
  const probLabelMap = Object.fromEntries(homework.problems.map((item) => [normalizeProblemIdLike(item.problemId), item.label]));
  const currentScore = homework.problems.reduce((sum, item) => {
    const best = mySubmissions
      .filter((submission) => normalizeProblemIdLike(submission.problemId) === normalizeProblemIdLike(item.problemId))
      .reduce((acc, submission) => Math.max(acc, submission.score), 0);
    return sum + Math.min(best, item.score);
  }, 0);

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>作业详情</h2>
          <p>课程: <a className="brand-link" href={`/courses/${courseId}`}>数据结构 CS2024-DS</a> · 查看题目和提交记录</p>
        </div>
        <div className="sp" />
        <Button className="btn-ghost btn-sm" icon={<History />} onClick={() => setTab('submissions')}>提交记录</Button>
        <Button className="btn-primary btn-sm" icon={<Play />} onClick={() => setTab('problems')}>开始做题</Button>
      </div>

      {/* Hero 作业概览 */}
      <div className="homework-hero">
        <div className="hero-copy">
          <Badge tone="brand"><NotebookPen />作业</Badge>
          <h1>{homework.title}</h1>
          <p className="muted mt-8">CS2024-DS · 数据结构 · 王建国老师</p>
          <div className="hero-actions">
            <Button className="btn-primary" icon={<Play />} onClick={() => setTab('problems')}>开始做题</Button>
            <Button className="btn-ghost" icon={<Calendar />}>截止 {formatDate(homework.deadlineAt)}</Button>
            <a className="btn btn-ghost" href={`/courses/${courseId}`}>返回课程</a>
          </div>
        </div>
        <div className="hero-stats">
          <div className="hstat">
            <div className="num">{totalProblems}</div>
            <div className="lbl">总题数</div>
          </div>
          <div className="hstat">
            <div className="num" style={{ color: 'var(--ac)' }}>{solvedCount}</div>
            <div className="lbl">已通过</div>
          </div>
          <div className="hstat">
            <div className="num">{currentScore}</div>
            <div className="lbl">当前得分</div>
          </div>
          <div className="hstat">
            <div className="num">{mySubmissions.length}</div>
            <div className="lbl">已提交次数</div>
          </div>
          <div className="hstat">
            <div className="num"><Clock style={{ width: 20, height: 20, color: 'var(--tle)' }} /></div>
            <div className="lbl">{formatRemaining(homework.deadlineAt)}</div>
          </div>
        </div>
      </div>

      {/* Tab 切换 */}
      <div className="tabs mt-16">
        <button className={`tab ${tab === 'problems' ? 'active' : ''}`} onClick={() => setTab('problems')}>
          <ListChecks />题目 {totalProblems}
        </button>
        <button className={`tab ${tab === 'submissions' ? 'active' : ''}`} onClick={() => setTab('submissions')}>
          <Table />提交记录 {visibleSubmissions.length}
        </button>
      </div>

      {tab === 'problems' ? (
        <ProblemsTab problemStats={problemStats} homeworkId={homework.id} courseId={courseId} />
      ) : (
        <SubmissionsTab submissions={visibleSubmissions} problems={problems} courseId={courseId} probLabels={probLabelMap} demoMode={submissionDemos.length > 0} />
      )}
    </div>
  );
}

function ProblemsTab({
  problemStats,
  homeworkId,
  courseId,
}: {
  problemStats: Array<{ label: string; problemId: string; score: number; problem?: Problem }>;
  homeworkId: string;
  courseId: string;
}) {
  const solved = problemStats.filter((p) => p.problem?.solved).length;
  const progressPct = problemStats.length ? Math.round((solved / problemStats.length) * 100) : 0;
  return (
    <div className="mt-16">
      <Card className="card-pad mb-16">
        <div className="flex items-center gap-12">
          <div className="ring-wrap" style={{ gap: 12 }}>
            <svg className="ring" style={{ width: 64, height: 64 }} viewBox="0 0 36 36" aria-label={`已完成 ${progressPct}%`}>
              <circle cx="18" cy="18" r="15.9" fill="none" stroke="#eceef1" strokeWidth="3.4" />
              <circle cx="18" cy="18" r="15.9" fill="none" stroke="var(--ac)" strokeWidth="3.4" strokeDasharray="100" strokeDashoffset={100 - progressPct} strokeLinecap="round" transform="rotate(-90 18 18)" />
              <text x="18" y="19" textAnchor="middle" fontSize="10" fontWeight="800" fill="var(--ink)">{solved}/{problemStats.length}</text>
            </svg>
          </div>
          <div>
            <b>完成进度</b>
            <p className="muted t-sm mt-4">已通过 {solved} 题 · 尝试过 {problemStats.filter((p) => p.problem?.tried && !p.problem?.solved).length} 题 · 未开始 {problemStats.filter((p) => !p.problem?.solved && !p.problem?.tried).length} 题</p>
          </div>
        </div>
      </Card>

      <Card>
        <table className="table problem-table">
          <thead>
            <tr>
              <th className="row-status" />
              <th style={{ width: 46 }}>#</th>
              <th>题目</th>
              <th style={{ width: 90 }}>难度</th>
              <th style={{ width: 150 }}>通过率</th>
              <th style={{ width: 80 }} className="num">分值</th>
              <th style={{ width: 100 }}>我的状态</th>
              <th style={{ width: 80 }}></th>
            </tr>
          </thead>
          <tbody>
            {problemStats.map((item, index) => {
              const p = item.problem;
              return (
                <tr key={item.problemId}>
                  <td className="row-status">
                    {p?.solved ? <CheckCircle2 className="st-ac" /> : p?.tried ? <CircleDot className="st-try" /> : <Circle className="st-none" />}
                  </td>
                  <td className="muted mono">{item.label}</td>
                  <td>
                    <a className="title" href={homeworkProblemHref(courseId, homeworkId, item.problemId)}>{p?.title || item.problemId}</a>
                  </td>
                  <td>{p ? <span className={`diff ${p.difficulty}`}>{diffName(p.difficulty)}</span> : <span className="muted">—</span>}</td>
                  <td>
                    <span className="acc-mini">
                      <span className="progress"><i style={{ width: `${p?.acceptance ?? 0}%` }} /></span>
                      <span className="muted t-xs tabnum">{p?.acceptance ?? 0}%</span>
                    </span>
                  </td>
                  <td className="num tabnum">{item.score}</td>
                  <td>
                    {p?.solved ? <Badge tone="ac">AC</Badge> : p?.tried ? <Badge tone="tle">尝试过</Badge> : <Badge tone="gray">未开始</Badge>}
                  </td>
                  <td>
                    <a className={`btn btn-sm ${p?.solved ? 'btn-ghost' : 'btn-primary'}`} href={homeworkProblemHref(courseId, homeworkId, item.problemId)}>
                      {p?.solved ? <><Eye />查看</> : <><Play />做题</>}
                    </a>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!problemStats.length ? <EmptyState title="暂无题目" detail="本次作业尚未关联题目。" /> : null}
      </Card>
    </div>
  );
}

function SubmissionsTab({
  submissions,
  problems,
  courseId,
  probLabels,
  demoMode = false,
}: {
  submissions: Submission[];
  problems: Problem[];
  courseId: string;
  probLabels: Record<string, string>;
  demoMode?: boolean;
}) {
  const [selected, setSelected] = useState<Submission | null>(null);

  return (
    <>
      <Card className="submissions-tab mt-16">
        <CardHeader title="提交记录" icon={<Table style={{ color: 'var(--brand)' }} />} action={<span className="muted t-sm">{demoMode ? '演示数据 · ' : ''}共 {submissions.length} 条 · 点击行查看详情</span>} />
        <SubmissionTable
          submissions={submissions}
          problems={problems}
          probLabels={probLabels}
          showUser={false}
          onRowClick={setSelected}
        />
      </Card>
      <SubmissionDetailDrawer
        submission={selected}
        onClose={() => setSelected(null)}
        problemNo={selected ? (probLabels[normalizeProblemIdLike(selected.problemId)] ?? selected.problemId) : undefined}
        titlePrefix="提交"
        problem={selected ? problems.find((p) => sameProblem(p, selected.problemId)) ?? null : null}
      />
    </>
  );
}
