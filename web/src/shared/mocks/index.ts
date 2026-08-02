/**
 * 开发环境下用 MSW 在网络层拦截 /api/** 请求,模拟尚未接入的后端接口。
 *
 * 已接入真实后端的接口(auth / users / system)不在 MSW handlers 里,
 * 会被 onUnhandledRequest:'bypass' 放行 → Vite proxy 转发到真实后端(见 vite.config.ts)。
 *
 * 后端接口逐模块就绪后:从 handlers 移除对应 handler + 在 vite.config.ts 加 proxy 前缀即可。
 * 整个模块都就绪后,把 VITE_API_MOCK 设为 false 可完全禁用 MSW。
 */
export async function startMockWorker() {
  if (import.meta.env.VITE_API_MOCK === 'false') return;
  const { worker } = await import('./browser');
  await worker.start({
    onUnhandledRequest: 'bypass',
    quiet: true,
    serviceWorker: {
      url: '/mockServiceWorker.js',
      options: { updateViaCache: 'none' },
    },
  });
}
