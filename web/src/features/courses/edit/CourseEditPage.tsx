import { isUnavailable } from '../../../shared/api/http';
import { useListRequest } from '../../../shared/hooks/useListRequest';
import { RequestFailure } from '../../../shared/components/RequestFailure';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { ArrowLeft, Info, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, type PageResult } from '../../../shared/api';
import { currentAppRoute, forceNavigate, navigate } from '../../../shared/lib/router';
import { useLeaveGuard } from '../../../shared/hooks/useLeaveGuard';
import { Badge, Button, ConfirmDialog, EmptyState } from '../../../shared/ui';
import type { Assignment, Course, CourseAnnouncement, CourseMember, User } from '../../../shared/types';
import { courseStatusMeta } from '../components/courseManageCells';
import { AnnouncementManagePanel } from '../../../shared/components/AnnouncementManagePanel';
import { CreateFirstCard } from '../../../shared/components/CreateFirstCard';
import { FirstRunGuide } from '../../../shared/components/FirstRunGuide';
import { AssignmentListPanel } from './components/AssignmentListPanel';
import { BasicCourseForm } from './components/BasicCourseForm';
import { CourseEditTabs } from './components/CourseEditTabs';
import { MemberListPanel } from './components/MemberListPanel';
import type { CourseDraft, CourseEditTab, ToastFn } from './types';
import { defaultCourseDraft, isDirty, normalizeDraftPatch, toDraft } from './utils/draft';

