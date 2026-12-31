import { actionError } from '../../shared/api/http';
import { RequestFailure } from '../../shared/components/RequestFailure';
import { canManageCourse } from '../../shared/auth/policy';
import { useListRequest } from '../../shared/hooks/useListRequest';
import { ListPlaceholder } from '../../shared/components/ListPlaceholder';
import { Skeleton } from '../../shared/ui/Skeleton';
import { AppLink } from '../../shared/ui/AppLink';
import { ArrowLeft, Archive, Award, BarChart3, BookOpen, Calendar, CheckCircle2, ChevronRight, ClipboardList, Clock, KeyRound, ListChecks, Megaphone, NotebookPen, Plus, ShieldAlert, Target, Trophy, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../shared/api';
import { AnnouncementList, AnnouncementDetailModal } from '../../shared/components/AnnouncementList';
import type { AnnouncementListItem } from '../../shared/components/AnnouncementList';
import { Badge, Button, Card, CardHeader, EmptyState, Modal, RichText } from '../../shared/ui';
import { FavoriteButton } from '../../shared/components/FavoriteButton';
import { assignmentStatusMeta, courseStatusMeta } from './components/courseManageCells';
import type { Assignment, Course, CourseAnnouncement, CourseStats, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

type Tab = 'overview' | 'homework' | 'exam';

function formatRelative(iso?: string) {
  if (!iso) return '-';
  const now = Date.now();
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '-';
  const diffMin = Math.round((then - now) / 60000); // 正=未来, 负=过去
  if (diffMin >= 0) {
    // 未来：距开始剩余（此前未处理负值，未来时间会误入"刚刚"）
    if (diffMin < 1) return '即将开始';
    if (diffMin < 60) return `${diffMin} 分钟后`;
    const hr = Math.round(diffMin / 60);
    if (hr < 24) return `${hr} 小时后`;
    return `${Math.round(hr / 24)} 天后`;
  }
  const past = -diffMin;
  if (past < 1) return '刚刚';
  if (past < 60) return `${past} 分钟前`;
  const pastHr = Math.round(past / 60);
  if (pastHr < 24) return `${pastHr} 小时前`;
  const pastDay = Math.round(pastHr / 24);
  if (pastDay < 30) return `${pastDay} 天前`;
  return new Date(iso).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
}

function fmt(iso?: string) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toAnnouncementItem(a: CourseAnnouncement): AnnouncementListItem {
  return {
    id: a.id,
    avatar: a.authorAvatar || (a.authorName || '师').charAt(0),
    tone: 'g3',
    name: a.authorName || '教师',
    group: '公告',
    time: formatRelative(a.createdAt),
    title: a.title,
    preview: a.title,
    body: a.contentMd || a.title,
  };
}

/** 学生端：课程详情（总览/作业/考试 + 加课码加入） */
export function CourseDetailPage({ user, toast, courseId }: { user: User; toast: ToastFn; courseId: string }) {
  const [course, setCourse] = useState<Course | null>(null);
  const lessons = useListRequest();
  const notices = useListRequest();
  const metrics = useListRequest();
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [stats, setStats] = useState<CourseStats | null>(null);
  const [announcements, setAnnouncements] = useState<CourseAnnouncement[]>([]);
  const [activeAnn, setActiveAnn] = useState<AnnouncementListItem | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('overview');
  const [code, setCode] = useState('');
  // 封面 URL 有值但加载失败（失效链接/被删）时回退默认封面，避免破图
  const [coverError, setCoverError] = useState(false);

  const canViewStats = (c: Course) => c.myRole != null || canManageCourse(user, c)
    || !!user.capabilities?.includes('course.manage.all');
  const joined = course != null && canViewStats(course);

  const courseRequest = useListRequest();
  const load = () => {
    setCoverError(false);
    courseRequest.run(() => api.getCourse(courseId), c => {
      setCourse(c);
      if (canViewStats(c)) {
        lessons.run(() => api.listAssignments(courseId), setAssignments);
        metrics.run(() => api.getCourseStats(courseId), setStats);
        notices.run(() => api.listCourseAnnouncements(courseId), setAnnouncements);
      } else {
        setAssignments([]); setStats(null); setAnnouncements([]);
      }
    });
  };
  useEffect(() => { load(); }, [user, courseId]);

  if (courseRequest.failed) {
    return <RequestFailure resource="课程" error={courseRequest.error} retry={load} backHref="/courses/browse" backLabel="返回课程列表" />;
  }
  if (!course || course.id !== courseId) return <Skeleton layout="detail" />;

  const join = async () => {
    if (!code.trim()) return toast('error', '请输入加课码');
    try {
      await api.joinCourse(courseId, code.trim().toUpperCase());
      toast('success', '已加入课程');
      load();
    } catch (error) {
      toast('error', actionError(error, '加课码不正确'));
    }
  };

  const homeworkList = assignments.filter((a) => a.type === 'homework');
  const examList = assignments.filter((a) => a.type === 'exam');
  const manager = canManageCourse(user, course) || user.capabilities?.includes('course.manage.all');
  const scoreOf = (assignmentId: string) => manager ? undefined : stats?.assignmentScores?.find((s) => s.assignmentId === assignmentId);
  const status = courseStatusMeta(course.status);
  // 归档课程只读可见：作业/考试停止开放（后端 getAssignment 亦拦截，这里前端提示）
  const archived = course.status === 'archived';

  return (
    <div>
      {!joined ? (
        <>
          {/* 未加入视角：封面 + 课程信息 + 加入操作（不暴露作业/考试等成员内容） */}
          <div className="course-hero">
            {course.coverUrl && !coverError
              ? <img className="hero-cover" src={course.coverUrl} alt={course.name} loading="lazy" onError={() => setCoverError(true)} />
              : (
                <div className="hero-cover hero-cover-empty">
                  <span className="ph-dot" aria-hidden="true" />
                  <span className="ph-text">{course.name}</span>
                </div>
              )}
            <div className="hero-main">
              <div className="flex items-center gap-8 wrap">
                <Badge tone="info"><BookOpen />{course.visibility === 'public' ? '公开课程' : '加课码课程'}</Badge>
                <Badge tone="muted">{status.label}</Badge>
              </div>
              <h1>{course.name}</h1>
              <p className="muted">任课教师 {course.ownerName || '教师'} · {course.memberCount} 名学生</p>
              {course.brief || course.description ? <p style={{ marginTop: 10 }}>{course.brief || course.description}</p> : null}
              <div className="hero-actions">
                {course.visibility === 'public' ? (
                  <Button className="btn-primary" icon={<Plus />}
                    onClick={async () => {
                      try {
                        await api.joinCourse(courseId);
                        toast('success', '已加入课程');
                        load();
                      } catch (error) {
                        toast('error', actionError(error, '加入失败，课程可能未开放'));
                      }
                    }}>
                    加入课程
                  </Button>
                ) : (
                  <div className="flex gap-6" style={{ alignItems: 'center' }}>
                    <input className="input" style={{ width: 140 }} placeholder="加课码" value={code} onChange={(e) => setCode(e.target.value)} />
                    <Button className="btn-primary" icon={<KeyRound />} onClick={join}>加入</Button>
                  </div>
                )}
              </div>
            </div>
          </div>
          <p className="muted t-sm" style={{ marginTop: 14 }}>加入课程后可查看公告、作业与考试，并参与学习统计。</p>
        </>
      ) : (
        <>
          <div className="page-head">
            <div className="copy">
              <h2>{course.name}</h2>
              <p>{course.brief || course.description || '暂无简介'} · {course.ownerName || '教师'} · {course.memberCount} 人</p>
            </div>
          </div>

          <div className="course-hero">
            {course.coverUrl && !coverError ? (
              <img className="hero-cover" src={course.coverUrl} alt={course.name} loading="lazy" onError={() => setCoverError(true)} />
            ) : (
              <div className="hero-cover hero-cover-empty">
                <span className="ph-dot" aria-hidden="true" />
                <span className="ph-text">{course.name}</span>
              </div>
            )}
            <div className="hero-main">
              <div className="flex items-center gap-8 wrap">
                <Badge tone="info"><BookOpen />{course.visibility === 'public' ? '公开课程' : '加课码课程'}</Badge>
                {archived ? <Badge tone="muted"><Archive />已归档</Badge> : null}
              </div>
              <h1>{course.name}</h1>
              <p className="muted">任课教师 {course.ownerName || '教师'} · 加课码 {course.joinCode} · {course.memberCount} 名学生 · 状态 {status.label}</p>
              <div className="hero-actions">
                <Button className="btn-ghost" icon={<BookOpen />} onClick={() => setDetailOpen(true)}>课程详情</Button>
                <FavoriteButton type="course" targetId={course.id} favorited={course.favorited} size={17} toast={toast} />
              </div>
            </div>
            <div className="hero-stats">
              {metrics.loading || metrics.failed || !stats ? (
                <ListPlaceholder resource="课程统计" request={metrics} layout="metrics" />
              ) : <>
                <div className="stat">
                  <div className="top"><span className="ico"><NotebookPen /></span>{manager ? '已批改' : '课程待办'}</div>
                  <div className="num">{manager ? stats.gradedCount : stats.pendingCount}</div>
                  <span className="muted t-sm">共 {stats.homeworkCount + stats.examCount} 次作业/考试</span>
                </div>
                <div className="stat">
                  <div className="top"><span className="ico"><Award /></span>{manager ? '班级均分' : '考试平均得分率'}</div>
                  <div className="num">{manager ? (stats.classAvgScore ?? '—') : (stats.myScore ?? '—')}
                    <small>{!manager && stats.myScore != null ? '%' : ''}</small></div>
                  <span className="muted t-sm">{manager ? '按学生累计分计算' : '已公布成绩中通过 ' + stats.mySolved + ' 题'}</span>
                </div>
                <div className="stat">
                  <div className="top"><span className="ico c"><Target /></span>课程题目</div>
                  <div className="num">{stats.problemCount}</div>
                  <span className="muted t-sm">全部题单去重</span>
                </div>
              </>}
            </div>
          </div>

          <div className="tabs mt-16 tab-hscroll">
            {([
              ['overview', '课程总览', BookOpen],
              ['homework', '课程作业', ClipboardList],
              ['exam', '课程考试', BarChart3],
            ] as [Tab, string, typeof BookOpen][]).map(([key, label, Icon]) => (
              <button key={key} className={`tab ${tab === key ? 'active' : ''}`} onClick={() => setTab(key)}><Icon />{label}</button>
            ))}
          </div>

          {lessons.failed || (lessons.loading && !assignments.length) ? (
            <ListPlaceholder resource="作业和考试" request={lessons} layout="list" />
          ) : tab === 'overview' ? (
            <OverviewTab notices={notices} course={course} assignments={assignments} announcements={announcements} onOpenAnn={setActiveAnn} onOpenHw={() => setTab('homework')} />
          ) : tab === 'homework' ? (
            archived ? <ArchivedNotice label="作业" /> : <AssignmentListTab kind="homework" assignments={homeworkList} courseId={courseId} scoreOf={scoreOf} toast={toast} />
          ) : (
            archived ? <ArchivedNotice label="考试" /> : <AssignmentListTab kind="exam" assignments={examList} courseId={courseId} scoreOf={scoreOf} toast={toast} />
          )}

          <AnnouncementDetailModal announcement={activeAnn} onClose={() => setActiveAnn(null)} />
          <Modal title={`课程详情 · ${course.name}`} open={detailOpen} onClose={() => setDetailOpen(false)} wide>
            {course.description ? (
              <RichText text={course.description} />
            ) : (
              <p className="muted">{course.brief || '教师暂未填写课程详情。'}</p>
            )}
          </Modal>
        </>
      )}
    </div>
  );
}

function OverviewTab({ notices, course, assignments, announcements, onOpenAnn, onOpenHw }: {
  course: Course;
  assignments: Assignment[];
  notices: ReturnType<typeof useListRequest>;
  announcements: CourseAnnouncement[];
  onOpenAnn: (a: AnnouncementListItem) => void;
  onOpenHw: () => void;
}) {
  const status = courseStatusMeta(course.status);
  const annItems = announcements.map(toAnnouncementItem);

  // 课程进度时间线：作业 + 考试按开始时间倒序混排
  const timeline = useMemo(() => {
    return [...assignments].sort((a, b) => ((b.startsAt ?? '') as string).localeCompare(a.startsAt ?? ''));
  }, [assignments]);

  return (
    <div className="split mt-16">
      <div className="grid">
        <Card>
          <CardHeader title="课程进度" icon={<ListChecks style={{ color: 'var(--brand)' }} />} action={<span className="muted t-sm">共 {timeline.length} 项</span>} />
          <div className="card-bd">
            <div className="course-timeline">
              {timeline.map((a) => (
                <div className="ct-item" key={a.id}>
                  <div className={`ct-dot ${a.type === 'exam' ? 'exam' : ''}`} />
                  <div className="ct-body">
                    <div className="ct-top">
                      <b className="ct-title">
                        <AppLink href={`/courses/${course.id}/${a.type === 'exam' ? 'exam' : 'homework'}/${a.id}`}>
                          {a.type === 'exam'
                            ? <><Trophy style={{ color: 'var(--wa)', width: 14, height: 14 }} /> {a.title}</>
                            : <><NotebookPen style={{ color: 'var(--brand)', width: 14, height: 14 }} /> {a.title}</>}
                        </AppLink>
                      </b>
                      <span className="t-xs muted">{formatRelative(a.startsAt)}</span>
                    </div>
                    <div className="ct-meta">
                      <Badge tone="info">{a.type === 'exam' ? '考试' : '作业'}</Badge>
                      <span className="muted t-sm">{a.problemCount} 题{a.type === 'homework' && a.status === 'published' && a.allowLate !== false ? ' · 允许逾期' : ''}</span>
                      <div className="sp" />
                      <Badge tone={assignmentStatusMeta(a.status, a).tone}>{assignmentStatusMeta(a.status, a).label}</Badge>
                      <span className="muted t-sm">截止 {fmt(a.endsAt)}</span>
                    </div>
                  </div>
                </div>
              ))}
              {!timeline.length ? <EmptyState title="暂无作业或考试" detail="课程发布作业或考试后会显示在这里。" icon={<ClipboardList />} /> : null}
            </div>
          </div>
        </Card>
      </div>

      <div className="grid">
        <Card className="card-pad course-info-card">
          <div className="sec-h"><BookOpen style={{ width: 14, height: 14 }} /> 课程信息</div>
          <div className="kv">
            <dt>课程名称</dt><dd>{course.name}</dd>
            <dt>加课码</dt><dd className="mono">{course.joinCode}</dd>
            <dt>可见性</dt><dd>{course.visibility === 'public' ? '公开加入' : '凭加课码加入'}</dd>
            <dt>任课教师</dt><dd>{course.ownerName || '教师'}</dd>
            <dt>学生数</dt><dd>{course.memberCount} 人</dd>
            <dt>状态</dt><dd><Badge tone={status.tone}>{status.label}</Badge></dd>
          </div>
          <div className="divider" />
          <div className="sec-h">课程简介</div>
          <p className="muted" style={{ lineHeight: 1.7 }}>{course.brief || course.description || '教师暂未填写课程简介。'}</p>
        </Card>

        <Card>
          <CardHeader title="课程公告" icon={<Megaphone style={{ color: 'var(--brand)' }} />} />
          <div className="card-bd">
            {notices.failed || (notices.loading && !annItems.length) ? <ListPlaceholder resource="课程公告" request={notices} layout="text" /> : annItems.length ? (
              <AnnouncementList announcements={annItems.slice(0, 5)} onOpen={onOpenAnn} showTitle />
            ) : (
              <EmptyState title="暂无公告" detail="教师发布课程公告后会显示在这里。" icon={<Megaphone />} />
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

function AssignmentListTab({ kind, assignments, courseId, scoreOf, toast }: {
  kind: 'homework' | 'exam';
  assignments: Assignment[];
  courseId: string;
  scoreOf: (assignmentId: string) => { score: number; solved: number } | undefined;
  toast: ToastFn;
}) {
  const isExam = kind === 'exam';
  return (
    <div className="mt-16">
      {isExam && assignments.length > 0 ? (
        <Card className="card-pad mb-16">
          <div className="flex items-center gap-10 exam-notice">
            <ShieldAlert style={{ color: 'var(--brand)' }} />
            <b>考试须知</b>
            <span className="muted t-sm">考试模式下切屏、复制粘贴、离开全屏将被记录。请在规定时间内完成并交卷。</span>
            <div className="sp" />
            <Badge tone="info">{assignments.length} 场</Badge>
          </div>
        </Card>
      ) : null}

      <Card>
        <CardHeader title={isExam ? '课程考试' : '课程作业'} icon={isExam ? <BarChart3 style={{ color: 'var(--wa)' }} /> : <ClipboardList style={{ color: 'var(--brand)' }} />} action={<Badge tone="info">{assignments.length} 次</Badge>} />
        <div className="card-bd">
          <div className="scroll-x">
            <table className="table problem-table">
            <thead>
              <tr>
                <th>标题</th>
                <th style={{ width: 210 }}>时间窗</th>
                <th style={{ width: 80 }}>题目</th>
                <th style={{ width: 100 }}>状态</th>
                <th style={{ width: 100 }}>我的得分</th>
                <th style={{ width: 90 }}></th>
              </tr>
            </thead>
            <tbody>
              {assignments.map((a) => {
                const score = scoreOf(a.id);
                const status = assignmentStatusMeta(a.status, a);
                const href = isExam ? `/courses/${courseId}/exam/${a.id}` : `/courses/${courseId}/homework/${a.id}`;
                return (
                  <tr key={a.id}>
                    <td>
                      <AppLink className="title" href={href}>{a.title}</AppLink>
                      <div className="muted t-sm mt-4">{a.status !== 'published' ? status.label : isExam || a.allowLate === false ? '不允许逾期提交' : '允许逾期提交'}{a.maxSubmissions ? ` · 最多 ${a.maxSubmissions} 次提交` : ''}</div>
                    </td>
                    <td className="muted"><Calendar style={{ width: 14, height: 14 }} />{fmt(a.startsAt)} ~ {fmt(a.endsAt)}</td>
                    <td className="tabnum">{a.problemCount}</td>
                    <td><Badge tone={status.tone}>{status.label}</Badge></td>
                    <td className="tabnum">{a.status === 'graded' && score != null ? <span style={{ color: 'var(--ac)', fontWeight: 700 }}>{score.score}</span> : <span className="muted">—</span>}</td>
                    <td><AppLink className="btn btn-sm btn-primary" href={href}>进入 <ChevronRight style={{ width: 14, height: 14 }} /></AppLink></td>
                  </tr>
                );
              })}
            </tbody>
            </table>
          </div>
          {!assignments.length ? <EmptyState title={isExam ? '暂无考试' : '暂无作业'} detail={isExam ? '课程尚未发布任何考试。' : '课程尚未发布作业。'} icon={<ClipboardList />} /> : null}
        </div>
      </Card>
    </div>
  );
}

/** 归档课程的作业/考试只读提示（归档语义：只读可见，作业考试停止开放） */
function ArchivedNotice({ label }: { label: string }) {
  return (
    <Card className="mt-16">
      <EmptyState
        title={`课程已归档，${label}已停止开放`}
        icon={<Archive />}
        detail="该课程已归档为只读状态，学生无法进入作业与考试。可继续查看课程信息与公告。"
      />
    </Card>
  );
}
