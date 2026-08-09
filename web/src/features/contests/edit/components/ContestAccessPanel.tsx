import { Badge, Card, Switch } from '../../../../shared/ui';
import type { Contest } from '../../../../shared/types';
import { contestVisibilityMeta } from '../../components/contestManageCells';
import type { ContestDraft } from '../types';
import { applyExamMode, visibilityHint } from '../utils/draft';

export function ContestAccessPanel({ draft, setDraft }: { draft: ContestDraft; setDraft: (draft: ContestDraft) => void }) {
  return (
    <div className="flex col gap-16">
      <Card className="card-pad contest-edit-card">
        <h3>可见性与报名</h3>
        <div className="contest-switch-list mt-16">
          {(['public', 'password', 'private'] as Contest['visibility'][]).map((visibility) => (
            <button key={visibility} className={`contest-switch ${draft.visibility === visibility ? 'active' : ''}`} onClick={() => setDraft({ ...draft, visibility })}>
              <Badge tone={contestVisibilityMeta(visibility).tone}>{contestVisibilityMeta(visibility).label}</Badge>
              <span>{visibilityHint(visibility)}</span>
            </button>
          ))}
        </div>
        <div className="work-item mt-16">
          <div>
            <b>允许赛后虚拟参赛</b>
            <p className="muted">{draft.examMode ? '考试模式下不可用：不允许赛后虚拟参赛。' : '比赛结束后，未参赛用户可开启虚拟场次。'}</p>
          </div>
          <div className="sp" />
          <Switch checked={draft.allowVirtual} disabled={draft.examMode} onChange={(checked) => setDraft({ ...draft, allowVirtual: checked })} label="允许虚拟参赛" />
        </div>
      </Card>
      <Card className="card-pad contest-edit-card">
        <h3>考试模式</h3>
        <div className="work-item mt-8">
          <div>
            <b>启用受控考试工作台</b>
            <p className="muted">选手进入题目时确认入场；行为由服务端审计。开启后自动关闭虚拟赛、Rating、答疑区、讨论区与赛后互看代码。</p>
          </div>
          <div className="sp" />
          <Switch checked={draft.examMode ?? false} onChange={(checked) => setDraft(applyExamMode(draft, checked))} label="开启考试模式" />
        </div>
      </Card>
    </div>
  );
}