/** 课程编辑页（对齐比赛 ContestEditPage：全页编辑 + Tab + URL 驱动；发布/归档等状态操作收敛到「我的课程」列表页） */
export function CourseEditPage({ courseId, user, toast, superMode = false }: {
  courseId: string; user: User; toast: ToastFn; superMode?: boolean;
}) {
  const isNew = courseId === 'new';
  const routeTab = (() => {
    const search = currentAppRoute().split('?')[1] ?? '';
    const tab = new URLSearchParams(search).get('tab');
    return tab === 'assignments' || tab === 'members' || tab === 'announcements' ? tab : 'basic';
  })();
  const [course, setCourse] = useState<Course | null>(null);
  const [draft, setDraft] = useState<CourseDraft | null>(null);
  // 已保存的表单快照：draft 与之比较得到 dirty（仅编辑态存在）
  const [savedDraft, setSavedDraft] = useState<CourseDraft | null>(null);
  const [tab, setTab] = useState<CourseEditTab>(routeTab);
  const [assignType, setAssignType] = useState<'all' | 'homework' | 'exam'>('all');
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [assignTotal, setAssignTotal] = useState(0);
  const [assignPage, setAssignPage] = useState(1);
  const [assignPageSize] = useState(20);
  const [assignCounts, setAssignCounts] = useState<{ all: number; homework: number; exam: number }>({ all: 0, homework: 0, exam: 0 });
  const [members, setMembers] = useState<CourseMember[]>([]);
  const [announcements, setAnnouncements] = useState<CourseAnnouncement[]>([]);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // 仅"刚创建跳转"的那一次会话显示配置引导；关闭后从 URL 移除 fresh 标记
  const [firstRunOpen, setFirstRunOpen] = useState(
    () => new URLSearchParams(currentAppRoute().split('?')[1] ?? '').get('fresh') === '1' && !isNew,
  );
  const [leaveTarget, setLeaveTarget] = useState<string | null>(null);

  useEffect(() => {
    setTab(routeTab);
  }, [routeTab]);

  // 作业/考试：服务端分页（管理端课程编辑页）。counts 供全部/作业/考试 tab 徽标。
  const applyAssignmentPage = (r: PageResult<Assignment>) => {
    const total = r.total ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / assignPageSize));
    // 当前页越过末页（如删除末页最后一项）：回退到末页，由下方 effect 重拉
    if (assignPage > totalPages && total > 0) { setAssignPage(totalPages); return; }
    setAssignments(r.items ?? []);
    setAssignTotal(total);
    const c = r.counts ?? {};
    setAssignCounts({ all: total, homework: c.homework ?? 0, exam: c.exam ?? 0 });
  };

  const memberRequest = useListRequest();
  const announcementRequest = useListRequest();
  const assignmentRequest = useListRequest();
  const loadMembers = () => memberRequest.run(() => api.listCourseMembers(courseId), setMembers);
  const loadAnnouncements = () => announcementRequest.run(() => api.listCourseAnnouncements(courseId), setAnnouncements);
  const loadAssignments = () => assignmentRequest.run(
    () => api.listAssignmentsPage(courseId, { type: assignType, pageNo: assignPage, pageSize: assignPageSize }),
    applyAssignmentPage,
  );
  const reload = () => {
    if (isNew) return;
    api.getCourse(courseId).then(setCourse).catch(error => {
      if (isUnavailable(error)) setLoadError(error);
      else toast('error', '刷新失败，已保留编辑内容');
    });
    loadMembers();
    loadAnnouncements();
    loadAssignments();
  };

  useEffect(() => {
    if (!isNew) loadAssignments();
  }, [courseId, isNew, assignType, assignPage, assignPageSize]);

  useEffect(() => {
    setLoadError(null);
    setLoading(true);
    setTab(routeTab);
    Promise.resolve()
      .then(() => {
        if (isNew) {
          setCourse(null);
          setDraft(defaultCourseDraft());
          setSavedDraft(null);
          setAssignments([]);
          setMembers([]);
          setAnnouncements([]);
          return null;
        }
        return api.getCourse(courseId).then((loaded) => {
          setCourse(loaded);
          const loadedDraft = toDraft(loaded);
          setDraft(loadedDraft);
          setSavedDraft(structuredClone(loadedDraft));
          loadMembers();
          loadAnnouncements();
          return null;
        });
      })
      .catch(setLoadError)
      .finally(() => setLoading(false));
  }, [courseId, isNew, loadAttempt]);

  const canSave = Boolean(draft?.name.trim());
  const canManage = superMode || course?.myRole === 'owner' || course?.myRole === 'teacher';
  const dirty = Boolean(!isNew && draft && savedDraft && isDirty(draft, savedDraft));
  // 全局离开守卫：浏览器后退 / 站内 navigate 离开时拦截（刷新/关闭由 beforeunload 覆盖）
  useLeaveGuard(dirty);

  // 未保存离开保护：浏览器刷新/关闭时拦截
  useEffect(() => {
    if (isNew) return;
    const handler = (e: BeforeUnloadEvent) => {
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty, isNew]);

  const handleLeave = (path: string) => {
    if (!isNew && dirty) {
      setLeaveTarget(path);
      return;
    }
    navigate(path);
  };

  const save = async () => {
    if (!draft || !canSave) return;
    setSaving(true);
    try {
      const saved = isNew
        ? await api.createCourse(normalizeDraftPatch(draft))
        : await api.updateCourse(courseId, normalizeDraftPatch(draft));
      setCourse(saved);
      setDraft(toDraft(saved));
      // 快照取后端返回的规范化视图（title trim、空值归一），确保保存后 dirty 立即清零
      setSavedDraft(structuredClone(toDraft(saved)));
      if (isNew) {
        toast('success', '课程已创建，去配置作业吧');
        // 新建后回到当前操作域（超管→/super，教师→/teacher），避免跨域跳转
        navigate(`${superMode ? '/super' : '/teacher'}/courses/${saved.id}/edit?tab=basic&fresh=1`, { replace: true });
      } else {
        toast('success', '课程信息已保存');
      }
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const closeFirstRun = () => {
    setFirstRunOpen(false);
    const path = currentAppRoute().split('?')[0];
    navigate(path, { replace: true });
  };

  if (loading) return <Skeleton layout="form" label="正在加载课程" />;
  if (loadError || !draft) return <RequestFailure resource="课程" error={loadError} retry={() => setLoadAttempt(n => n + 1)}
    backHref={superMode ? '/super/courses' : '/teacher/courses'} backLabel="返回课程列表" />;

  const status = courseStatusMeta(course?.status ?? 'draft');
  const backPath = superMode ? '/super/courses' : '/teacher/courses';

  return (
    <div>
      <div className="page-head contest-edit-head">
        <Button className="btn-icon btn-sm btn-ghost" icon={<ArrowLeft />} title="返回" onClick={() => handleLeave(backPath)} />
        <div className="copy">
          <h2>{draft.name || '未命名课程'}</h2>
          <p>{isNew ? '只需填写基本信息并创建课程，创建后即可配置作业考试、成员与公告。' : '配置课程信息、作业考试与成员。基础信息点击保存后写回后端。'}</p>
        </div>
        <div className="head-actions">
          {course ? <Badge tone={status.tone}>{status.label}</Badge> : null}
          {course ? (
            <Badge tone={course.visibility === 'public' ? 'ac' : 'gray'}>
              {course.visibility === 'public' ? '公开加入' : '加课码加入'}
            </Badge>
          ) : null}
          <Button className="btn-primary btn-sm" icon={<Save />} disabled={!canSave || (!isNew && !dirty) || saving} onClick={save}>
            {saving ? (isNew ? '创建中' : '保存中') : isNew ? '创建课程' : '保存配置'}
          </Button>
        </div>
      </div>

      {firstRunOpen && !isNew ? (
        <FirstRunGuide
          title="课程已创建，开始配置"
          active={tab}
          steps={[
            { key: 'basic', label: '基本信息已创建', state: 'done' },
            { key: 'assignments', label: '创建作业与考试', state: 'active' },
            { key: 'members', label: '邀请成员', state: 'todo' },
            { key: 'announcements', label: '发布公告（可选）', state: 'todo' },
          ]}
          onJump={setTab}
          onClose={closeFirstRun}
        />
      ) : null}

      <CourseEditTabs
        active={tab}
        counts={{ assignments: assignCounts.all, members: members.length, announcements: announcements.length }}
        lockedKeys={isNew ? ['assignments', 'members', 'announcements'] : []}
        onChange={setTab}
      />

      {tab === 'basic' ? (
        <BasicCourseForm draft={draft} setDraft={setDraft} joinCode={course?.joinCode} toast={toast} />
      ) : null}

      {tab === 'assignments' ? (
        assignmentRequest.failed ? <RequestFailure resource="作业和考试" error={assignmentRequest.error} retry={assignmentRequest.retry} /> : isNew ? (
          <CreateFirstCard
            title="先创建课程，再配置作业考试"
            detail="新建课程还没有正式记录，保存基本信息后才可以创建作业与考试。"
            onGoBasic={() => setTab('basic')}
          />
        ) : (
          <div className="flex col gap-12">
            <div className="edit-notes-bar" style={{ marginBottom: 0 }}><Info /> 作业与考试的创建、发布、关闭即时生效，无需保存。</div>
            {canManage ? (
              <div className="flex items-center gap-8">
                <div className="segmented">
                  <button className={assignType === 'all' ? 'active' : ''} onClick={() => { setAssignType('all'); setAssignPage(1); }}>全部 <span className="cnt">{assignCounts.all}</span></button>
                  <button className={assignType === 'homework' ? 'active' : ''} onClick={() => { setAssignType('homework'); setAssignPage(1); }}>作业 <span className="cnt">{assignCounts.homework}</span></button>
                  <button className={assignType === 'exam' ? 'active' : ''} onClick={() => { setAssignType('exam'); setAssignPage(1); }}>考试 <span className="cnt">{assignCounts.exam}</span></button>
                </div>
              </div>
            ) : null}
            <AssignmentListPanel
              courseId={courseId}
              type={assignType}
              assignments={assignments}
              total={assignTotal}
              page={assignPage}
              pageSize={assignPageSize}
              onPageChange={setAssignPage}
              canManage={canManage}
              toast={toast}
              reload={reload}
            />
          </div>
        )
      ) : null}

      {tab === 'members' ? (
        memberRequest.failed ? <RequestFailure resource="课程成员" error={memberRequest.error} retry={memberRequest.retry} /> : isNew ? (
          <CreateFirstCard
            title="先创建课程，再管理成员"
            detail="新建课程还没有正式记录，保存基本信息后学生才能加入。"
            onGoBasic={() => setTab('basic')}
          />
        ) : (
          <>
            <div className="edit-notes-bar"><Info /> 成员移除即时生效。</div>
            <MemberListPanel courseId={courseId} members={members} canManage={canManage} toast={toast} reload={reload} />
          </>
        )
      ) : null}

      {tab === 'announcements' ? (
        announcementRequest.failed ? <RequestFailure resource="课程公告" error={announcementRequest.error} retry={announcementRequest.retry} /> : isNew ? (
          <CreateFirstCard
            title="先创建课程，再发布公告"
            detail="新建课程还没有正式记录，保存基本信息后才可以发布课程公告。"
            onGoBasic={() => setTab('basic')}
          />
        ) : (
          <>
            <div className="edit-notes-bar"><Info /> 公告发布、编辑与隐藏即时生效。</div>
            <AnnouncementManagePanel
              title="课程公告"
              canManage={canManage}
              toast={toast}
              adapter={{
                list: () => api.listCourseAnnouncements(courseId),
                create: (payload) => api.createCourseAnnouncement(courseId, payload),
                update: (id, patch) => api.updateCourseAnnouncement(courseId, id, patch),
                remove: (id) => api.deleteCourseAnnouncement(courseId, id),
              }}
            />
          </>
        )
      ) : null}

      <ConfirmDialog
        open={Boolean(leaveTarget)}
        title="有未保存的修改"
        detail="离开后，课程基本信息中尚未保存的修改将丢失；作业考试、成员、公告等即时操作已经生效，不会回退。"
        confirmText="放弃修改并离开"
        danger
        onCancel={() => setLeaveTarget(null)}
        onConfirm={() => {
          const target = leaveTarget;
          setLeaveTarget(null);
          if (target) forceNavigate(target);
        }}
      />
    </div>
  );
}
