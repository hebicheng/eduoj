import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { PageLoading } from './shared/ui/PageLoading';
import { GlobalLeaveGuard } from './shared/components/GlobalLeaveGuard';
import { UpdateNoticeHost } from './shared/components/UpdateNotice';
import { ErrorBoundary } from './shared/ui';
// antd v5 在 React 19 下的兼容补丁（消除 [antd: compatible] 警告）
import '@ant-design/v5-patch-for-react-19';
import './styles.css';
import './problem-bank.css';

async function prepareMocks() {
  if (!import.meta.env.DEV || import.meta.env.VITE_API_MOCK !== 'true') return;
  const { startMockWorker } = await import('./shared/mocks');

  const timeout = new Promise<void>((_, reject) => {
    window.setTimeout(() => reject(new Error('MSW start timeout')), 1500);
  });

  await Promise.race([startMockWorker(), timeout]);
}

const root = createRoot(document.getElementById('root')!);

// 全局离开守卫确认层：独立 root，避免侵入 App 各 return 分支
const guardHost = document.createElement('div');
document.body.appendChild(guardHost);
createRoot(guardHost).render(<GlobalLeaveGuard />);

// 前端更新检测提示层：独立 root，覆盖所有路由/弹窗（HEAD+ETag 对比，见 useAppUpdateCheck）
const updateHost = document.createElement('div');
document.body.appendChild(updateHost);
createRoot(updateHost).render(<UpdateNoticeHost />);

void prepareMocks()
  .catch((error) => {
    console.warn('[MSW] mock worker failed to start, continuing without mocks.', error);
  })
  .finally(() => {
    root.render(
      <React.StrictMode>
        {/* P1-3（docs/19）：全站错误边界，渲染异常降级为错误卡片而非白屏 */}
        <ErrorBoundary>
          <React.Suspense fallback={<PageLoading />}>
            <App />
          </React.Suspense>
        </ErrorBoundary>
      </React.StrictMode>,
    );
  });
