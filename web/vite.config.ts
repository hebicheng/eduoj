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
      // 滑动验证码（captcha-plus）接口：与其余后端接口统一挂 /api/captcha 前缀，
      // 生产 Nginx 的 location /api/ 反代天然覆盖。静态库（/captcha/js、/captcha/css）
      // 留在 vite 本地 public/ 提供，不走代理。
      '/api/captcha/get': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/captcha/check': { target: 'http://localhost:8081', changeOrigin: true },
      // 活动报名模块:后端已就绪,接入真实后台(用户端 /api/activities + 管理端 /api/admin/activities)
      '/api/activities': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/admin/activities': { target: 'http://localhost:8081', changeOrigin: true },
      // 练习模块:后端已就绪,接入真实后台。管理端与用户端统一挂在 /api/practices 前缀下
      // (权限由 practice.* 能力码在接口内判定,无单独的 /api/admin/practices)。MSW 无对应 handler,加代理即走真实后端。
      '/api/practices': { target: 'http://localhost:8081', changeOrigin: true },
      // 练习合集模块:后端已就绪(docs/24),与练习模块同源,MSW 无 handler,加代理即走真实后端。
      '/api/practice-collections': { target: 'http://localhost:8081', changeOrigin: true },
      // 旧教师作业页:MSW 关闭后直连真实后端（待批次 7 删 demo 页后随 handlers 一并清理）
      '/api/homeworks': { target: 'http://localhost:8081', changeOrigin: true },
    },
  },
});
