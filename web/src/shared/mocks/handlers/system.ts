import { http } from 'msw';
import { db, rules, userFromToken } from '../db';
import { guarded, ok } from '../respond';

export const systemHandlers = [
  // 系统配置（06 系统管理，仅超管）
  http.get('/api/system/config', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.systemData(user));
  })),

  http.patch('/api/system/config', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json();
    return ok(rules.systemData(user));
  })),

  // 评测机状态：节点健康 + 队列深度 + 待判提交（15s 轮询）
  http.get('/api/system/judge-nodes', async ({ request }) => guarded(async () => {
    userFromToken(request.headers.get('Authorization'));
    return ok(rules.judgeNodesData());
  })),

  http.post('/api/system/judge-nodes/:id/test', async ({ request, params }) => guarded(async () => {
    userFromToken(request.headers.get('Authorization'));
    return ok({ ok: true, latencyMs: 12, health: { status: 'ok', version: '1.0.0', running: 2, queued: 1, concurrency: 4 } });
  })),

  // 邮件测试发送
  http.post('/api/system/mail/test', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    rules.systemData(user);
    return ok({ ok: true, message: '发送成功（mock 环境不真实发信）' });
  })),

  // 危险操作（需二次确认）
  http.post('/api/system/queue/clear', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    rules.clearJudgeQueue(user);
    return ok({ cleared: 0 });
  })),

  http.post('/api/system/rating/reset', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    rules.resetRatings(user);
    return ok({ affected: db.users.filter((item) => item.role === 'user').length });
  })),

  // 审计日志 / 配置历史
  http.get('/api/system/audit-logs', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    rules.systemData(user);
    const url = new URL(request.url);
    const action = url.searchParams.get('action');
    const pageNo = Number(url.searchParams.get('pageNo') ?? '1');
    const pageSize = Number(url.searchParams.get('pageSize') ?? '10');
    const filtered = action ? db.auditLogs.filter((item) => item.action === action) : db.auditLogs;
    return ok({ list: filtered.slice((pageNo - 1) * pageSize, pageNo * pageSize), total: filtered.length, pageNo, pageSize });
  })),
];
