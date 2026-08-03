import { Card, MarkdownToolbarEditor } from '../../../../shared/ui';
import type { AssignmentDraft } from '../types';
import { fromDatetimeLocal, toDatetimeLocal } from '../utils/assignmentDraft';

export function BasicAssignmentForm({
  draft,
  setDraft,
  typeLocked = false,
}: {
  draft: AssignmentDraft;
  setDraft: (draft: AssignmentDraft) => void;
  typeLocked?: boolean;
}) {
  return (
    <Card className="card-pad contest-edit-card">
      <h3>基本信息</h3>
      <div className="edit-form-grid mt-16">
        <label className="form-field">
          <span>{draft.type === 'exam' ? '考试' : '作业'}标题</span>
          <input
            className="input"
            value={draft.title}
            placeholder={draft.type === 'exam' ? '例如：期中考试' : '例如：第一周编程练习'}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />
        </label>
        <div className="form-field">
          <span>类型</span>
          <div className="segmented">
            <button type="button" className={draft.type === 'homework' ? 'active' : ''} disabled={typeLocked}>作业</button>
            <button type="button" className={draft.type === 'exam' ? 'active' : ''} disabled={typeLocked}>考试</button>
          </div>
        </div>
        <label className="form-field">
          <span>开始时间</span>
          <input
            className="input"
            type="datetime-local"
            value={toDatetimeLocal(draft.startsAt)}
            onChange={(e) => setDraft({ ...draft, startsAt: fromDatetimeLocal(e.target.value) })}
          />
        </label>
        <label className="form-field">
          <span>截止时间</span>
          <input
            className="input"
            type="datetime-local"
            value={toDatetimeLocal(draft.endsAt)}
            onChange={(e) => setDraft({ ...draft, endsAt: fromDatetimeLocal(e.target.value) })}
          />
        </label>
        <div className="form-field span-2">
          <span>说明（Markdown）</span>
          <MarkdownToolbarEditor
            value={draft.description}
            onChange={(description) => setDraft({ ...draft, description })}
            height={180}
            minHeight={120}
            maxHeight={480}
            placeholder="补充作业/考试说明、注意事项等，支持 Markdown"
          />
        </div>
      </div>
    </Card>
  );
}
