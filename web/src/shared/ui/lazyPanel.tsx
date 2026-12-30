import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';

/** Retry one failed chunk request without refreshing the document or discarding editor state. */
export function lazyPanel<P extends object>(
  load: () => Promise<ComponentType<P>>,
  fallback?: ReactNode,
) {
  const Panel = lazy(async () => {
    try {
      return { default: await load() };
    } catch {
      await new Promise(resolve => window.setTimeout(resolve, 500));
      return { default: await load() };
    }
  });
  // 页面共用外层 Suspense，切换路由时可以保留已显示的页面。
  // 编辑器、富文本等有局部占位的组件仍独立加载。
  return function DeferredPanel(props: P) {
    if (fallback === undefined) return <Panel {...props} />;
    return (
      <Suspense fallback={fallback}>
        <Panel {...props} />
      </Suspense>
    );
  };
}
