import { courseHandlers } from './courses';
import { homeworkHandlers } from './homeworks';
import { userHandlers } from './users';
import { systemHandlers } from './system';

/**
 * MSW 处理器列表。
 * 后端就绪一个模块，就从 MSW 移除对应 handler，Vite proxy 加前缀。
 * 当前状态：
 *   ✅ /api/auth、/api/problems、/api/submissions、/api/contests → 真实后端（Vite proxy → :8081）
 *   ⬜ /api/courses、/api/homeworks、/api/users、/api/system → MSW mock
 */
export const handlers = [
  // problem + submission + contest 已接真实后端，MSW 不再拦截（见 vite.config.ts）
  ...courseHandlers,
  ...homeworkHandlers,
  ...userHandlers,
  ...systemHandlers,
];
