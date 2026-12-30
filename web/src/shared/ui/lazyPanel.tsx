import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';

/** Retry one failed chunk request without refreshing the document or discarding editor state. */
export function lazyPanel<P extends object>(
  load: () => Promise<ComponentType<P>>,
  fallback: ReactNode = <div role="status" className="card-pad muted">正在加载…</div>,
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
