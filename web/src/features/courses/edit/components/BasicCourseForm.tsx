import { KeyRound } from 'lucide-react';
import { Card } from '../../../../shared/ui';
import type { CourseDraft } from '../types';

export function BasicCourseForm({
  draft,
  setDraft,
  joinCode,
  published = false,
}: {
  draft: CourseDraft;
  setDraft: (draft: CourseDraft) => void;
  /** 已有课程的加课码（新建课程时为空） */
  joinCode?: string;
  /** 课程已发布：名称/加入方式锁定 */
  published?: boolean;
}) {
  return (
    <div className="flex col gap-16">
      <Card className="card-pad contest-edit-card">
        <h3>基本信息</h3>
        <div className="edit-form-grid mt-16">
          <label className="form-field span-2">
            <span>课程名称</span>
            <input
              className="input"
              value={draft.name}
              placeholder="例如：数据结构与算法"
              disabled={published}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <div className="form-field span-2">
            <span>课程描述</span>
            <textarea
              className="input"
              rows={4}
              placeholder="课程简介、授课安排等（可选）"
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </div>
          <div className="form-field span-2">
            <span>加入方式</span>
            <div className="segmented">
              {([['private', '加课码加入'], ['public', '公开加入']] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={draft.visibility === value ? 'active' : ''}
                  disabled={published && draft.visibility !== value}
                  onClick={() => setDraft({ ...draft, visibility: value })}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="t-xs muted">
              {draft.visibility === 'public' ? '公开课程：学生可直接加入，无需加课码。' : '加课码加入：学生凭加课码加入课程。'}
            </span>
          </div>
        </div>
      </Card>

      {joinCode ? (
        <Card className="card-pad contest-edit-card">
          <h3>加课码</h3>
          <div className="work-item mt-8">
            <div>
              <b className="flex items-center gap-8"><KeyRound size={15} /> {joinCode}</b>
              <p className="muted">学生加入本课程时使用的加课码（公开课程可忽略）。</p>
            </div>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
