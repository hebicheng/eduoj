import { Button, EmptyState } from '../ui';
import { Skeleton, type SkeletonLayout } from '../ui/Skeleton';

export function ListPlaceholder({ request, layout }: {
  request: { failed: boolean; retry: () => void };
  layout: SkeletonLayout;
}) {
  return request.failed ? (
    <EmptyState title="列表加载失败" tone="warn" detail="请检查网络连接后重试。"
      action={<Button className="btn-ghost btn-sm" onClick={request.retry}>重新加载</Button>} />
  ) : <Skeleton layout={layout} />;
}
