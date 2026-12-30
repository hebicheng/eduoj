import { AppLink } from '../ui/AppLink';
import { ShieldAlert } from 'lucide-react';

/**
 * 资源不存在（404）统一视图：URL 指向的资源（比赛/课程/题目/作业等）不存在时使用，
 * 视觉与 App 的路由级 NotFoundPage 一致。各详情页在接口返回 404 时渲染它，
 * 避免各页面自行 EmptyState / toast 造成文案与体验不一致。
 */
export function ResourceNotFound({
  title = '页面不存在',
  detail = '当前地址对应的内容不存在或已被删除。请检查链接是否正确。',
  backHref = '/problems',
  backLabel = '返回题库',
}: {
  title?: string;
  detail?: string;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="card card-pad" style={{ maxWidth: 620, margin: '60px auto', textAlign: 'center', display: 'grid', gap: 12, justifyItems: 'center' }}>
      <ShieldAlert style={{ width: 44, height: 44, color: 'var(--brand)' }} />
      <h2>{title}</h2>
      <p>{detail}</p>
      <div style={{ display: 'flex', gap: 12 }}>
        <AppLink className="btn btn-ghost" href="/">返回主页</AppLink>
        <AppLink className="btn btn-primary" href={backHref}>{backLabel}</AppLink>
      </div>
    </div>
  );
}
