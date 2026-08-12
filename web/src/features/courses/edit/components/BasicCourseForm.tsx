import { KeyRound } from 'lucide-react';
import { Card, MarkdownToolbarEditor, Switch } from '../../../../shared/ui';
import type { CourseDraft, ToastFn } from '../types';
import { CoverPicker } from './CoverPicker';

export function BasicCourseForm({
  draft,
  setDraft,
  joinCode,
  toast,
}: {
  draft: CourseDraft;
  setDraft: (draft: CourseDraft) => void;
  /** 已有课程的加课码（新建课程时为空） */
  joinCode?: string;
  toast: ToastFn;
}) {
  return (
    <div className="flex col gap-16">
      <Card className="card-pad contest-edit-card">
        <h3>基本信息</h3>
        <div className="edit-form-grid mt-16">
          <div className="form-field span-2">
            <span>课程封面</span>
            <CoverPicker value={draft.coverUrl ?? null} onChange={(url) => setDraft({ ...draft, coverUrl: url })} toast={toast} />
          </div>
          <label className="form-field span-2">
            <span>课程名称</span>
            <input
              className="input"
              value={draft.name}
              placeholder="例如：数据结构与算法"
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label className="form-field span-2">
            <span>课程简介</span>
            <input
              className="input"
              value={draft.brief ?? ''}
              placeholder="一句话介绍课程，用于卡片与侧边信息展示（可选）"
              onChange={(e) => setDraft({ ...draft, brief: e.target.value })}
            />
            <span className="t-xs muted">简洁的一句话摘要，例如「C 语言程序设计入门，涵盖指针与结构体」。</span>
          </label>
          <div className="form-field span-2">
            <span>课程详情</span>
            <MarkdownToolbarEditor
              value={draft.description ?? ''}
              onChange={(v) => setDraft({ ...draft, description: v })}
              placeholder="课程完整介绍、授课安排、考核方式等，学生可在课程详情弹窗中查看（可选）"
              height={140}
              toast={toast}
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
          <div className="form-field span-2">
            <span>对学生隐藏</span>
            <Switch
              checked={draft.hidden === true}
              onChange={(checked) => setDraft({ ...draft, hidden: checked })}
              label={draft.hidden === true ? '已隐藏' : '可见'}
            />
            <span className="t-xs muted">开启后学生对课程不可见（列表与详情），管理端仍可编辑；已加入的学生也无法访问。</span>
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
