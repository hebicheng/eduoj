import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { startMockWorker } from './shared/mocks';
import { ErrorBoundary } from './shared/ui';
import './shared/monaco';
import './styles.css';

async function prepareMocks() {
  if (import.meta.env.VITE_API_MOCK === 'false') return;

  const timeout = new Promise<void>((_, reject) => {
    window.setTimeout(() => reject(new Error('MSW start timeout')), 1500);
  });

  await Promise.race([startMockWorker(), timeout]);
}

const root = createRoot(document.getElementById('root')!);

void prepareMocks()
  .catch((error) => {
    console.warn('[MSW] mock worker failed to start, continuing without mocks.', error);
  })
  .finally(() => {
    root.render(
      <React.StrictMode>
        {/* P1-3（docs/19）：全站错误边界，渲染异常降级为错误卡片而非白屏 */}
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </React.StrictMode>,
    );
  });
