import { Archive, ArrowLeft, KeyRound, Save, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../../shared/api';
import { currentAppRoute, navigate } from '../../../shared/lib/router';
import { Badge, Button, ConfirmDialog, EmptyState } from '../../../shared/ui';
import type { Assignment, Course, CourseMember, User } from '../../../shared/types';
import { AssignmentListPanel } from './components/AssignmentListPanel';
import { BasicCourseForm } from './components/BasicCourseForm';
import { CourseEditTabs } from './components/CourseEditTabs';
import { MemberListPanel } from './components/MemberListPanel';
import type { CourseDraft, CourseEditTab, ToastFn } from './types';
import { defaultCourseDraft, normalizeDraftPatch, toDraft } from './utils/draft';

const STATUS_META: Record<string, { label: string; tone: string }> = {
  draft: { label: '草稿', tone: 'gray' },
  published: { label: '已发布', tone: 'ac' },
  archived: { label: '已归档', tone: 'muted' },
};

/** 课程编辑页（对齐比赛 ContestEditPage：全页编辑 + Tab + URL 驱动） */
export function CourseEditPage({ courseId, user, toast, superMode = false }: {
  courseId: string; user: User; toast: ToastFn; superMode?: boolean;
}) {
  const isNew = courseId === 'new';
  const routeTab = (() => {
    const search = currentAppRoute().split('?')[1] ?? '';
    const tab = new URLSearchParams(search).get('tab');
    return tab === 'assignments' || tab === 'members' ? tab : 'basic';
  })();
  const [course, setCourse] = useState<Course | null>(null);
  const [draft, setDraft] = useState<CourseDraft | null>(null);
  const [tab, setTab] = useState<CourseEditTab>(routeTab);
  const [assignType, setAssignType] = useState<'all' | 'homework' | 'exam'>('all');
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [members, setMembers] = useState<CourseMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<{ title: string; detail: string; action: () => void } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setTab(routeTab);
  }, [routeTab]);

  const reload = () => {
    if (isNew) return;
    api.getCourse(courseId).then(setCourse).catch(() => {});
    api.listAssignments(courseId).then(setAssignments).catch(() => {});
    api.listCourseMembers(courseId).then(setMembers).catch(() => {});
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
          return null;
        }
        return api.getCourse(courseId).then((loaded) => {
          setCourse(loaded);
          setDraft(toDraft(loaded));
          api.listAssignments(courseId).then(setAssignments).catch(() => {});
          api.listCourseMembers(courseId).then(setMembers).catch(() => {});
          return null;
        });
      })
      .catch((e) => toast('error', `加载课程失败：${e instanceof Error ? e.message : String(e)}`))
      .finally(() => setLoading(false));
  }, [courseId, isNew]);

  const canSave = Boolean(draft?.name.trim());
  const canManage = superMode || course?.myRole === 'owner' || course?.myRole === 'teacher';
  const published = course?.status === 'published' || course?.status === 'archived';
  const homeworkList = assignments.filter((a) => a.type === 'homework');
  const examList = assignments.filter((a) => a.type === 'exam');

  const copyCode = async () => {
    if (!course) return;
    try {
      await navigator.clipboard.writeText(course.joinCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { toast('error', '复制失败'); }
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
      if (isNew) {
        toast('success', '课程已创建，去配置作业吧');
        navigate(`/teacher/courses/${saved.id}/edit`, { replace: true });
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

  const status = STATUS_META[course?.status ?? 'draft'] ?? STATUS_META.draft;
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
        counts={{ assignments: assignments.length, members: members.length }}
        disabledKeys={isNew ? ['assignments', 'members'] : []}
        onChange={setTab}
      />

      {tab === 'basic' ? (
        <BasicCourseForm draft={draft} setDraft={setDraft} joinCode={course?.joinCode} published={published} />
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

      {course ? (
        <div className="flex gap-6" style={{ marginTop: 16 }}>
          {canManage ? (
            <>
              <button className="filter-pill" onClick={copyCode} title="复制加课码">
                <KeyRound size={14} /> {copied ? '已复制 ✓' : course.joinCode}
              </button>
              {course.status === 'draft' ? (
                <Button className="btn-primary btn-sm" icon={<Send />}
                  onClick={() => setConfirm({ title: '发布课程', detail: '发布后学生即可通过加课码/公开加入进入课程。', action: async () => { await api.publishCourse(courseId); toast('success', '课程已发布'); reload(); } })}>
                  发布课程
                </Button>
              ) : null}
              {course.status === 'published' ? (
                <Button className="btn-ghost btn-sm" icon={<Archive />}
                  onClick={() => setConfirm({ title: '归档课程', detail: '归档后课程进入只读状态，学生仍可查看历史作业与成绩。', action: async () => { await api.archiveCourse(courseId); toast('success', '课程已归档'); reload(); } })}>
                  归档
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}

      {confirm ? (
        <ConfirmDialog open title={confirm.title} detail={confirm.detail}
          onCancel={() => setConfirm(null)} onConfirm={async () => { try { await confirm.action(); } finally { setConfirm(null); } }} />
      ) : null}
    </div>
  );
}
