import type { Course } from '../../../shared/types';

/** 课程状态 → Badge tone/中文文案（集中管理，仿比赛 contestStatusMeta） */
export function courseStatusMeta(status: string) {
  switch (status) {
    case 'draft': return { tone: 'gray', label: '草稿' };
    case 'published': return { tone: 'ac', label: '进行中' };
    case 'archived': return { tone: 'muted', label: '已归档' };
    default: return { tone: 'gray', label: status };
  }
}

/** 作业/考试状态 → Badge tone/中文文案。
 * published 时按时间窗显示阶段（未开始/进行中/已结束），与考试/作业详情页的时间判定保持一致；
 * 不传时间窗或时间缺失时回退状态机标签（进行中）。 */
export function assignmentStatusMeta(status: string, window?: { startsAt?: string | null; endsAt?: string | null; type?: string; allowLate?: boolean; now?: number }) {
  if (status === 'published' && window) {
    const now = window.now ?? Date.now();
    const start = window.startsAt ? new Date(window.startsAt).getTime() : null;
    const end = window.endsAt ? new Date(window.endsAt).getTime() : null;
    if (start != null && Number.isFinite(start) && now < start) return { tone: 'gray', label: '未开始' };
    if (end != null && Number.isFinite(end) && now >= end) {
      if (window.type === 'homework' && window.allowLate !== false) return { tone: 'info', label: '可补交' };
      return { tone: 'muted', label: '已结束' };
    }
    return { tone: 'ac', label: '进行中' };
  }
  switch (status) {
    case 'draft': return { tone: 'gray', label: '草稿' };
    case 'published': return { tone: 'ac', label: '进行中' };
    case 'closed': return { tone: 'gray', label: '已关闭' };
    case 'graded': return { tone: 'ac', label: '已批改' };
    case 'archived': return { tone: 'muted', label: '已归档' };
    default: return { tone: 'gray', label: status };
  }
}

/** 课程可见性 → Badge tone/中文文案 */
export function courseVisibilityMeta(visibility: string) {
  return visibility === 'public'
    ? { tone: 'ac', label: '公开加入' }
    : { tone: 'gray', label: '加课码' };
}

/** 课程封面缩略图（管理列表行内；无封面用渐变默认封面，对齐用户端课程卡 placeholder；文字完整展示，超长省略） */
export function CourseThumb({ course }: { course: Course }) {
  return (
    <div className="course-row-cover">
      {course.coverUrl ? (
        <img src={course.coverUrl} alt={course.name} loading="lazy" />
      ) : (
        <div className="placeholder">
          <span className="ph-dot" aria-hidden="true" />
          <span className="ph-text">{course.name.trim() || '课'}</span>
        </div>
      )}
    </div>
  );
}
