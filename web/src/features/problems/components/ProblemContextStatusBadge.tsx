import { Check, Circle, Clock, Send } from 'lucide-react';
import { Badge } from '../../../shared/ui';

/** 与比赛做题页顶栏状态标识一致的上下文作答状态展示（含严格封榜语义）。 */
export function ProblemContextStatusBadge(props: {
  solved?: boolean;
  tried?: boolean;
  submitted?: boolean;
  hasHiddenSubmission?: boolean;
  compact?: boolean;
}) {
  const { solved = false, tried = false, submitted = false, hasHiddenSubmission = false, compact = false } = props;
  return (
    <span className={`problem-context-status ${compact ? 'compact' : ''}`}>
      <Badge tone={solved ? 'ac' : submitted ? 'pe' : tried ? 'tle' : 'gray'}>
        {solved ? <Check /> : submitted ? <Send /> : tried ? <Clock /> : <Circle />}
        {solved ? '已通过' : submitted ? '已提交' : tried ? '尝试过' : '未开始'}
      </Badge>
      {hasHiddenSubmission && !submitted ? (
        <Badge tone="pe">
          <Send />封榜后已提交
        </Badge>
      ) : null}
    </span>
  );
}

/** 比赛题列表 myStatus → 顶栏同款状态 props */
export function statusFromContestProblemListItem(item: {
  myStatus?: string | null;
  myHasHiddenSubmission?: boolean | null;
}) {
  const status = item.myStatus || 'not_started';
  const solved = status === 'accepted';
  const submitted = status === 'submitted';
  const tried = !solved && !submitted && (status === 'tried' || status === 'partial');
  return {
    solved,
    tried,
    submitted,
    hasHiddenSubmission: Boolean(item.myHasHiddenSubmission),
  };
}
