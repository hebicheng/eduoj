import { Card, Switch } from '../../../../shared/ui';
import type { AssignmentDraft } from '../types';

export function AssignmentRulesPanel({
  draft,
  setDraft,
}: {
  draft: AssignmentDraft;
  setDraft: (draft: AssignmentDraft) => void;
}) {
  return (
    <Card className="card-pad contest-edit-card">
      <h3>提交规则</h3>
      <div className="work-item mt-16">
        <div>
          <b>截止后允许提交</b>
          <p className="muted">允许时，截止后提交仍计入成绩但标记「逾期」。</p>
        </div>
        <div className="sp" />
        <Switch
          checked={draft.allowLate}
          onChange={(checked) => setDraft({ ...draft, allowLate: checked })}
          label={draft.allowLate ? '允许（标逾期）' : '禁止'}
        />
      </div>
      <div className="work-item">
        <div>
          <b>提交次数上限</b>
          <p className="muted">留空表示不限次数。设置后超出上限的提交将被拒绝。</p>
        </div>
        <div className="sp" />
        <input
          className="input"
          type="number"
          min={1}
          placeholder="不限"
          style={{ width: 120 }}
          value={draft.maxSubmissions ?? ''}
          onChange={(e) => {
            const v = e.target.value;
            setDraft({ ...draft, maxSubmissions: v ? Number(v) : null });
          }}
        />
      </div>
    </Card>
  );
}
