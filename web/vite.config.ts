import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * 开发服务器:只把**已真正接入真实后端**的接口前缀代理到 8081。
 * 当前 /api/auth、/api/problems、/api/submissions、/api/contests 已接真实后端。
 * 其余 /api/** 一律不代理,由 MSW mock 拦截(见 src/shared/mocks)。
 * 某模块后端就绪后,再把该模块的精确前缀加进来,并从 MSW 移除对应 handler。
 *
 * 注意:不要用过宽的前缀(如 /api/users),否则会把还在 mock 的接口
 * (GET /api/users 用户列表等)误代理到尚未实现该接口的后端,导致页面无数据。
 */
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api/auth': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/users': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/problems': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/contests': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/courses': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/assignments': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/discussions': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/solutions': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/submissions': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/run': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/testcases': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/files': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/tags': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/notifications': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/announcements': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/favorites': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/ranking': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/search': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/system': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/languages': { target: 'http://localhost:8081', changeOrigin: true },
      // 滑动验证码（captcha-plus）接口：只代理后端两个端点，静态库（/captcha/js、/captcha/css）
      // 留在 vite 本地 public/ 提供，避免过宽前缀把脚本/CSS 也误代理到后端导致 404 不渲染。
      '/captcha/get': { target: 'http://localhost:8081', changeOrigin: true },
      '/captcha/check': { target: 'http://localhost:8081', changeOrigin: true },
      // 活动报名模块:后端已就绪,接入真实后台(用户端 /api/activities + 管理端 /api/admin/activities)
      '/api/activities': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/admin/activities': { target: 'http://localhost:8081', changeOrigin: true },
    },
  },
});
