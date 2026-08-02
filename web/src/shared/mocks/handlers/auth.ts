import { http, HttpResponse } from 'msw';
import { db, issueToken, userFromToken } from '../db';
import { guarded, ok } from '../respond';

// mock 环境固定演示密码，仅用于本地联调；真实后端会校验密码哈希 / SSO。
// 与 dev 后端 DevDataInitializer 保持一致，避免切换 mock/真实接口时登录凭据不同。
const DEMO_PASSWORD = 'admin123';
const LEGACY_DEMO_PASSWORD = 'demo1234';

export const authHandlers = [
  http.post('/api/auth/login', async ({ request }) => guarded(async () => {
    const body = (await request.json()) as { username?: string; password?: string };
    const account = body.username?.trim();
    const user = db.users.find((item) =>
      item.username === account ||
      item.email === account ||
      (account === 'super' && item.id === 'u-super')
    );
    if (!user || (body.password !== DEMO_PASSWORD && body.password !== LEGACY_DEMO_PASSWORD)) {
      return HttpResponse.json({ error: { code: 'INVALID_CREDENTIALS', message: '账号或密码错误' } }, { status: 401 });
    }
    return ok({ user, token: issueToken(user) });
  })),

  http.post('/api/auth/logout', async ({ request }) => guarded(async () => {
    // 无状态 mock：只要 token 校验通过即视为登出成功，真正的失效交给前端清除本地 token。
    userFromToken(request.headers.get('Authorization'));
    return ok(true);
  })),

  http.get('/api/auth/me', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(user);
  })),
];
