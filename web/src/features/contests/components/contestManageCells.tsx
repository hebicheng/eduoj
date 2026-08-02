import { Badge } from '../../../shared/ui';
import type { Contest } from '../../../shared/types';
import { contestDuration, formatContestPeriod } from '../utils/contest';

export function contestIsFrozen(contest: { frozen?: boolean; competitive?: { freeze?: { active?: boolean } } }) {
  if (typeof contest.competitive?.freeze?.active === 'boolean') return contest.competitive.freeze.active;
  return Boolean(contest.frozen);
}


export function contestStatusMeta(status: Contest['status']) {
  switch (status) {
    case 'waiting': return { tone: 'brand', label: '未开始' };
    case 'running': return { tone: 'wa', label: '进行中' };
    case 'ended': return { tone: 'gray', label: '已结束' };
    case 'archived': return { tone: 'gray', label: '已归档' };
    default: return { tone: 'gray', label: status };
  }
}

export function contestVisibilityMeta(visibility: Contest['visibility']) {
  switch (visibility) {
    case 'public': return { tone: 'brand', label: '公开' };
    case 'password': return { tone: 'tle', label: '口令' };
    case 'private': return { tone: 'gray', label: '私有' };
    default: return { tone: 'gray', label: visibility };
  }
}

export function contestFormatMeta(format: Contest['format']) {
  return { tone: format === 'ACM' ? 'brand' : 'pe', label: format };
}

export function ContestIdentityCell({ contest }: { contest: Contest }) {
  return (
    <div>
      <a className="title" href={`/contests/${contest.id}`}>{contest.title}</a>
      <div className="muted mt-4 contest-manage-desc">{contest.description || '未填写比赛说明'}</div>
    </div>
  );
}

export function ContestStatusCell({ contest }: { contest: Contest }) {
  const status = contestStatusMeta(contest.status);
  return (
    <div className="contest-status-stack">
      <Badge tone={status.tone}>{status.label}</Badge>
      {contestIsFrozen(contest) ? <Badge tone="tle">已封榜</Badge> : null}
    </div>
  );
}

export function ContestMetaCell({ contest }: { contest: Contest }) {
  const format = contestFormatMeta(contest.format);
  const visibility = contestVisibilityMeta(contest.visibility);
  return (
    <div className="problem-pill-row">
      <Badge tone={format.tone}>{format.label}</Badge>
      <Badge tone={visibility.tone}>{visibility.label}</Badge>
    </div>
  );
}

export function ContestScheduleCell({ contest }: { contest: Contest }) {
  return (
    <div className="contest-schedule-cell">
      <b>{formatContestPeriod(contest.startAt, contest.endAt)}</b>
      <small>{contestDuration(contest.startAt, contest.endAt)}</small>
    </div>
  );
}

export function ContestParticipationCell({ contest }: { contest: Contest }) {
  return (
    <div className="contest-schedule-cell">
      <b>{contest.participants}</b>
      <small>{contest.problems.length} 题目</small>
    </div>
  );
}
