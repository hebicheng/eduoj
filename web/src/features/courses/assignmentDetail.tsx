import { useListRequest } from '../../shared/hooks/useListRequest';
import { ListPlaceholder } from '../../shared/components/ListPlaceholder';
import { Skeleton } from '../../shared/ui/Skeleton';
import { AppLink } from '../../shared/ui/AppLink';
import { ArrowLeft, Award, Calendar, Check, Clock, History, ListChecks, Lock, NotebookPen, Target, Timer, Trophy, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../shared/api';
import { Badge, Button, Card, CardHeader, EmptyState } from '../../shared/ui';
import { SubmissionDetailDrawer } from '../../shared/components/SubmissionDetailDrawer';
import { SubmissionTable } from '../../shared/components/SubmissionTable';
import { ResourceNotFound } from '../../shared/components/ResourceNotFound';
import { normalizeProblemIdLike, sameProblem } from '../../shared/lib/problemIdentity';
import { ContestDetailPage } from '../contests/detail/ContestDetailPage';
import { StandingTab } from '../contests/detail/components/StandingTab';
import { mapProblemStats, mapStandingBoard } from '../contests/utils/standings';
import { problemHref } from '../problems/utils/routing';
import type { Assignment, AssignmentProblem, Contest, ContestStandingBoard, Course, Problem, Submission, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 截止剩余时间：X 天 X 小时（跨天）/ X 小时 X 分（当天） */
function formatRemaining(targetAt: string | null | undefined, now: number) {
  if (!targetAt) return '未设置';
  const ms = new Date(targetAt).getTime() - now;
  if (!Number.isFinite(ms)) return '未设置';
  if (ms <= 0) return '已截止';
  const totalMin = Math.floor(ms / 60000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${mins} 分`;
  return `${mins} 分钟`;
}

function fmt(iso?: string) {
  if (!iso) return '-';
  return iso.slice(0, 16).replace('T', ' ');
}

/**
 * 课程考试详情：直接复用比赛详情壳（考试模式）。
 * assignmentId → activityId 映射后交给 ContestDetailPage；
 * 成绩发布（graded）后学生可看排行榜（成绩单）。
 */
export function CourseExamDetailPage({ user, courseId, examId, toast }: {
  user: User; courseId: string; examId: string; toast: ToastFn;
}) {
  const [activityId, setActivityId] = useState<string | null>(null);
  const [status, setStatus] = useState<string | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api.getAssignment(examId)
      .then((a) => { setActivityId(a.activityId); setStatus(a.status); })
      .catch(() => setFailed(true));
  }, [examId]);

  if (failed) return <ResourceNotFound title="考试不存在或未加入课程" detail="请联系课程教师，或检查链接是否正确。" backHref="/courses/browse" backLabel="返回课程列表" />;
  if (!activityId) return <Skeleton layout="detail" label="正在加载" />;
  return (
    <ContestDetailPage
      user={user}
      contestId={activityId}
      courseId={courseId}
      toast={toast}
      courseMode
      scoresPublished={status === 'graded'}
      examAssignmentId={examId}
    />
  );
}

/** 学生端：作业详情（hero 概览 + 题目/提交记录/成绩单；成绩单复用 OI 榜） */
export function AssignmentDetailPage({ user, toast, courseId, assignmentId }: {
  user: User; toast: ToastFn; courseId: string; assignmentId: string;
}) {
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [course, setCourse] = useState<Course | null>(null);
  const problemRequest = useListRequest();
  const [problems, setProblems] = useState<AssignmentProblem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<'problems' | 'submissions' | 'scores'>('problems');
  const [now, setNow] = useState(() => Date.now());

  // 成绩单（OI 榜）：hero 统计 + 成绩单 Tab 共用，挂载即加载
  const [board, setBoard] = useState<ContestStandingBoard | null>(null);
  const [boardLoading, setBoardLoading] = useState(false);
  const [boardError, setBoardError] = useState<string | null>(null);
  // 我的提交总数（hero「已提交」卡）
  const [submissionTotal, setSubmissionTotal] = useState<number | null>(null);

  const load = () => {
    api.getAssignment(assignmentId).then(setAssignment).catch(() => toast('error', '加载失败')).finally(() => setLoaded(true));
    problemRequest.run(() => api.listAssignmentProblems(assignmentId), setProblems);
    api.getCourse(courseId).then(setCourse).catch(() => {});
  };
  useEffect(() => { load(); }, [user, assignmentId]);

  const loadBoard = useCallback(() => {
    setBoardLoading(true);
    setBoardError(null);
    api.getAssignmentStandings(assignmentId)
      .then(setBoard)
      .catch((e) => {
        setBoard(null);
        setBoardError(e instanceof Error && e.message ? e.message : '成绩尚未发布');
      })
      .finally(() => setBoardLoading(false));
  }, [assignmentId]);

  const loadSubmissionTotal = useCallback(() => {
    api.listSubmissions({ contextType: 'homework', contextId: assignmentId, pageNo: 1, pageSize: 1 })
      .then((res) => setSubmissionTotal(res.page?.total ?? 0))
      .catch(() => setSubmissionTotal(null));
  }, [assignmentId]);

  useEffect(() => {
    loadBoard();
    loadSubmissionTotal();
  }, [loadBoard, loadSubmissionTotal]);

  // 倒计时：仅未截止时每秒 tick
  useEffect(() => {
    if (!assignment?.endsAt) return;
    if (new Date(assignment.endsAt).getTime() <= Date.now()) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [assignment?.endsAt]);

  useEffect(() => {
    if (tab === 'scores') loadBoard();
  }, [tab, loadBoard]);

  const probRefs = useMemo(() => problems.map((p) => ({ label: p.label, problemId: p.problemId })), [problems]);
  const standings = useMemo(() => mapStandingBoard(board, probRefs), [board, probRefs]);
  // 一血/AC 人数复用后端 problemStats，避免前端 O(rows×problems) 重算
  const problemStats = useMemo(() => mapProblemStats(board, probRefs), [board, probRefs]);
  const firstBy = useMemo(() => problemStats.map((s) => s.firstRowIndex), [problemStats]);
  const solveCount = useCallback((i: number) => problemStats[i]?.solvedCount ?? 0, [problemStats]);

  // 所有 hooks 位于条件 return 之前（React hooks 规则）
  const phase = useMemo(() => {
    if (!assignment) return 'running';
    const start = assignment.startsAt ? new Date(assignment.startsAt).getTime() : null;
    const end = assignment.endsAt ? new Date(assignment.endsAt).getTime() : null;
    if (assignment.status === 'closed' || assignment.status === 'graded' || assignment.status === 'archived') return 'ended';
    if (start && now < start) return 'waiting';
    if (end && now >= end) return 'ended';
    return 'running';
  }, [assignment, now]);

  // 我的榜单行（hero 统计：得分/有得分题）
  const myRow = useMemo(() => standings.find((r) => r.me) ?? standings.find((r) => r.id === user.id), [standings, user.id]);
  const myScore = myRow?.totalScore ?? 0;
  const myScored = myRow ? myRow.cells.filter((c) => c.state === 'score' && (c.score ?? 0) > 0).length : 0;

  if (!loaded) return <Skeleton layout="detail" label="正在加载" />;
  if (!assignment) return <EmptyState title="作业不存在或未加入课程" detail="请联系课程教师。" icon={<Lock />} />;

  const phaseMeta = {
    waiting: { label: '未开始', tone: 'gray', icon: Clock },
    running: { label: '进行中', tone: 'ac', icon: Timer },
    ended: { label: '已截止', tone: 'muted', icon: X },
  }[phase];

  // StandingTab 仅用 format/allowVirtual 做 OI 榜渲染，作业固定 OI
  const fakeContest = { id: assignment.id, format: 'OI', allowVirtual: false } as Contest;

  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <AppLink className="muted t-sm" href={`/course/${courseId}`} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <ArrowLeft size={14} /> {course?.name || '返回课程'}
          </AppLink>
        </div>
      </div>

      {/* Hero 作业概览（原型 homework-hero 设计） */}
      <div className="homework-hero">
        <div className="hero-copy">
          <div className="flex items-center gap-8 wrap">
            <Badge tone="brand"><NotebookPen />作业</Badge>
            <Badge tone={phaseMeta.tone}><phaseMeta.icon size={12} /> {phaseMeta.label}</Badge>
            {assignment.status === 'graded' ? <Badge tone="ac"><Check size={12} /> 成绩已发布</Badge> : null}
          </div>
          <h1>{assignment.title}</h1>
          <p className="muted">{course?.name || '课程'} · {course?.ownerName || '教师'} · 截止 {fmt(assignment.endsAt)}
            {assignment.status !== 'published' || assignment.allowLate === false ? '' : ' · 允许逾期提交'}</p>
          <div className="hero-actions">
            <AppLink className="btn btn-ghost" href={`/course/${courseId}`}><ArrowLeft size={16} /> 返回课程</AppLink>
          </div>
        </div>
        <div className="hero-stats">
          <div className="hstat">
            <div className="num">{problemRequest.loading || problemRequest.failed ? '—' : problems.length}</div>
            <div className="lbl">总题数</div>
          </div>
          <div className="hstat">
            <div className="num" style={{ color: 'var(--ac-board)' }}>{board ? myScored : '—'}</div>
            <div className="lbl">有得分</div>
          </div>
          <div className="hstat">
            <div className="num">{board ? myScore : '—'}</div>
            <div className="lbl">当前得分</div>
          </div>
          <div className="hstat">
            <div className="num">{submissionTotal ?? '—'}</div>
            <div className="lbl">已提交</div>
          </div>
          <div className="hstat">
            <div className="num" style={{ fontSize: 14, lineHeight: 1.5 }}>{phase === 'ended' ? '已截止' : formatRemaining(assignment.endsAt, now)}</div>
            <div className="lbl">剩余时间</div>
          </div>
        </div>
      </div>

      {/* 截止/补交提示 */}
      {phase === 'ended' && assignment.status === 'published' && assignment.allowLate !== false ? (
        <div className="callout info mt-16">
          <InfoIcon />
          <div><b>已截止，可补交：</b>截止后提交仍计入成绩，但标记「逾期」。{assignment.maxSubmissions ? `提交次数上限 ${assignment.maxSubmissions} 次。` : ''}</div>
        </div>
      ) : null}

      <div className="tabs mt-16 tab-hscroll">
        <button className={`tab ${tab === 'problems' ? 'active' : ''}`} onClick={() => setTab('problems')}><ListChecks />题目 {problemRequest.loading || problemRequest.failed ? '—' : problems.length}</button>
        <button className={`tab ${tab === 'submissions' ? 'active' : ''}`} onClick={() => setTab('submissions')}><History />提交记录 {submissionTotal ?? '—'}</button>
        <button className={`tab ${tab === 'scores' ? 'active' : ''}`} onClick={() => setTab('scores')}><Trophy />成绩单</button>
      </div>

      {tab === 'problems' ? (
        <Card className="mt-16">
          <CardHeader
            title="题目"
            icon={<ListChecks style={{ color: 'var(--brand)' }} />}
            action={<span className="muted t-sm">{problemRequest.loading || problemRequest.failed ? '—' : problems.length} 题</span>}
          />
          <div className="scroll-x"><table className="table problem-table">
            <thead><tr><th style={{ width: 64 }}>题号</th><th>标题</th><th style={{ width: 90 }}>满分</th><th style={{ width: 100 }}>我的得分</th><th style={{ width: 120 }}></th></tr></thead>
            <tbody>
              {problems.map((p, i) => {
                const cell = myRow?.cells[i];
                // 提交过（cell 非 empty/pend）即显示得分（0 分也显示）；未提交显示 —
                const attempted = cell != null && cell.state !== 'empty' && cell.state !== 'pend';
                const score = cell?.state === 'score' ? (cell.score ?? 0) : 0;
                return (
                  <tr key={i}>
                    <td className="muted">{p.label}</td>
                    <td>{p.title || `题目 ${p.label}`}</td>
                    <td className="muted">{typeof p.score === 'number' ? p.score : '—'}</td>
                    <td>{attempted ? <span style={{ color: 'var(--ac-board)', fontWeight: 700 }}>{score}</span> : <span className="muted">—</span>}</td>
                    <td><AppLink className="btn btn-sm btn-ghost" href={problemHref('homework', p.problemId, assignmentId, courseId)}>去解题 →</AppLink></td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
          {problemRequest.failed || (problemRequest.loading && !problems.length) ? <ListPlaceholder request={problemRequest} layout="table" /> : problems.length === 0 ? <EmptyState title="题目尚未开放" detail="教师配置题目后即可开始。" icon={<Clock />} /> : null}
        </Card>
      ) : tab === 'submissions' ? (
        <HomeworkSubmissionsTab assignmentId={assignmentId} courseId={courseId} probLabels={Object.fromEntries(problems.map((p) => [normalizeProblemIdLike(p.problemId), p.label]))} />
      ) : (
        <div className="mt-16">
          {boardLoading ? (
            <Skeleton layout="table" label="正在加载成绩单" />
          ) : boardError ? (
            <EmptyState title="成绩尚未发布" detail="教师发布成绩后，这里会展示本作业的 OI 成绩单。" icon={<Clock />} />
          ) : (
            <StandingTab
              contest={fakeContest}
              probLabels={probRefs.map((p) => p.label)}
              standings={standings}
              frozen={Boolean(board?.frozen)}
              firstBy={firstBy}
              solveCount={solveCount}
              pageFull={false}
              onToggleFull={() => {}}
              onRefresh={loadBoard}
              loading={boardLoading}
              updatedAt={board?.updatedAt}
              format={board?.format || 'OI'}
            />
          )}
        </div>
      )}
    </div>
  );
}

function InfoIcon() {
  return <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" style={{ flex: 'none', marginTop: 2 }}><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" strokeLinecap="round" /></svg>;
}

/** 作业提交记录（真实 API：contextType=homework + assignmentId） */
function HomeworkSubmissionsTab({ assignmentId, courseId, probLabels }: {
  assignmentId: string; courseId: string; probLabels: Record<string, string>;
}) {
  const [pageNo, setPageNo] = useState(1);
  const [filters, setFilters] = useState<{ problemId?: string; verdict?: string; keyword?: string }>({});
  const [items, setItems] = useState<Submission[]>([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<Submission | null>(null);

  const request = useListRequest();
  const load = useCallback(() => {
    request.run(() => api.listSubmissions({ contextType: 'homework', contextId: assignmentId, pageNo, pageSize: 20, ...filters }),
      res => { setItems(res.data ?? []); setTotal(res.page?.total ?? 0); });
  }, [assignmentId, pageNo, filters]);

  useEffect(() => { load(); }, [load]);

  const problems = useMemo<Problem[]>(() => Array.from(new Map(items.map((item) => {
    const id = normalizeProblemIdLike(item.problemId);
    return [id, { id, idInt: Number(id), title: item.problemTitle ?? item.problemId, difficulty: item.problemDifficulty ?? 'mid' } as Problem];
  })).values()), [items]);

  return (
    <>
      <Card className="submissions-tab mt-16">
        <CardHeader
          title="提交记录"
          icon={<History style={{ color: 'var(--brand)' }} />}
          action={<span className="muted t-sm">共 {total} 条 · 点击行查看详情</span>}
        />
        {request.failed && <ListPlaceholder request={request} layout="table" />}
        <SubmissionTable
          loading={request.loading}
          hideEmptyState={request.failed}
          submissions={items}
          problems={problems}
          probLabels={probLabels}
          problemLink={(submission) => problemHref('homework', submission.problemId, assignmentId, courseId)}
          showUser
          onRowClick={setSelected}
          serverPage={{ pageNo, pageSize: 20, total, onChange: (page) => { setPageNo(page); } }}
          onFilterChange={(next) => { setFilters(next); setPageNo(1); }}
        />
      </Card>
      <SubmissionDetailDrawer
        submission={selected}
        onClose={() => setSelected(null)}
        problemNo={selected ? (probLabels[normalizeProblemIdLike(selected.problemId)] ?? selected.problemId) : undefined}
        titlePrefix="提交"
        problem={selected ? problems.find((p) => sameProblem(p, selected.problemId)) ?? null : null}
        user={null}
      />
    </>
  );
}
