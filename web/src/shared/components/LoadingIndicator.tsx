import { Loader2 } from 'lucide-react';

/** 轻量加载指示：仅居中小转圈，无卡片/文案，用于路由切换、页面初始化等瞬间态。 */
export function LoadingIndicator({ minHeight = 200 }: { minHeight?: number }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight }}>
      <Loader2 className="spin" style={{ width: 20, height: 20, color: 'var(--ink-3)' }} />
    </div>
  );
}
