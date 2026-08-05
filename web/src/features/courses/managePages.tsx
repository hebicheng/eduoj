import { Archive, BookOpen, GraduationCap, Send, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { navigate } from '../../shared/lib/router';
import { Badge, Button, Card, ConfirmDialog, EmptyState, Modal, Pagination, SearchBox } from '../../shared/ui';
import { courseStatusMeta } from './components/courseManageCells';
import type { Course, CourseMember, User } from '../../shared/types';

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
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState('all');
  const [members, setMembers] = useState<CourseMember[] | null>(null);
  const [membersFor, setMembersFor] = useState<Course | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; detail: string; action: () => void } | null>(null);

  const load = () => {
    api.listAllCourses({ status, keyword: keyword || undefined, pageNo: page, pageSize }).then((result) => {
      setCourses(result.items);
      setTotal(result.total);
      setMemberTotal(result.memberTotal ?? 0);
      const c = result.counts ?? {};
      setCounts({ all: result.total, draft: c.draft ?? 0, published: c.published ?? 0, archived: c.archived ?? 0 });
    }).catch(() => toast('error', '课程加载失败'));
  };
  useEffect(() => { load(); }, [user, status, keyword, page]);

  // 搜索候选（超管全站 scope，实时下拉）
  const suggestCourses = (kw: string) => api.suggestCourses('super', kw)
    .then((list) => list.map((s) => ({ id: s.id, title: s.name, subtitle: s.brief ?? undefined })));

  const visible = courses;

  const openMembers = async (course: Course) => {
    setMembersFor(course);
    setMembers(null);
    try {
      setMembers(await api.listCourseMembers(course.id));
    } catch {
      toast('error', '成员加载失败');
    }
  };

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
        <div className="segmented">
          {[{ k: 'all', label: '全部' }, { k: 'draft', label: '草稿' }, { k: 'published', label: '已发布' }, { k: 'archived', label: '已归档' }].map((t) => (
            <button key={t.k} className={status === t.k ? 'active' : ''} onClick={() => { setStatus(t.k); setPage(1); }}>{t.label}<span className="cnt">{counts[t.k]}</span></button>
          ))}
        </div>
        <SearchBox
          value={keyword}
          onChange={setKeyword}
          onSearch={(kw) => { setKeyword(kw); setPage(1); }}
          onSelectOption={(option) => navigate(`/course/${option.id}`)}
          suggest={suggestCourses}
          placeholder="搜索课程名/教师…"
          className="sb-wide"
        />
      </div>
      <Card className="mt-16">
        <table className="table">
          <thead><tr><th>课程</th><th>教师</th><th>成员</th><th>状态</th><th>加课码</th><th></th></tr></thead>
          <tbody>
            {visible.map((course) => {
              const statusMeta = courseStatusMeta(course.status);
              return (
                <tr key={course.id}>
                  <td><a className="title" href={`/super/courses/${course.id}/edit`}>{course.name}</a></td>
                  <td>{course.ownerName || '-'}</td>
                  <td className="num">{course.memberCount}</td>
                  <td><Badge tone={statusMeta.tone}>{statusMeta.label}</Badge></td>
                  <td className="mono muted">{course.joinCode}</td>
                  <td>
                    <div className="row-actions">
                      <Button className="btn-icon btn-sm btn-ghost" icon={<Users />}
                        onClick={() => openMembers(course)} title="查看成员" />
                      {course.status === 'published' ? (
                        <Button className="btn-icon btn-sm btn-ghost" icon={<Archive />} title="归档"
                          onClick={() => setConfirm({ title: '归档课程', detail: `归档「${course.name}」后进入只读状态，学生仍可查看但不可加入。`, action: async () => { await api.archiveCourse(course.id); toast('success', '课程已归档'); load(); } })} />
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!visible.length ? <EmptyState title="没有匹配的课程" detail="调整筛选条件后再试。" /> : null}
        <Pagination page={page} totalPages={Math.max(1, Math.ceil(total / pageSize))} total={total} pageSize={pageSize} onChange={setPage} />
      </Card>

      <Modal title={`成员 · ${membersFor?.name ?? ''}`} open={membersFor != null} onClose={() => setMembersFor(null)}>
        {members == null ? (
          <div className="muted">加载中…</div>
        ) : (
          <div className="import-preview">
            <table><thead><tr><th>姓名</th><th>角色</th><th>加入时间</th></tr></thead>
              <tbody>{members.map((m, i) => (
                <tr key={i}><td>{m.realName || m.userId}</td><td>{m.role}</td><td className="muted">{m.joinedAt?.slice(0, 10)}</td></tr>
              ))}</tbody></table>
          </div>
        )}
      </Modal>

      {confirm ? (
        <ConfirmDialog open title={confirm.title} detail={confirm.detail} onCancel={() => setConfirm(null)}
          onConfirm={async () => { try { await confirm.action(); } finally { setConfirm(null); } }} />
      ) : null}
    </div>
  );
}
