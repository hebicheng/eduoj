export const BOARD_COL = { rank: 46, solved: 58, penalty: 70, problem: 66 } as const;

// v2: 比赛赛制仅保留 ACM / OI
export const FMT_LABEL: Record<string, string> = { ACM: 'ACM', OI: 'OI' };

import { normalizeProblemIdLike } from '../../../shared/lib/problemIdentity';

/** 生成比赛/考试题目链接。若在课程考试上下文中则生成 /courses/:cid/exam/:eid/problems/:pid */
export function contestProblemHref(contestId: string, problemId: string, courseId?: string) {
  const normalized = normalizeProblemIdLike(problemId);
  if (courseId) return `/courses/${courseId}/exam/${contestId}/problems/${normalized}`;
  return `/contest/${contestId}/problems/${normalized}`;
}

export function formatDate(value: string) {
  return new Date(value).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function formatContestPeriod(startAt: string, endAt: string) {
  const s = new Date(startAt);
  const e = new Date(endAt);
  const fmt = (d: Date) => `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${fmt(s)} – ${fmt(e)}`;
}

/** 比赛时长分级展示：分/时/天/月/年，跨长周期（跨月/跨年比赛）也保持可读 */
export function contestDuration(startAt: string, endAt: string) {
  const ms = Math.max(0, new Date(endAt).getTime() - new Date(startAt).getTime());
  const totalMin = Math.floor(ms / 60000);
  const days = Math.floor(totalMin / 1440);
  if (days >= 365) {
    const y = Math.floor(days / 365);
    const m = Math.floor((days % 365) / 30);
    return m > 0 ? `${y} 年 ${m} 个月` : `${y} 年`;
  }
  if (days >= 30) {
    const m = Math.floor(days / 30);
    const rd = days % 30;
    return rd > 0 ? `${m} 个月 ${rd} 天` : `${m} 个月`;
  }
  if (days > 0) {
    const h = Math.floor((totalMin % 1440) / 60);
    return h > 0 ? `${days} 天 ${h} 小时` : `${days} 天`;
  }
  const h = Math.floor(totalMin / 60);
  if (h > 0) {
    const rm = totalMin % 60;
    return rm > 0 ? `${h} 小时 ${rm} 分` : `${h} 小时`;
  }
  return `${totalMin} 分钟`;
}

// v2: draft/upcoming → waiting
export function deriveContestStatus(startAt: string, endAt: string, lifecycle?: 'archived' | string) {
  if (lifecycle === 'archived') return lifecycle;
  const startMs = new Date(startAt).getTime();
  const endMs = new Date(endAt).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 'waiting';
  const now = Date.now();
  if (now < startMs) return 'waiting';
  if (now >= endMs) return 'ended';
  return 'running';
}

export function formatCountdown(ms: number) {
  if (ms <= 0) return '00:00:00';
  const totalSec = Math.floor(ms / 1000);
  const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

/** 把分钟数格式化为 mm:ss 或 h:mm:ss（用于罚时列） */
export function fmtMin(m: number) {
  if (m <= 0) return '0:00';
  const totalSec = Math.floor(m * 60); // m 是分钟(可含小数),转秒
  const h = Math.floor(totalSec / 3600);
  const mm = Math.floor((totalSec % 3600) / 60);
  const ss = totalSec % 60;
  if (h > 0) return `${h}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  return `${mm}:${String(ss).padStart(2, '0')}`;
}
