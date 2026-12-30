import { useListRequest } from '../../shared/hooks/useListRequest';
import { ListPlaceholder } from '../../shared/components/ListPlaceholder';
import { AppLink } from '../../shared/ui/AppLink';
import { Archive, BookOpen, GraduationCap, KeyRound, SearchX, Send, UserRound, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { navigate } from '../../shared/lib/router';
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, Pagination, SearchBox, useSearchKeywordState } from '../../shared/ui';
import { courseStatusMeta, CourseThumb } from './components/courseManageCells';
import type { Course, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 超管：全站课程管理（后端 /api/courses?manageScope=super；docs/19 服务端分页+搜索） */
export function SuperCoursesPage({ user, toast }: { user: User; toast: ToastFn }) {
  // 服务端分页 + 状态筛选 + 搜索（docs/19）
  const [courses, setCourses] = useState<Course[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [counts, setCounts] = useState<Record<string, number>>({ all: 0, draft: 0, published: 0, archived: 0 });
  const [memberTotal, setMemberTotal] = useState(0);
  const { inputValue: keywordInput, keyword, setInputValue: setKeywordInput, commitKeyword } = useSearchKeywordState();
  const [status, setStatus] = useState('all');
  const [confirm, setConfirm] = useState<{ title: string; detail: string; action: () => void } | null>(null);

  const request = useListRequest();
  const load = () => {
    request.run(() => api.listAllCourses({ status, keyword: keyword || undefined, pageNo: page, pageSize }), (result) => {
      setCourses(result.items);
      setTotal(result.total);
      setMemberTotal(result.memberTotal ?? 0);
      const c = result.counts ?? {};
      setCounts({ all: c.all ?? result.total, draft: c.draft ?? 0, published: c.published ?? 0, archived: c.archived ?? 0 });
    });
  };
  useEffect(() => { load(); }, [user, status, keyword, page]);

  // 搜索候选（超管全站 scope，实时下拉）
  const suggestCourses = (kw: string) => api.suggestCourses('super', kw)
    .then((list) => list.map((s) => ({ id: s.id, title: s.name, subtitle: s.brief ?? undefined })));

  const visible = courses;

  return (
    <div>
      <div className="page-head">
        <div className="copy"><h2>全站课程</h2><p>查看与管理全校课程（教师与超管可管理课程域）。</p></div>
      </div>

      <div className="metric-grid">
        <div className="metric">
          <div className="label"><BookOpen />全站课程</div>
          <div className="value">{counts.all}</div>
          <p className="muted t-sm mt-8">门课程</p>
        </div>
        <div className="metric">
          <div className="label"><Users />学生总数</div>
          <div className="value">{memberTotal}</div>
          <p className="muted t-sm mt-8">全部课程成员</p>
        </div>
        <div className="metric">
          <div className="label"><Send />进行中</div>
          <div className="value">{counts.published}</div>
          <p className="muted t-sm mt-8">已发布课程</p>
        </div>
        <div className="metric">
          <div className="label"><GraduationCap />已归档</div>
          <div className="value">{counts.archived}</div>
          <p className="muted t-sm mt-8">只读课程</p>
        </div>
      </div>

      <div className="toolbar mt-16">
        <div className="segmented tab-wrap">
          {[{ k: 'all', label: '全部' }, { k: 'draft', label: '草稿' }, { k: 'published', label: '已发布' }, { k: 'archived', label: '已归档' }].map((t) => (
            <button key={t.k} className={status === t.k ? 'active' : ''} onClick={() => { setStatus(t.k); setPage(1); }}>{t.label}<span className="cnt">{counts[t.k]}</span></button>
          ))}
        </div>
        <div className="toolbar-right">
          <SearchBox
            value={keywordInput}
            onChange={setKeywordInput}
            onSearch={(kw) => { commitKeyword(kw); setPage(1); }}
            onSelectOption={(option) => navigate(`/course/${option.id}`)}
            suggest={suggestCourses}
            live
            placeholder="搜索课程名/教师…"
          />
        </div>
      </div>
      <Card className="card-list-card">
        <CardHeader title="课程列表" icon={<BookOpen style={{ color: 'var(--brand)' }} />} />
        {request.failed || (request.loading && !visible.length) ? (
          <ListPlaceholder request={request} layout="list" />
        ) : visible.length ? (
          <div className="card-row-list course-row-list">
            {visible.map((course) => {
              const statusMeta = courseStatusMeta(course.status);
              return (
                <div key={course.id} className="card-row">
                  <CourseThumb course={course} />
                  <div className="card-row-main">
                    <div className="card-row-title">
                      <AppLink className="title" href={`/super/courses/${course.id}/edit`}>{course.name}</AppLink>
                    </div>
                    <div className="card-row-meta">
                      <span className="card-meta-item"><UserRound size={13} />{course.ownerName || '-'}</span>
                      <span className="card-meta-item"><Users size={13} />{course.memberCount} 人</span>
                      <span className="card-meta-item"><KeyRound size={13} /><span className="meta-text">加课码 </span>{course.joinCode}</span>
                    </div>
                  </div>
                  <div className="card-row-side">
                    <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                    <div className="row-actions">
                      {course.status === 'draft' ? (
                        <Button className="btn-sm btn-ghost" icon={<Send />}
                          onClick={() => setConfirm({ title: '发布课程', detail: `发布「${course.name}」后学生即可通过加课码/公开加入进入课程。`, action: async () => { await api.publishCourse(course.id); toast('success', '课程已发布'); load(); } })}>发布</Button>
                      ) : null}
                      {course.status === 'published' ? (
                        <Button className="btn-icon btn-sm btn-ghost" icon={<Archive />} title="归档"
                          onClick={() => setConfirm({ title: '归档课程', detail: `归档「${course.name}」后进入只读状态，学生仍可查看但不可加入。`, action: async () => { await api.archiveCourse(course.id); toast('success', '课程已归档'); load(); } })} />
                      ) : null}
                      <AppLink className="btn btn-sm btn-ghost" href={`/super/courses/${course.id}/edit`}>管理</AppLink>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState
            title={keyword ? '没有匹配的课程' : '暂无课程'}
            detail={keyword ? '调整筛选条件后再试。' : '全站还没有课程记录。'}
            icon={keyword ? <SearchX /> : <GraduationCap />}
          />
        )}
      </Card>
      <Pagination page={page} totalPages={Math.max(1, Math.ceil(total / pageSize))} total={total} pageSize={pageSize} onChange={setPage} />

      {confirm ? (
        <ConfirmDialog open title={confirm.title} detail={confirm.detail} onCancel={() => setConfirm(null)}
          onConfirm={async () => { await confirm.action(); setConfirm(null); }} />
      ) : null}
    </div>
  );
}
