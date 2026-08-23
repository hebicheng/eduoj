import { ArrowLeft, Loader2, Lock, Save } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Card, ConfirmDialog, EmptyState } from '../../shared/ui';
import { forceNavigate, navigate } from '../../shared/lib/router';
import { useLeaveGuard } from '../../shared/hooks/useLeaveGuard';
import { isNotFoundError } from '../../shared/api';
import { ResourceNotFound } from '../../shared/components/ResourceNotFound';
import type { User } from '../../shared/types';
import { ProblemEditor, type ProblemEditorHandle } from './ProblemEditor';
import {
  buildAssignmentProblemEditPath,
  buildContestProblemEditPath,
  buildPracticeProblemEditPath,
  buildProblemEditPath,
  contestEditPath,
  practiceEditPath,
} from './editorRoutes';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

export function ProblemEditPage({
  user,
  toast,
  scope,
  problemId,
  manageScope,
  createContext,
}: {
  user: User;
  toast: ToastFn;
  scope: 'teacher' | 'admin' | 'super';
  problemId: string | null;
  manageScope?: 'teacher' | 'admin';
  createContext?: {
    kind: 'asset' | 'context';
    sourceContextType?: 'contest' | 'homework' | 'exam' | 'course' | 'practice';
    sourceContextId?: string;
    courseId?: string;
    displayIndex?: string;
    practiceMode?: 'acm' | 'oi';
  };
}) {
  const editorRef = useRef<ProblemEditorHandle | null>(null);
  const [saving, setSaving] = useState(false);
  // 表单 dirty（由 ProblemEditor 计算并通过 onDirtyChange 上报）
  const [dirty, setDirty] = useState(false);
  const [leaveTarget, setLeaveTarget] = useState<string | null>(null);
  /** 题目加载 404：渲染统一 404 视图 */
  const [notFound, setNotFound] = useState(false);
  const ctxType = createContext?.sourceContextType;
  const isContestProblem = ctxType === 'contest' && Boolean(createContext?.sourceContextId);
  const isCourseProblem = (ctxType === 'homework' || ctxType === 'exam') && Boolean(createContext?.sourceContextId);
  const isPracticeProblem = ctxType === 'practice' && Boolean(createContext?.sourceContextId);
  const isNew = !problemId;
  const backPath = isCourseProblem && createContext?.courseId
    ? `/${scope === 'super' ? 'super' : 'teacher'}/courses/${createContext.courseId}/assignments/${createContext.sourceContextId}/edit?tab=problems`
    : isPracticeProblem
      ? practiceEditPath(scope === 'super' ? 'super' : 'admin', createContext?.sourceContextId ?? '')
      : isContestProblem
        ? contestEditPath(scope === 'super' ? 'super' : 'admin', createContext?.sourceContextId ?? '')
        : `/${scope}/problems`;
  const pageTitle = isCourseProblem
    ? `${isNew ? '新建' : '编辑'}${createContext?.sourceContextType === 'exam' ? '考试' : '作业'}题`
    : isPracticeProblem
      ? (isNew ? '新建练习题' : `编辑练习题 · ${problemId}`)
      : isContestProblem
        ? (isNew ? '新建比赛题' : `编辑比赛题 · ${problemId}`)
        : (isNew ? '新建题目' : `编辑题目 · ${problemId}`);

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
  // 全局离开守卫：浏览器后退 / 站内 navigate 离开时拦截（刷新/关闭由 beforeunload 覆盖）
  useLeaveGuard(dirty);

  const handleLeave = (path: string) => {
    if (!isNew && dirty) {
      setLeaveTarget(path);
      return;
    }
    navigate(path);
  };

  if (!user) return <EmptyState title="未登录" detail="请先登录后再编辑题目。" icon={<Lock />} />;
  if (notFound) {
    return <ResourceNotFound title="题目不存在" detail="题目可能已被删除，或链接不正确。" backHref={`/${scope}/problems`} backLabel="返回题库" />;
  }

  return (
    <div className="problem-editor-page">
      <div className="page-head contest-edit-head">
        <Button className="btn-icon btn-sm btn-ghost" icon={<ArrowLeft />} title="返回" onClick={() => handleLeave(backPath)} />
        <div className="copy">
          <h2>{pageTitle}</h2>
          <p>{isCourseProblem ? '沿用题目管理的完整编辑页。保存后自动加入当前作业/考试，题号与分值在题目配置列表中维护。' : isPracticeProblem ? '沿用题目管理的完整编辑页。返回练习后，题号、别名仍在题目配置列表中维护。' : isContestProblem ? '沿用题目管理的完整编辑页。返回比赛后，题号、别名和分值仍在赛题配置列表中维护。' : '沿用原题目编辑逻辑，仅将弹窗改为独立页面。'}</p>
        </div>
        <div className="head-actions">
          <Button className="btn-ghost btn-sm" onClick={() => handleLeave(backPath)}>取消</Button>
          <Button
            className="btn-primary btn-sm"
            icon={saving ? <Loader2 className="spin" /> : <Save />}
            disabled={saving || (!isNew && !dirty)}
            onClick={() => { void editorRef.current?.save(); }}
          >
            {saving ? '保存中' : '保存'}
          </Button>
        </div>
      </div>

      <Card className="card-pad problem-editor-card">
        <ProblemEditor
          ref={editorRef}
          problemId={problemId}
          onCancel={() => handleLeave(backPath)}
          onSaved={(savedId) => {
            if (isCourseProblem && createContext?.sourceContextId && createContext.courseId) {
              if (problemId !== savedId) {
                navigate(
                  buildAssignmentProblemEditPath(
                    scope === 'super' ? 'super' : 'teacher',
                    createContext.courseId,
                    createContext.sourceContextId,
                    savedId,
                    createContext.sourceContextType as 'homework' | 'exam',
                  ),
                  { replace: true },
                );
              }
              return;
            }
            if (isContestProblem && createContext?.sourceContextId) {
              if (problemId !== savedId) {
                navigate(buildContestProblemEditPath(scope === 'super' ? 'super' : 'admin', createContext.sourceContextId, savedId), { replace: true });
              }
              return;
            }
            if (isPracticeProblem && createContext?.sourceContextId) {
              if (problemId !== savedId) {
                navigate(buildPracticeProblemEditPath(scope === 'super' ? 'super' : 'admin', createContext.sourceContextId, savedId), { replace: true });
              }
              return;
            }
            if (problemId !== savedId) {
              navigate(buildProblemEditPath(scope, savedId), { replace: true });
            }
          }}
          toast={toast}
          manageScope={manageScope}
          createContext={createContext}
          showBottomActions={false}
          onSavingChange={setSaving}
          onDirtyChange={setDirty}
          onLoadError={(e) => { if (isNotFoundError(e)) setNotFound(true); }}
        />
      </Card>

      <ConfirmDialog
        open={Boolean(leaveTarget)}
        title="有未保存的修改"
        detail="离开后，本题尚未保存的修改将丢失（已上传的测试数据不会丢失，可在下次保存时重新关联）。"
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
