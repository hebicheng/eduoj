import { homeworkHandlers } from './homeworks';
import { systemHandlers } from './system';

/**
 * MSW 处理器列表。
 * 后端就绪一个模块，就从 MSW 移除对应 handler，Vite proxy 加前缀。
 * 当前状态：
 *   ✅ /api/auth、/api/problems、/api/submissions、/api/contests、/api/users → 真实后端（Vite proxy → :8081）
 *   ⬜ /api/courses、/api/homeworks、/api/system → MSW mock
 */
export const handlers = [
  // problem + submission + contest + users 已接真实后端，MSW 不再拦截（见 vite.config.ts）
  // 课程域已接真实后端（/api/courses → Vite proxy → :8081），MSW 不再拦截
  // 作业 mock 保留（旧教师作业页 /api/homeworks 仍在使用，待迁移后清理）
  ...homeworkHandlers,
  ...systemHandlers,
];
