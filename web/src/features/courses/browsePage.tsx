import { useListRequest } from '../../shared/hooks/useListRequest';
import { ListPlaceholder } from '../../shared/components/ListPlaceholder';
import { ArrowLeft, BookOpen, GraduationCap, KeyRound, Plus, SearchX, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../shared/api';
import { navigate } from '../../shared/lib/router';
import { Badge, Button, Card, EmptyState, Modal, Pagination, SearchBox, useSearchKeywordState } from '../../shared/ui';
import { FavoriteButton } from '../../shared/components/FavoriteButton';
import { courseStatusMeta, courseVisibilityMeta } from './components/courseManageCells';
import type { Course, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 学生端：全部课程浏览（公开课一键加入；加课码课弹码加入；已加入内联展示，点击卡片进详情） */
export function CourseBrowsePage({ user, toast }: { user: User; toast: ToastFn }) {
  // 服务端分页 + 搜索（docs/19）：items/total；支持 ?keyword= 从全局搜索/其他入口带词进入
  const urlKeyword = (() => {
    const k = new URLSearchParams(window.location.search).get('keyword');
    return k ? decodeURIComponent(k) : '';
  })();
  const [courses, setCourses] = useState<Course[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(12);
  const { inputValue: keywordInput, keyword, setInputValue: setKeywordInput, commitKeyword } = useSearchKeywordState(urlKeyword);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [codeFor, setCodeFor] = useState<Course | null>(null);
  const [code, setCode] = useState('');

  const request = useListRequest();
  const load = () => {
    request.run(() => api.listBrowseCourses({ keyword: keyword || undefined, pageNo: page, pageSize }), (result) => { setCourses(result.items); setTotal(result.total); });
  };
  useEffect(() => { load(); }, [user, keyword, page]);

  const joinedCount = useMemo(() => courses.filter((c) => c.myRole).length, [courses]);

  // 搜索候选（浏览 scope：全部已发布课程，实时下拉）
  const suggestCourses = (kw: string) => api.suggestCourses('browse', kw)
    .then((list) => list.map((s) => ({ id: s.id, title: s.name, subtitle: s.brief ?? undefined })));

  const applyJoin = async (course: Course, joinCode?: string) => {
    if (joiningId) return;
    setJoiningId(course.id);
    try {
      await api.joinCourse(course.id, joinCode);
      setCourses((prev) => prev.map((c) => (c.id === course.id ? { ...c, myRole: 'student' } : c)));
      toast('success', `已加入「${course.name}」`);
      setCodeFor(null);
      setCode('');
    } catch (e) {
      toast('error', e instanceof Error && e.message ? e.message : '加入失败，请检查加课码');
    } finally {
      setJoiningId(null);
    }
  };

  return (
    <div>
      <div className="page-head contest-edit-head">
        <div className="copy">
          <h2>全部课程</h2>
          <p>浏览已发布的课程并加入学习。公开课程可直接加入，加课码课程需输入教师提供的加课码。</p>
        </div>
        <SearchBox
          value={keywordInput}
          onChange={setKeywordInput}
          onSearch={(kw) => { commitKeyword(kw); setPage(1); }}
          onSelectOption={(option) => navigate(`/course/${option.id}`)}
          suggest={suggestCourses}
          live
          placeholder="搜索课程名 / 教师…"
          className="sb-wide"
        />
        {user.id !== '__guest__' ? (
          <button type="button" className="back-to-mine" onClick={() => navigate('/course')}>
            <ArrowLeft size={15} />返回我的课程
          </button>
        ) : null}
      </div>

      <div className="flex items-center gap-8 mb-16">
        <Badge tone="brand"><BookOpen />{total} 门课程</Badge>
        <Badge tone="ac"><Users />{joinedCount} 门已加入</Badge>
      </div>

      {request.failed || (request.loading && !courses.length) ? (
        <ListPlaceholder request={request} layout="cards" />
      ) : courses.length ? (
        <div className="course-grid">
          {courses.map((course) => {
            const joined = Boolean(course.myRole);
            const status = courseStatusMeta(course.status);
            const visibility = courseVisibilityMeta(course.visibility);
            return (
              <div key={course.id} className="course-card" style={{ cursor: 'pointer' }} onClick={() => navigate(`/course/${course.id}`)}>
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
                      <Badge tone={visibility.tone}>{visibility.label}</Badge>
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </div>
                    <FavoriteButton type="course" targetId={course.id} favorited={course.favorited} toast={toast} className="fav-in-card" />
                    <div className="sp" />
                    {joined ? (
                      <Button className="btn-soft btn-sm grow" icon={<GraduationCap />} onClick={(e) => { e.stopPropagation(); navigate(`/course/${course.id}`); }}>
                        已加入 · 进入
                      </Button>
                    ) : (
                      <Button
                        className="btn-primary btn-sm grow"
                        icon={<Plus />}
                        disabled={joiningId === course.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (course.visibility === 'public') void applyJoin(course);
                          else setCodeFor(course);
                        }}
                      >
                        {joiningId === course.id ? '加入中…' : course.visibility === 'public' ? '加入' : '输码加入'}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Card className="mt-16">
          <EmptyState
            title={keyword ? '没有匹配的课程' : '暂无已发布的课程'}
            detail={keyword ? '试试其他课程名称。' : '课程发布后会显示在这里。'}
            icon={keyword ? <SearchX /> : <BookOpen />}
          />
        </Card>
      )}

      <Pagination page={page} totalPages={Math.max(1, Math.ceil(total / pageSize))} total={total} pageSize={pageSize} onChange={setPage} />

      <Modal title={`加入课程 · ${codeFor?.name ?? ''}`} open={codeFor != null} onClose={() => { setCodeFor(null); setCode(''); }}>
        <div className="edit-form">
          <p className="t-sm muted">该课程为加课码加入，请输入教师提供的加课码。</p>
          <div className="form-field">
            <label>加课码</label>
            <input className="input mono" placeholder="如 AB12CD" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          </div>
          <Button
            className="btn-primary btn-block"
            icon={<KeyRound />}
            disabled={!code.trim() || joiningId != null}
            onClick={() => { if (codeFor) void applyJoin(codeFor, code.trim()); }}
          >
            加入课程
          </Button>
        </div>
      </Modal>
    </div>
  );
}
