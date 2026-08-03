import { Archive, ArrowLeft, Save, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../../shared/api';
import { currentAppRoute, navigate } from '../../../shared/lib/router';
import { Badge, Button, ConfirmDialog, EmptyState } from '../../../shared/ui';
import type { Assignment, AssignmentProblem, Course, User } from '../../../shared/types';
import { AssignmentEditTabs } from './components/AssignmentEditTabs';
import { AssignmentProblemsEditor } from './components/AssignmentProblemsEditor';
import { AssignmentProctorPanel } from './components/AssignmentProctorPanel';
import { AssignmentScoresPanel } from './components/AssignmentScoresPanel';
import { AssignmentRulesPanel } from './components/AssignmentRulesPanel';
import { BasicAssignmentForm } from './components/BasicAssignmentForm';
import type { AssignmentDraft, AssignmentEditTab, ToastFn } from './types';
import { defaultAssignmentDraft, normalizeAssignmentDraftPatch, toAssignmentDraft } from './utils/assignmentDraft';

const STATUS_META: Record<string, { label: string; tone: string }> = {
  draft: { label: '草稿', tone: 'gray' },
  published: { label: '进行中', tone: 'ac' },
  closed: { label: '已关闭', tone: 'gray' },
  graded: { label: '已发布成绩', tone: 'ac' },
};

const TYPE_META: Record<'homework' | 'exam', { label: string; tone: string }> = {
  homework: { label: '作业', tone: 'gray' },
  exam: { label: '考试', tone: 'wa' },
};

/** 作业/考试编辑页（对齐比赛 ContestEditPage：全页编辑 + Tab + URL 驱动 + save-then-navigate） */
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
    if (tab === 'problems' || tab === 'config' || tab === 'scores' || tab === 'proctor') return tab;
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
  const [tab, setTab] = useState<AssignmentEditTab>(routeTab);
  const [problems, setProblems] = useState<AssignmentProblem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<{ title: string; detail: string; action: () => void } | null>(null);

  useEffect(() => { setTab(routeTab); }, [routeTab]);

  const reload = () => {
    if (isNew) return;
    api.getAssignment(assignmentId).then((a) => {
      setAssignment(a);
      setDraft(toAssignmentDraft(a));
      api.getCourse(a.courseId).then(setCourse).catch(() => {});
    }).catch(() => {}).finally(() => setLoading(false));
    api.listAssignmentProblems(assignmentId).then(setProblems).catch(() => {});
  };

  useEffect(() => {
    setLoading(true);
    setTab(routeTab);
    Promise.resolve()
      .then(() => {
        if (isNew) {
          setAssignment(null);
          setCourse(null);
          setDraft(defaultAssignmentDraft(routeType));
          return null;
        }
        return api.getAssignment(assignmentId).then((a) => {
          setAssignment(a);
          setDraft(toAssignmentDraft(a));
          api.getCourse(a.courseId).then(setCourse).catch(() => {});
          api.listAssignmentProblems(assignmentId).then(setProblems).catch(() => {});
          return null;
        });
      })
      .catch((e) => toast('error', `加载失败：${e instanceof Error ? e.message : String(e)}`))
      .finally(() => setLoading(false));
  }, [assignmentId, isNew, routeType]);

  const canSave = Boolean(draft?.title.trim());
  const isExam = draft?.type === 'exam';
  const canManage = superMode || course?.myRole === 'owner' || course?.myRole === 'teacher';
  const label = isExam ? '考试' : '作业';
  const typeMeta = isExam ? TYPE_META.exam : TYPE_META.homework;
  const statusMeta = STATUS_META[assignment?.status ?? 'draft'] ?? STATUS_META.draft;

  const save = async () => {
    if (!draft || !canSave) return;
    setSaving(true);
    try {
      if (isNew) {
        const saved = await api.createAssignment(courseId, normalizeAssignmentDraftPatch(draft));
        setAssignment(saved);
        setDraft(toAssignmentDraft(saved));
        toast('success', `${label}已创建，去配置题目吧`);
        navigate(`/teacher/courses/${courseId}/assignments/${saved.id}/edit`, { replace: true });
      } else {
        const saved = await api.updateAssignment(assignmentId, normalizeAssignmentDraftPatch(draft));
        setAssignment(saved);
        setDraft(toAssignmentDraft(saved));
        toast('success', '配置已保存');
      }
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <EmptyState title="正在加载" detail="正在读取作业/考试信息。" />;
  if (!draft) return <EmptyState title="内容不存在" detail="请返回课程检查链接是否正确。" />;

  const backPath = superMode
    ? `/super/courses/${courseId}/edit`
    : `/teacher/courses/${courseId}/edit`;
  const disabledTabs: AssignmentEditTab[] = isNew ? ['problems', 'config', 'scores', 'proctor'] : [];

  return (
    <div>
      <div className="page-head contest-edit-head">
        <Button className="btn-icon btn-sm btn-ghost" icon={<ArrowLeft />} title="返回课程" onClick={() => navigate(backPath)} />
        <div className="copy">
          <h2>{draft.title || `未命名${label}`}</h2>
          <p>{isNew ? `先填写${label}基本信息并保存，保存后进入题目配置。` : `配置${label}信息、题目与提交规则。基础信息点击保存后写回后端。`}</p>
        </div>
        {assignment ? <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge> : null}
        <Badge tone={typeMeta.tone}>{label}</Badge>
        <Button className="btn-primary btn-sm" icon={<Save />} disabled={!canSave || saving} onClick={save}>
          {saving ? '保存中' : isNew ? `创建${label}` : '保存配置'}
        </Button>
      </div>

      <AssignmentEditTabs
        active={tab}
        problemCount={problems.length}
        isExam={isExam}
        disabledKeys={disabledTabs}
        onChange={setTab}
      />

      {tab === 'basic' ? (
        <BasicAssignmentForm draft={draft} setDraft={setDraft} typeLocked={!isNew} />
      ) : null}

      {tab === 'problems' ? (
        isNew ? (
          <EmptyState title="先保存，再配置题目" detail={`新建${label}还没有正式记录，保存基本信息后才可以导入题目。`} />
        ) : (
          <AssignmentProblemsEditor
            assignmentId={assignmentId}
            problems={problems}
            canManage={canManage}
            toast={toast}
            reload={reload}
          />
        )
      ) : null}

      {tab === 'config' ? (
        isNew ? (
          <EmptyState title="先保存，再配置规则" detail={`新建${label}还没有正式记录，保存基本信息后才可以配置提交规则。`} />
        ) : (
          <AssignmentRulesPanel draft={draft} setDraft={setDraft} />
        )
      ) : null}

      {tab === 'scores' ? (
        isNew ? (
          <EmptyState title="先保存，再查看成绩" detail={`新建${label}还没有正式记录，保存并发布后学生提交才会产生成绩。`} />
        ) : (
          <AssignmentScoresPanel assignmentId={assignmentId} isExam={isExam} />
        )
      ) : null}

      {tab === 'proctor' && isExam ? (
        isNew ? (
          <EmptyState title="先保存，再查看监考" detail="新建考试还没有正式记录，保存并发布后才可以查看监考数据。" />
        ) : (
          <AssignmentProctorPanel assignmentId={assignmentId} />
        )
      ) : null}

      {/* 发布/关闭操作（已有记录时） */}
      {assignment && canManage ? (
        <div className="flex gap-6" style={{ marginTop: 16 }}>
          {assignment.status === 'draft' ? (
            <Button className="btn-primary btn-sm" icon={<Send />}
              disabled={problems.length === 0}
              onClick={() => setConfirm({
                title: `发布${label}`,
                detail: problems.length === 0 ? '请先添加题目再发布。' : `发布后学生即可看到并参与（当前 ${problems.length} 题）。`,
                action: async () => { await api.publishAssignment(assignmentId); toast('success', `${label}已发布`); reload(); },
              })}>
              {problems.length === 0 ? '请先添加题目' : `发布${label}`}
            </Button>
          ) : null}
          {assignment.status === 'published' ? (
            <Button className="btn-ghost btn-sm" icon={<Archive />}
              onClick={() => setConfirm({
                title: `关闭${label}`,
                detail: '关闭后学生无法继续提交。',
                action: async () => { await api.closeAssignment(assignmentId); toast('success', `${label}已关闭`); reload(); },
              })}>
              关闭{label}
            </Button>
          ) : null}
        </div>
      ) : null}

      {confirm ? (
        <ConfirmDialog open title={confirm.title} detail={confirm.detail}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => { try { await confirm.action(); } finally { setConfirm(null); } }} />
      ) : null}
    </div>
  );
}
