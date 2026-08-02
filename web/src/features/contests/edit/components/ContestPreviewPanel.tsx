import { Badge, Card, RichText } from '../../../../shared/ui';
import type { ContestStatus } from '../../../../shared/types';
import { contestStatusMeta, contestVisibilityMeta } from '../../components/contestManageCells';
import type { ContestDraft } from '../types';

export function ContestPreviewPanel({
  draft,
  problemCount,
  status,
}: {
  draft: ContestDraft;
  problemCount: number;
  status: ContestStatus;
}) {
  return (
    <Card className="card-pad contest-edit-card">
      <h3>{draft.title}</h3>
      {draft.description
        ? <div className="mt-8"><RichText text={draft.description} compact /></div>
        : <p className="muted mt-8">未填写比赛说明</p>}
      <div className="problem-pill-row mt-16">
        <Badge tone={contestStatusMeta(status).tone}>{contestStatusMeta(status).label}</Badge>
        <Badge tone={contestVisibilityMeta(draft.visibility).tone}>{contestVisibilityMeta(draft.visibility).label}</Badge>
        <Badge tone="gray">{draft.format}</Badge>
        <Badge tone="gray">{problemCount} 题</Badge>
      </div>
      <div className="contest-preview-problems mt-16">
        <div className="work-item">
          <div>
            <b>访问方式</b>
            <p className="muted">{draft.visibility === 'password' ? '需输入比赛口令后进入。' : draft.visibility === 'private' ? '仅管理端可见，不在公开列表展示。' : '所有用户可见，可直接访问比赛。'}</p>
          </div>
        </div>
        <div className="work-item">
          <div>
            <b>判题与封榜</b>
            <p className="muted">判题返回模式为 {draft.competitive.judgeReportMode === 'batch' ? '批量返回' : '实时返回'}，封榜 {draft.competitive.freeze.active ? '已封榜' : (draft.competitive.freeze.enabled ? '策略已开' : '未开启')}。</p>
          </div>
        </div>
        <div className="work-item">
          <div>
            <b>考试模式</b>
            <p className="muted">{draft.examMode ? '已启用受控考试工作台与行为审计。' : '按普通比赛流程运行。'}</p>
          </div>
        </div>
      </div>
    </Card>
  );
}
