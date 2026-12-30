import { Skeleton } from './Skeleton';
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';

/** Retry one failed chunk request without refreshing the document or discarding editor state. */
export function lazyPanel<P extends object>(
  load: () => Promise<ComponentType<P>>,
  fallback: ReactNode = <Skeleton layout="page" />,
) {
  const Panel = lazy(async () => {
    try {
      return { default: await load() };
    } catch {
      await new Promise(resolve => window.setTimeout(resolve, 500));
      return { default: await load() };
    }
  });
  return function DeferredPanel(props: P) {
    return (
      <Suspense fallback={fallback}>
        <Panel {...props} />
      </Suspense>
    );
  };
}
