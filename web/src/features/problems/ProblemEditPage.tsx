import { ArrowLeft, Loader2, Save } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button, Card, EmptyState } from '../../shared/ui';
import { navigate } from '../../shared/lib/router';
import type { User } from '../../shared/types';
import { ProblemEditor, type ProblemEditorHandle } from './ProblemEditor';
import {
  buildContestProblemEditPath,
  buildProblemEditPath,
  contestEditPath,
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
    sourceContextType?: 'contest';
    sourceContextId?: string;
    displayIndex?: string;
    practiceMode?: 'acm' | 'oi';
  };
}) {
  const editorRef = useRef<ProblemEditorHandle | null>(null);
  const [saving, setSaving] = useState(false);
  const isContestProblem = createContext?.sourceContextType === 'contest' && Boolean(createContext.sourceContextId);
  const isNew = !problemId;
  const backPath = isContestProblem
    ? contestEditPath(scope === 'super' ? 'super' : 'admin', createContext?.sourceContextId ?? '')
    : `/${scope}/problems`;

  if (!user) return <EmptyState title="未登录" detail="请先登录后再编辑题目。" />;

  return (
    <div className="problem-editor-page">
      <div className="page-head contest-edit-head">
        <Button className="btn-icon btn-sm btn-ghost" icon={<ArrowLeft />} title="返回" onClick={() => navigate(backPath)} />
        <div className="copy">
          <h2>{isContestProblem ? (isNew ? '新建比赛题' : `编辑比赛题 · ${problemId}`) : (isNew ? '新建题目' : `编辑题目 · ${problemId}`)}</h2>
          <p>{isContestProblem ? '沿用题目管理的完整编辑页。返回比赛后，题号、别名和分值仍在赛题配置列表中维护。' : '沿用原题目编辑逻辑，仅将弹窗改为独立页面。'}</p>
        </div>
        <Button className="btn-ghost btn-sm" onClick={() => navigate(backPath)}>取消</Button>
        <Button
          className="btn-primary btn-sm"
          icon={saving ? <Loader2 className="spin" /> : <Save />}
          disabled={saving}
          onClick={() => { void editorRef.current?.save(); }}
        >
          {saving ? '保存中' : '保存'}
        </Button>
      </div>

      <Card className="card-pad problem-editor-card">
        <ProblemEditor
          ref={editorRef}
          problemId={problemId}
          onCancel={() => navigate(backPath)}
          onSaved={(savedId) => {
            if (isContestProblem && createContext?.sourceContextId) {
              if (problemId !== savedId) {
                navigate(buildContestProblemEditPath(scope === 'super' ? 'super' : 'admin', createContext.sourceContextId, savedId), { replace: true });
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
        />
      </Card>
    </div>
  );
}
