import { Sparkles } from 'lucide-react';
import type { Activity, ActivityListItem, ActivityStatus } from '../../shared/types';

/** 用户端阶段 → Badge tone/中文 */
export function activityPhaseMeta(phase: string) {
  switch (phase) {
    case 'open': return { tone: 'ac', label: '报名中' };
    case 'upcoming': return { tone: 'brand', label: '即将开始' };
    case 'ended': return { tone: 'muted', label: '已结束' };
    default: return { tone: 'gray', label: phase };
  }
}

/** 管理端状态 → Badge tone/中文 */
export function activityStatusMeta(status: ActivityStatus | string) {
  switch (status) {
    case 'draft': return { tone: 'gray', label: '草稿' };
    case 'published': return { tone: 'ac', label: '已发布' };
    case 'closed': return { tone: 'muted', label: '已关闭' };
    default: return { tone: 'gray', label: status };
  }
}

export function activityVisibilityMeta(visibility: string) {
  switch (visibility) {
    case 'public': return { tone: 'brand', label: '公开' };
    case 'password': return { tone: 'tle', label: '口令' };
    case 'private': return { tone: 'gray', label: '私有' };
    default: return { tone: 'gray', label: visibility };
  }
}

/** 报名形式 */
export function activityModeMeta(mode: string) {
  return mode === 'team' ? { tone: 'pe', label: '组队' } : { tone: 'gray', label: '个人' };
}

/** 封面缩略图(列表/卡片/详情;无封面时用渐变 + 星芒点缀,不重复显示标题) */
export function ActivityThumb({ activity, className = '' }: { activity: Activity | ActivityListItem; className?: string }) {
  const cover = activity.coverKey || null;
  const name = activity.title || '活动';
  return (
    <div className={`activity-thumb ${cover ? '' : 'no-cover'} ${className}`}>
      {cover ? (
        <img src={cover} alt={name} loading="lazy" />
      ) : (
        <>
          <span className="thumb-deco thumb-deco-a" aria-hidden />
          <span className="thumb-deco thumb-deco-b" aria-hidden />
          <div className="thumb-center">
            <Sparkles size={34} className="thumb-emblem" aria-hidden />
            {activity.category ? <span className="thumb-cat">{activity.category}</span> : null}
          </div>
        </>
      )}
    </div>
  );
}

/** 时间窗格式化 yyyy/MM/dd HH:mm – HH:mm */
export function formatActivityPeriod(startAt: string, endAt: string) {
  const s = new Date(startAt);
  const e = new Date(endAt);
  const fmt = (d: Date) => `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${fmt(s)} – ${fmt(e)}`;
}

export function formatCountdown(ms: number) {
  if (ms <= 0) return '00:00:00';
  const totalSec = Math.floor(ms / 1000);
  const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}
