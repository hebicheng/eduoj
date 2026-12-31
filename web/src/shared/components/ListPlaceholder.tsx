import { RequestFailure } from './RequestFailure';
import { Skeleton, type SkeletonLayout } from '../ui/Skeleton';

export function ListPlaceholder({ request, layout, resource = '列表' }: {
  resource?: string;
  request: { failed: boolean; error: unknown; retry: () => void };
  layout: SkeletonLayout;
}) {
  return request.failed ? (
    <RequestFailure resource={resource} error={request.error} retry={request.retry} retryLabel="重新加载" />
  ) : <Skeleton layout={layout} />;
}
