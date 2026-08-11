import type { Contest, ContestListItem } from '../../../shared/types';

export function contestIsFrozen(contest: { frozen?: boolean; competitive?: { freeze?: { active?: boolean } } }) {
  if (typeof contest.competitive?.freeze?.active === 'boolean') return contest.competitive.freeze.active;
  return Boolean(contest.frozen);
}

export function contestStatusMeta(status: Contest['status'] | ContestListItem['status']) {
  switch (status) {
    case 'waiting': return { tone: 'brand', label: '未开始' };
    case 'running': return { tone: 'wa', label: '进行中' };
    case 'ended': return { tone: 'gray', label: '已结束' };
    case 'archived': return { tone: 'gray', label: '已归档' };
    default: return { tone: 'gray', label: status };
  }
}

export function contestVisibilityMeta(visibility: Contest['visibility'] | ContestListItem['visibility']) {
  switch (visibility) {
    case 'public': return { tone: 'brand', label: '公开' };
    case 'password': return { tone: 'tle', label: '口令' };
    case 'private': return { tone: 'gray', label: '私有' };
    default: return { tone: 'gray', label: visibility };
  }
}

export function contestFormatMeta(format: Contest['format'] | ContestListItem['format']) {
  return { tone: format === 'ACM' ? 'brand' : 'pe', label: format };
}
