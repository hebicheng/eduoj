import { ArrowLeft, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../../shared/api';
import { currentAppRoute, navigate } from '../../../shared/lib/router';
import { Badge, Button, EmptyState } from '../../../shared/ui';
import type { Assignment, Course, CourseAnnouncement, CourseMember, User } from '../../../shared/types';
import { courseStatusMeta } from '../components/courseManageCells';
import { AnnouncementManagePanel } from '../../../shared/components/AnnouncementManagePanel';
import { AssignmentListPanel } from './components/AssignmentListPanel';
import { BasicCourseForm } from './components/BasicCourseForm';
import { CourseEditTabs } from './components/CourseEditTabs';
import { MemberListPanel } from './components/MemberListPanel';
import type { CourseDraft, CourseEditTab, ToastFn } from './types';
import { defaultCourseDraft, normalizeDraftPatch, toDraft } from './utils/draft';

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
  const [tab, setTab] = useState<CourseEditTab>(routeTab);
  const [assignType, setAssignType] = useState<'all' | 'homework' | 'exam'>('all');
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [members, setMembers] = useState<CourseMember[]>([]);
  const [announcements, setAnnouncements] = useState<CourseAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setTab(routeTab);
  }, [routeTab]);

  const reload = () => {
    if (isNew) return;
    api.getCourse(courseId).then(setCourse).catch(() => {});
    api.listAssignments(courseId).then(setAssignments).catch(() => {});
    api.listCourseMembers(courseId).then(setMembers).catch(() => {});
    api.listCourseAnnouncements(courseId).then(setAnnouncements).catch(() => {});
  };

  useEffect(() => {
    setLoading(true);
    setTab(routeTab);
    Promise.resolve()
      .then(() => {
        if (isNew) {
          setCourse(null);
          setDraft(defaultCourseDraft());
          setAssignments([]);
          setMembers([]);
          setAnnouncements([]);
          return null;
        }
        return api.getCourse(courseId).then((loaded) => {
          setCourse(loaded);
          setDraft(toDraft(loaded));
          api.listAssignments(courseId).then(setAssignments).catch(() => {});
          api.listCourseMembers(courseId).then(setMembers).catch(() => {});
          api.listCourseAnnouncements(courseId).then(setAnnouncements).catch(() => {});
          return null;
        });
      })
      .catch((e) => toast('error', `加载课程失败：${e instanceof Error ? e.message : String(e)}`))
      .finally(() => setLoading(false));
  }, [courseId, isNew]);

  const canSave = Boolean(draft?.name.trim());
  const canManage = superMode || course?.myRole === 'owner' || course?.myRole === 'teacher';
  const homeworkList = assignments.filter((a) => a.type === 'homework');
  const examList = assignments.filter((a) => a.type === 'exam');

  const save = async () => {
    if (!draft || !canSave) return;
    setSaving(true);
    try {
      const saved = isNew
        ? await api.createCourse(normalizeDraftPatch(draft))
        : await api.updateCourse(courseId, normalizeDraftPatch(draft));
      setCourse(saved);
      setDraft(toDraft(saved));
      if (isNew) {
        toast('success', '课程已创建，去配置作业吧');
        // 新建后回到当前操作域（超管→/super，教师→/teacher），避免跨域跳转
        navigate(`${superMode ? '/super' : '/teacher'}/courses/${saved.id}/edit`, { replace: true });
      } else {
        toast('success', '课程信息已保存');
      }
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <EmptyState title="正在加载课程" detail="正在读取课程信息。" />;
  if (!draft) return <EmptyState title="课程不存在" detail="请返回课程列表检查链接是否正确。" />;

  const status = courseStatusMeta(course?.status ?? 'draft');
  const backPath = superMode ? '/super/courses' : '/teacher/courses';

  return (
    <div>
      <div className="page-head contest-edit-head">
        <Button className="btn-icon btn-sm btn-ghost" icon={<ArrowLeft />} title="返回" onClick={() => navigate(backPath)} />
        <div className="copy">
          <h2>{draft.name || '未命名课程'}</h2>
          <p>{isNew ? '先填写课程基本信息并保存，保存后生成正式课程并进入作业考试配置。' : '配置课程信息、作业考试与成员。基础信息点击保存后写回后端。'}</p>
        </div>
        {course ? <Badge tone={status.tone}>{status.label}</Badge> : null}
        {course ? (
          <Badge tone={course.visibility === 'public' ? 'ac' : 'gray'}>
            {course.visibility === 'public' ? '公开加入' : '加课码加入'}
          </Badge>
        ) : null}
        <Button className="btn-primary btn-sm" icon={<Save />} disabled={!canSave || saving} onClick={save}>
          {saving ? '保存中' : isNew ? '创建课程' : '保存配置'}
        </Button>
      </div>

      <CourseEditTabs
        active={tab}
        counts={{ assignments: assignments.length, members: members.length, announcements: announcements.length }}
        disabledKeys={isNew ? ['assignments', 'members', 'announcements'] : []}
        onChange={setTab}
      />

      {tab === 'basic' ? (
        <BasicCourseForm draft={draft} setDraft={setDraft} joinCode={course?.joinCode} toast={toast} />
      ) : null}

      {tab === 'assignments' ? (
        isNew ? (
          <EmptyState title="先保存课程，再配置作业考试" detail="新建课程还没有正式记录，保存基本信息后才可以创建作业与考试。" />
        ) : (
          <div className="flex col gap-16">
            {canManage ? (
              <div className="flex items-center gap-8">
                <div className="segmented">
                  <button className={assignType === 'all' ? 'active' : ''} onClick={() => setAssignType('all')}>全部 <span className="cnt">{assignments.length}</span></button>
                  <button className={assignType === 'homework' ? 'active' : ''} onClick={() => setAssignType('homework')}>作业 <span className="cnt">{homeworkList.length}</span></button>
                  <button className={assignType === 'exam' ? 'active' : ''} onClick={() => setAssignType('exam')}>考试 <span className="cnt">{examList.length}</span></button>
                </div>
              </div>
            ) : null}
            <AssignmentListPanel
              courseId={courseId}
              type={assignType}
              assignments={assignType === 'all' ? assignments : assignType === 'exam' ? examList : homeworkList}
              canManage={canManage}
              toast={toast}
              reload={reload}
            />
          </div>
        )
      ) : null}

      {tab === 'members' ? (
        isNew ? (
          <EmptyState title="先保存课程，再管理成员" detail="新建课程还没有正式记录，保存基本信息后学生才能加入。" />
        ) : (
          <MemberListPanel courseId={courseId} members={members} canManage={canManage} toast={toast} reload={reload} />
        )
      ) : null}

      {tab === 'announcements' ? (
        isNew ? (
          <EmptyState title="先保存课程，再发布公告" detail="新建课程还没有正式记录，保存基本信息后才可以发布课程公告。" />
        ) : (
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
        )
      ) : null}
    </div>
  );
}
