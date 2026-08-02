import { http } from 'msw';
import { db, rules, userFromToken } from '../db';
import { guarded, ok } from '../respond';

export const systemHandlers = [
  http.get('/api/system/config', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.systemData(user));
  })),

  http.patch('/api/system/config', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json();
    return ok(rules.saveSystemConfig(user, payload as never));
  })),

  http.get('/api/judge/nodes', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.systemData(user).judgeNodes);
  })),

  http.patch('/api/judge/nodes/:id', async ({ request, params }) => guarded(async () => {
    userFromToken(request.headers.get('Authorization'));
    return ok({ id: params.id, updatedAt: new Date().toISOString() });
  })),

  http.post('/api/judge/queue/clear', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.clearJudgeQueue(user));
  })),

  http.get('/api/audit-logs', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    rules.systemData(user);
    return ok(db.auditLogs);
  })),

  http.post('/api/backups', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.createBackup(user), { status: 201 });
  })),

  http.post('/api/backups/:id/restore', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.restoreBackup(user, params.id as string));
  })),

  http.post('/api/ratings/reset', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.resetRatings(user));
  })),

  // 规格书未定义，按现有仪表盘行为补充的扩展接口
  http.get('/api/dashboard', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.dashboard(user));
  })),
];
