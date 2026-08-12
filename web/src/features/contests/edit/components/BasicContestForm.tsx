import { Badge, Card, MarkdownToolbarEditor, Switch } from '../../../../shared/ui';
import type { Contest } from '../../../../shared/types';
import { contestVisibilityMeta } from '../../components/contestManageCells';
import type { ContestDraft } from '../types';
import { applyExamMode, fromDatetimeLocal, toDatetimeLocal, visibilityHint } from '../utils/draft';

export function BasicContestForm({
  draft,
  setDraft,
  formatLocked = false,
  toast,
}: {
  draft: ContestDraft;
  setDraft: (draft: ContestDraft) => void;
  formatLocked?: boolean;
  contestId?: string;
  toast?: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  return (
    <div className="flex col gap-16">
      <Card className="card-pad contest-edit-card">
        <h3>基本信息</h3>
        <div className="edit-form-grid mt-16">
          <label className="form-field">
            <span>比赛标题</span>
            <input
              className="input"
              value={draft.title}
              placeholder="例如：春季校赛热身赛"
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </label>
          <div className="form-field">
            <span>赛制</span>
            <div className="segmented">
              {(['ACM', 'OI'] as Contest['format'][]).map((format) => (
                <button
                  key={format}
                  type="button"
                  className={draft.format === format ? 'active' : ''}
                  disabled={formatLocked && draft.format !== format}
                  onClick={() => setDraft({
                    ...draft,
                    format,
                    competitive: {
                      ...draft.competitive,
                      judgeReportMode: format === 'OI' ? 'batch' : 'realtime',
                      resultVisibility: format === 'OI' ? 'full' : 'cases',
                      oiScoring: format === 'OI' ? (draft.competitive.oiScoring ?? 'best_total') : draft.competitive.oiScoring,
                    },
                  })}
                >
                  {format}
                </button>
              ))}
            </div>
          </div>
          <div className={`form-field${draft.visibility === 'password' ? '' : ' span-2'}`}>
            <span>可见性</span>
            <div className="segmented">
              {(['public', 'password', 'private'] as Contest['visibility'][]).map((visibility) => (
                <button
                  key={visibility}
                  type="button"
                  className={draft.visibility === visibility ? 'active' : ''}
                  onClick={() => setDraft({
                    ...draft,
                    visibility,
                    password: visibility === 'password' ? draft.password : '',
                  })}
                >
                  {contestVisibilityMeta(visibility).label}
                </button>
              ))}
            </div>
          </div>
          {draft.visibility === 'password' ? (
            <label className="form-field">
              <span>口令配置</span>
              <input
                className="input"
                value={draft.password ?? ''}
                placeholder="输入比赛口令（保存后可回显）"
                onChange={(e) => setDraft({ ...draft, password: e.target.value })}
              />
            </label>
          ) : null}
          <label className="form-field">
            <span>开始时间</span>
            <input
              className="input"
              type="datetime-local"
              value={toDatetimeLocal(draft.startAt)}
              onChange={(e) => setDraft({ ...draft, startAt: fromDatetimeLocal(e.target.value) })}
            />
          </label>
          <label className="form-field">
            <span>结束时间</span>
            <input
              className="input"
              type="datetime-local"
              value={toDatetimeLocal(draft.endAt)}
              onChange={(e) => setDraft({ ...draft, endAt: fromDatetimeLocal(e.target.value) })}
            />
          </label>
          <div className="form-field span-2">
            <span>比赛说明（Markdown）</span>
            <MarkdownToolbarEditor
              value={draft.description}
              onChange={(description) => setDraft({ ...draft, description })}
              height={220}
              minHeight={160}
              maxHeight={520}
              placeholder="补充赛制说明、注意事项与奖励信息，支持 Markdown"
              toast={toast}
            />
          </div>
        </div>
        <p className="muted mt-12">{visibilityHint(draft.visibility)}</p>
      </Card>

      {/* v2: 无报名机制,进入即参赛;报名与进入区块已移除 */}

      <Card className="card-pad contest-edit-card">
        <h3>高级选项</h3>
        <div className="work-item mt-8">
          <div>
            <b>启用考试模式</b>
            <p className="muted">选手进入题目时确认入场，题内导航与行为审计启用。开启后自动关闭虚拟赛、Rating、答疑与讨论区；考试模式创建后不可修改。</p>
          </div>
          <div className="sp" />
          <Switch
            checked={draft.examMode ?? false}
            disabled={formatLocked}
            onChange={(checked) => setDraft(applyExamMode(draft, checked))}
            label="考试模式"
          />
        </div>
        <div className="work-item">
          <div>
            <b>计入 Rating</b>
            <p className="muted">{draft.examMode ? '考试模式下不可用：考试不计入 Rating。' : '仅对正式参赛且完成终榜确认的比赛生效。'}</p>
          </div>
          <div className="sp" />
          <Switch checked={draft.rated ?? false} disabled={draft.examMode} onChange={(checked) => setDraft({ ...draft, rated: checked })} label="计入 Rating" />
        </div>
        <div className="work-item">
          <div>
            <b>允许赛后虚拟参赛</b>
            <p className="muted">{draft.examMode ? '考试模式下不可用：不允许赛后虚拟参赛。' : '比赛结束后，未参赛用户可开启虚拟场次。'}</p>
          </div>
          <div className="sp" />
          <Switch checked={draft.allowVirtual} disabled={draft.examMode} onChange={(checked) => setDraft({ ...draft, allowVirtual: checked })} label="允许虚拟参赛" />
        </div>
        <div className="flex items-center gap-8 mt-8">
          <Badge tone="gray">ACM / OI</Badge>
          <span className="muted t-sm">赛制创建后不可更改</span>
        </div>
      </Card>
    </div>
  );
}
