import { actionError } from '../../shared/api/http';
import { SkeletonBar } from '../../shared/ui/Skeleton';
import { useListRequest } from '../../shared/hooks/useListRequest';
import { ListPlaceholder } from '../../shared/components/ListPlaceholder';
import { ArrowLeft, Award, BarChart3, BookOpen, CheckCircle2, ClipboardList, Clock, GraduationCap, KeyRound, NotebookPen, Plus, Search, SearchX, Sparkle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, type CourseSuggestion, type MyCourseStats } from '../../shared/api';
import { navigate } from '../../shared/lib/router';
import { displayName } from '../../shared/lib/userIdentity';
import { Badge, Button, Card, CardHeader, EmptyState, Modal, Pagination, SearchBox, useSearchKeywordState } from '../../shared/ui';
import { courseStatusMeta, courseVisibilityMeta } from './components/courseManageCells';
import type { Course, CourseStats, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const EMPTY_MY_STATS: MyCourseStats = { courseCount: 0, pendingCount: 0, homeworkCount: 0, examCount: 0, problemCount: 0, solvedCount: 0, avgScore: null };

function Greeting({ user, courseCount, pendingTotal, avgScore }: { user: User; courseCount: number; pendingTotal: number; avgScore: number | null }) {
  const hour = new Date().getHours();
  const greet = hour < 6 ? '夜深了' : hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好';
  return (
    <div className="hero-panel">
      {/* 装饰：错落四角星（纯点缀，不参与布局/交互） */}
      <div className="hero-deco" aria-hidden="true">
        <span className="spark s1"><Sparkle /></span>
        <span className="spark s2"><Sparkle /></span>
        <span className="spark s3"><Sparkle /></span>
      </div>
      <div className="copy">
        <Badge tone="info"><GraduationCap />我的课程</Badge>
        <h2>{greet}，{displayName(user)}</h2>
        <p>你已加入 {courseCount} 门课程{pendingTotal > 0 ? `，还有 ${pendingTotal} 项课程待办` : '，保持节奏'}{courseCount ? '，把每天的小进步积累成能力。' : '，去右上角用加课码加入第一门课吧。'}</p>
      </div>
      <div className="metric" style={{ minWidth: 160 }}>
        <div className="label"><Award />考试平均得分率</div>
        <div className="value">{avgScore != null ? avgScore : '-'}<small>{avgScore != null ? '%' : ''}</small></div>
        <p className="muted t-sm mt-8">按已公布成绩的考试场次平均</p>
      </div>
    </div>
  );
}

function CourseCard({ course, stats, manager, failed, onClick }: { course: Course; stats?: CourseStats; manager: boolean; failed: string; onClick: () => void }) {
  const status = courseStatusMeta(course.status);
  return (
    <button className="course-card" onClick={onClick} style={{ textAlign: 'left', cursor: 'pointer' }}>
      {course.coverUrl ? (
        <img className="cover" src={course.coverUrl} alt={course.name} loading="lazy" />
      ) : (
        <div className="cover placeholder">
          <span className="ph-dot" aria-hidden="true" />
          <span className="ph-text">{course.name || '未命名课程'}</span>
        </div>
      )}
      <div className="body">
        <div className="title-row"><h3>{course.name}</h3></div>
        <div className="meta-row">{course.ownerName || '教师'} · {course.memberCount} 人</div>
        <p className="desc">{course.brief || course.description || '暂无简介'}</p>
        <div className="foot-row">
          <div className="top-row">
            <Badge tone={course.visibility === 'public' ? 'ac' : 'gray'}>{course.visibility === 'public' ? '公开加入' : '加课码'}</Badge>
            <Badge tone={status.tone}>{status.label}</Badge>
          </div>
          <div className="sp" />
          {!stats ? (failed ? <span className="muted">{failed}</span> : <SkeletonBar width={100} />) : manager ? (
            <Badge tone="info"><CheckCircle2 />已批改 {stats.gradedCount} 项</Badge>
          ) : <>
            <div className="score"><BarChart3 />考试均分 {stats.myScore == null ? '—' : stats.myScore + '%'}</div>
            {stats.pendingCount > 0 ? <Badge tone="info"><Clock />{stats.pendingCount} 项待办</Badge> : <Badge tone="info"><CheckCircle2 />暂无待办</Badge>}
          </>}
        </div>
      </div>
    </button>
  );
}

/** 学生端：我的课程（加入课程入口 + 课程统计） */
export function CourseListPage({ user, toast }: { user: User; toast: ToastFn }) {
  // 服务端分页 + 搜索（docs/19）：items/total
  const [courses, setCourses] = useState<Course[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(12);
  const { inputValue: keywordInput, keyword, setInputValue: setKeywordInput, commitKeyword } = useSearchKeywordState();
  const [batchFailed, setBatchFailed] = useState('');
  const [statsMap, setStatsMap] = useState<Record<string, CourseStats>>({});
  // 跨课程聚合统计（GET /api/courses/stats/my）：主页 KPI 用，不随分页/搜索变化
  const statsRequest = useListRequest();
  const [myStats, setMyStats] = useState<MyCourseStats>(EMPTY_MY_STATS);
  const [joinOpen, setJoinOpen] = useState(false);
  const [code, setCode] = useState('');

  const request = useListRequest();
  const load = () => {
    request.run(() => api.listCourses({ keyword: keyword || undefined, pageNo: page, pageSize }), (result, isCurrent) => {
      setCourses(result.items);
      setTotal(result.total);
      setBatchFailed('');
      setStatsMap({}); // 分页/搜索变化后重置，仅聚合当前页
      if (result.items.length) {
        // 批量取统计，避免逐课 N+1
        api.getCourseStatsBatch(result.items.map((course) => course.id))
          .then(stats => { if (isCurrent()) setStatsMap(stats); })
          .catch(error => { if (isCurrent()) setBatchFailed(actionError(error, '统计加载失败')); });
      }
    });
  };
  useEffect(() => { load(); }, [user, keyword, page]);
  useEffect(() => {
    statsRequest.run(() => api.getMyCourseStats(), setMyStats);
  }, [user]);

  const [previewed, setPreviewed] = useState<Course | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [joining, setJoining] = useState(false);

  /** 第一步：校验加课码并预览课程（只读，不加入） */
  const preview = async () => {
    if (!code.trim()) return toast('error', '请输入加课码');
    setPreviewing(true);
    try {
      setPreviewed(await api.previewCourseJoin(code.trim().toUpperCase()));
    } catch (e) {
      setPreviewed(null);
      toast('error', e instanceof Error && e.message ? e.message : '加课码无效');
    } finally {
      setPreviewing(false);
    }
  };

  /** 第二步：确认加入 */
  const join = async () => {
    if (!code.trim() || joining) return;
    setJoining(true);
    try {
      const course = await api.joinCourseByCode(code.trim().toUpperCase());
      toast('success', `已加入「${course.name}」`);
      setJoinOpen(false); setCode(''); setPreviewed(null);
      load();
      statsRequest.run(() => api.getMyCourseStats(), setMyStats);
    } catch (e) {
      toast('error', e instanceof Error && e.message ? e.message : '加课码无效');
    } finally {
      setJoining(false);
    }
  };

  const closeJoin = () => { setJoinOpen(false); setCode(''); setPreviewed(null); };

  // 搜索候选（我的课程 scope，实时下拉）
  const suggestCourses = (kw: string) => api.suggestCourses(undefined, kw)
    .then((list) => list.map((s: CourseSuggestion) => ({ id: s.id, title: s.name, subtitle: s.brief ?? undefined })));

  return (
    <div className="my-courses-page">
      <div className="page-head">
        <div className="copy"><h2>我的课程</h2><p>{statsRequest.loading ? <SkeletonBar width={156} /> : statsRequest.failed ? null : <>已加入 {myStats.courseCount} 门课程 · 课程待办 {myStats.pendingCount} 项 · 共 {myStats.problemCount} 道题目</>}</p></div>
        <SearchBox
          value={keywordInput}
          onChange={setKeywordInput}
          onSearch={(kw) => { commitKeyword(kw); setPage(1); }}
          onSelectOption={(option) => navigate(`/course/${option.id}`)}
          suggest={suggestCourses}
          live
          placeholder="搜索我的课程…"
        />
        <div className="head-actions">
          <Button className="btn-ghost btn-sm" icon={<BookOpen />} onClick={() => navigate('/courses/browse')}>浏览课程</Button>
          <Button className="btn-primary btn-sm" icon={<KeyRound />} onClick={() => setJoinOpen(true)}>加入课程</Button>
        </div>
      </div>

      {statsRequest.loading || statsRequest.failed ? (
        <ListPlaceholder resource="课程统计" request={statsRequest} layout="metrics" />
      ) : <>
        <Greeting user={user} courseCount={myStats.courseCount} pendingTotal={myStats.pendingCount} avgScore={myStats.avgScore} />

        <div className="metric-grid mt-16">
          <div className="metric">
            <div className="label"><BookOpen />已加入</div>
            <div className="value">{myStats.courseCount}</div>
            <p className="muted t-sm mt-8">门课程</p>
          </div>
          <div className="metric">
            <div className="label"><NotebookPen />课程待办</div>
            <div className="value">{myStats.pendingCount}</div>
            <p className="muted t-sm mt-8">项作业/考试</p>
          </div>
          <div className="metric">
            <div className="label"><ClipboardList />作业</div>
            <div className="value">{myStats.homeworkCount}</div>
            <p className="muted t-sm mt-8">门课程作业</p>
          </div>
          <div className="metric">
            <div className="label"><BarChart3 />考试</div>
            <div className="value">{myStats.examCount}</div>
            <p className="muted t-sm mt-8">门课程考试</p>
          </div>
        </div>
      </>}

      <div className="mt-16" id="my-courses">
        <Card>
          <CardHeader title="我的课程" icon={<GraduationCap style={{ color: 'var(--brand)' }} />} action={<span className="muted t-sm">{total} 门</span>} />
          <div className="card-bd">
            {request.failed || (request.loading && !courses.length) ? (
              <ListPlaceholder request={request} layout="cards" />
            ) : courses.length ? (
              <div className="course-grid">
                {courses.map((course) => (
                  <CourseCard
                    key={course.id}
                    course={course}
                    stats={statsMap[course.id]}
                    manager={course.myRole !== 'student' || user.roles.includes('super') || !!user.capabilities?.includes('course.manage.all')}
                    failed={batchFailed}
                    onClick={() => { navigate(`/course/${course.id}`); }}
                  />
                ))}
              </div>
            ) : (
              <EmptyState
                title={keyword ? '没有匹配的课程' : '还没有加入课程'}
                detail={keyword ? '换个关键词试试。' : '点击右上角「加入课程」，输入老师提供的加课码。'}
                icon={keyword ? <SearchX /> : <GraduationCap />}
                action={keyword ? undefined : (
                  <Button className="btn-primary btn-sm" icon={<BookOpen style={{ color: '#fff' }} />} onClick={() => navigate('/courses/browse')}>去浏览课程</Button>
                )}
              />
            )}
          </div>
        </Card>
        <Pagination page={page} totalPages={Math.max(1, Math.ceil(total / pageSize))} total={total} pageSize={pageSize} onChange={setPage} className="mt-24" />
      </div>

      <Modal title="加入课程" open={joinOpen} onClose={closeJoin}>
        {previewed ? (
          <div className="flex col gap-16">
            <p className="t-sm muted">确认加入以下课程：</p>
            <div className="card card-pad" style={{ display: 'grid', gap: 12 }}>
              <div className="flex items-center gap-12">
                <span className="avatar av g3">{previewed.ownerName ? previewed.ownerName.charAt(0) : '课'}</span>
                <div style={{ minWidth: 0 }}>
                  <b style={{ fontSize: 15.5, display: 'block' }}>{previewed.name}</b>
                  <span className="muted t-sm">{previewed.ownerName || '教师'} · {previewed.memberCount} 人</span>
                </div>
                <div className="sp" />
                <Badge tone={courseVisibilityMeta(previewed.visibility).tone}>{courseVisibilityMeta(previewed.visibility).label}</Badge>
                <Badge tone={courseStatusMeta(previewed.status).tone}>{courseStatusMeta(previewed.status).label}</Badge>
                {previewed.myRole ? <Badge tone="ac">已在该课程</Badge> : null}
              </div>
              {previewed.brief || previewed.description ? (
                <p className="muted t-sm" style={{ borderTop: '1px solid var(--line)', paddingTop: 12, margin: 0 }}>{previewed.brief || previewed.description}</p>
              ) : null}
            </div>
            <div className="flex items-center gap-10">
              <Button className="btn-ghost btn-sm" icon={<ArrowLeft size={14} />} onClick={() => setPreviewed(null)}>重新输入加课码</Button>
              <div className="sp" />
              {previewed.myRole ? (
                <Button className="btn-primary" icon={<GraduationCap />} onClick={() => { setJoinOpen(false); setCode(''); setPreviewed(null); navigate(`/course/${previewed.id}`); }}>进入课程</Button>
              ) : (
                <Button className="btn-primary" icon={<Plus />} disabled={joining} onClick={join}>
                  {joining ? '加入中…' : '确认加入'}
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="edit-form">
            <p className="t-sm muted">输入老师提供的加课码，先预览课程信息再确认加入。</p>
            <div className="form-field">
              <label>加课码</label>
              <input className="input mono" placeholder="如 AB12CD" value={code} autoFocus
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void preview(); }} />
            </div>
            <Button className="btn-primary btn-block" icon={<Search />} disabled={!code.trim() || previewing} onClick={preview}>
              {previewing ? '查询中…' : '查询课程'}
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
