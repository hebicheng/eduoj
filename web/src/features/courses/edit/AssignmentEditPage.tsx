import { isUnavailable } from '../../../shared/api/http';
import { useListRequest } from '../../../shared/hooks/useListRequest';
import { RequestFailure } from '../../../shared/components/RequestFailure';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { ArrowLeft, Info, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../../shared/api';
import { currentAppRoute, forceNavigate, navigate } from '../../../shared/lib/router';
import { useLeaveGuard } from '../../../shared/hooks/useLeaveGuard';
import { Badge, Button, ConfirmDialog, EmptyState } from '../../../shared/ui';
import type { Assignment, AssignmentProblem, Course, User } from '../../../shared/types';
import { assignmentStatusMeta } from '../components/courseManageCells';
import { CreateFirstCard } from '../../../shared/components/CreateFirstCard';
import { FirstRunGuide } from '../../../shared/components/FirstRunGuide';
import { AssignmentEditTabs } from './components/AssignmentEditTabs';
import { AssignmentProblemsEditor } from './components/AssignmentProblemsEditor';
import { AssignmentScoresPanel } from './components/AssignmentScoresPanel';
import { BasicAssignmentForm } from './components/BasicAssignmentForm';
import type { AssignmentDraft, AssignmentEditTab, ToastFn } from './types';
import { defaultAssignmentDraft, isDirty, normalizeAssignmentDraftPatch, toAssignmentDraft } from './utils/assignmentDraft';

const TYPE_META: Record<'homework' | 'exam', { label: string; tone: string }> = {
  homework: { label: '作业', tone: 'gray' },
  exam: { label: '考试', tone: 'wa' },
};

/** 作业/考试编辑页（对齐比赛 ContestEditPage：全页编辑 + Tab + URL 驱动 + save-then-navigate；发布/关闭等状态操作收敛到课程列表页） */
export function AssignmentEditPage({
  courseId,
  assignmentId,
  user,
  toast,
  superMode = false,
}: {
  courseId: string;
  assignmentId: string;
  user: User;
  toast: ToastFn;
  superMode?: boolean;
}) {
  const isNew = assignmentId === 'new';
  const routeTab = (() => {
    const search = currentAppRoute().split('?')[1] ?? '';
    const tab = new URLSearchParams(search).get('tab');
    if (tab === 'problems' || tab === 'scores') return tab;
    return 'basic';
  })();
  const routeType = (() => {
    const search = currentAppRoute().split('?')[1] ?? '';
    const t = new URLSearchParams(search).get('type');
    return t === 'exam' ? 'exam' : 'homework';
  })();

  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [course, setCourse] = useState<Course | null>(null);
  const [draft, setDraft] = useState<AssignmentDraft | null>(null);
  // 已保存的表单快照：draft 与之比较得到 dirty（仅编辑态存在）
  const [savedDraft, setSavedDraft] = useState<AssignmentDraft | null>(null);
  const [tab, setTab] = useState<AssignmentEditTab>(routeTab);
  const [problems, setProblems] = useState<AssignmentProblem[]>([]);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // 仅"刚创建跳转"的那一次会话显示配置引导；关闭后从 URL 移除 fresh 标记
  const [firstRunOpen, setFirstRunOpen] = useState(
    () => new URLSearchParams(currentAppRoute().split('?')[1] ?? '').get('fresh') === '1' && !isNew,
  );
  const [leaveTarget, setLeaveTarget] = useState<string | null>(null);

  useEffect(() => { setTab(routeTab); }, [routeTab]);

  /**
   * 即时操作（题目增删、封榜、发布成绩）后的重载：
   * 只刷新 assignment/course/problems，不重置 draft——否则会静默覆盖未保存的表单修改。
   */
  const problemRequest = useListRequest();
  const reload = () => {
    if (isNew) return;
    api.getAssignment(assignmentId).then((a) => {
      setAssignment(a);
      api.getCourse(a.courseId).then(setCourse).catch(() => {});
    }).catch(error => {
      if (isUnavailable(error)) setLoadError(error);
      else toast('error', '刷新失败，已保留编辑内容');
    });
    problemRequest.run(() => api.listAssignmentProblems(assignmentId), setProblems);
  };

  useEffect(() => {
    setLoadError(null);
    setLoading(true);
    setTab(routeTab);
    Promise.resolve()
      .then(() => {
        if (isNew) {
          setAssignment(null);
          setCourse(null);
          setDraft(defaultAssignmentDraft(routeType));
          setSavedDraft(null);
          return null;
        }
        return api.getAssignment(assignmentId).then((a) => {
          setAssignment(a);
          const loadedDraft = toAssignmentDraft(a);
          setDraft(loadedDraft);
          setSavedDraft(structuredClone(loadedDraft));
          api.getCourse(a.courseId).then(setCourse).catch(() => {});
          problemRequest.run(() => api.listAssignmentProblems(assignmentId), setProblems);
          return null;
        });
      })
      .catch(setLoadError)
      .finally(() => setLoading(false));
  }, [assignmentId, isNew, routeType, loadAttempt]);

  const canSave = Boolean(draft?.title.trim());
  const isExam = draft?.type === 'exam';
  const canManage = superMode || course?.myRole === 'owner' || course?.myRole === 'teacher';
  const label = isExam ? '考试' : '作业';
  const typeMeta = isExam ? TYPE_META.exam : TYPE_META.homework;
  const statusMeta = assignmentStatusMeta(assignment?.status ?? 'draft', { startsAt: assignment?.startsAt, endsAt: assignment?.endsAt });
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
      if (isNew) {
        const saved = await api.createAssignment(courseId, normalizeAssignmentDraftPatch(draft));
        setAssignment(saved);
        setDraft(toAssignmentDraft(saved));
        // 快照取后端返回的规范化视图（title/description trim、空值归一），确保保存后 dirty 立即清零
        setSavedDraft(structuredClone(toAssignmentDraft(saved)));
        toast('success', `${label}已创建，去配置题目吧`);
        // 新建后回到当前操作域（超管→/super，教师→/teacher），避免跨域跳转
        navigate(`${superMode ? '/super' : '/teacher'}/courses/${courseId}/assignments/${saved.id}/edit?tab=basic&fresh=1`, { replace: true });
      } else {
        const saved = await api.updateAssignment(assignmentId, normalizeAssignmentDraftPatch(draft));
        setAssignment(saved);
        setDraft(toAssignmentDraft(saved));
        setSavedDraft(structuredClone(toAssignmentDraft(saved)));
        toast('success', '配置已保存');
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

  if (loading) return <Skeleton layout="form" label="正在加载" />;
  if (loadError || !draft) return <RequestFailure resource="作业或考试" error={loadError} retry={() => setLoadAttempt(n => n + 1)}
    backHref={`${superMode ? '/super' : '/teacher'}/courses/${courseId}/edit?tab=assignments`} backLabel="返回课程" />;

  const backPath = superMode
    ? `/super/courses/${courseId}/edit?tab=assignments`
    : `/teacher/courses/${courseId}/edit?tab=assignments`;
  const lockedTabs: AssignmentEditTab[] = isNew ? ['problems', 'scores'] : [];

  return (
    <div>
      <div className="page-head contest-edit-head">
        <Button className="btn-icon btn-sm btn-ghost" icon={<ArrowLeft />} title="返回课程" onClick={() => handleLeave(backPath)} />
        <div className="copy">
          <h2>{draft.title || `未命名${label}`}</h2>
          <p>{isNew ? `只需填写基本信息并创建${label}，创建后即可配置题目。` : `配置${label}信息、题目与提交规则。基础信息点击保存后写回后端。`}</p>
        </div>
        <div className="head-actions">
          {assignment ? <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge> : null}
          <Badge tone={typeMeta.tone}>{label}</Badge>
          <Button className="btn-primary btn-sm" icon={<Save />} disabled={!canSave || (!isNew && !dirty) || saving} onClick={save}>
            {saving ? (isNew ? '创建中' : '保存中') : isNew ? `创建${label}` : '保存配置'}
          </Button>
        </div>
      </div>

      {firstRunOpen && !isNew ? (
        <FirstRunGuide
          title={`${label}已创建，去配置题目吧`}
          active={tab}
          steps={[
            { key: 'basic', label: '基本信息已创建', state: 'done' },
            { key: 'problems', label: '配置题目', state: 'active' },
            { key: 'scores', label: '发布成绩', state: 'todo' },
          ]}
          onJump={setTab}
          onClose={closeFirstRun}
        />
      ) : null}

      <AssignmentEditTabs
        active={tab}
        problemCount={problems.length}
        isExam={isExam}
        lockedKeys={lockedTabs}
        onChange={setTab}
      />

      {tab === 'basic' ? (
        <BasicAssignmentForm draft={draft} setDraft={setDraft} typeLocked={!isNew} assignment={assignment} reload={reload} toast={toast} />
      ) : null}

      {tab === 'problems' ? (
        problemRequest.failed ? <RequestFailure resource="题目" error={problemRequest.error} retry={problemRequest.retry} /> : isNew ? (
          <CreateFirstCard
            title={`先保存，再配置题目`}
            detail={`新建${label}还没有正式记录，保存基本信息后才可以导入或新建题目。`}
            onGoBasic={() => setTab('basic')}
          />
        ) : (
          <>
            <div className="edit-notes-bar"><Info /> 题目的导入、移除、新建，以及题号、别名、可见性的修改均即时生效，无需保存。</div>
            <AssignmentProblemsEditor
              courseId={courseId}
              assignmentId={assignmentId}
              assignmentType={draft.type}
              problems={problems}
              canManage={canManage}
              superMode={superMode}
              toast={toast}
              reload={reload}
            />
          </>
        )
      ) : null}

      {tab === 'scores' ? (
        isNew ? (
          <CreateFirstCard
            title={`先保存，再查看成绩`}
            detail={`新建${label}还没有正式记录，保存并发布后学生提交才会产生成绩。`}
            onGoBasic={() => setTab('basic')}
          />
        ) : (
          <>
            <div className="edit-notes-bar"><Info /> 成绩发布与导出即时生效。</div>
            <AssignmentScoresPanel
              assignmentId={assignmentId}
              isExam={isExam}
              status={assignment?.status}
              endsAt={assignment?.endsAt}
              canManage={canManage}
              onGraded={() => { reload(); }}
              toast={toast}
            />
          </>
        )
      ) : null}

      <ConfirmDialog
        open={Boolean(leaveTarget)}
        title="有未保存的修改"
        detail={`离开后，${label}基本信息中尚未保存的修改将丢失；题目、成绩、封榜等即时操作已经生效，不会回退。`}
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
