import { http } from 'msw';
import { rules, userFromOptionalToken, userFromToken } from '../db';
import { guarded, ok } from '../respond';

export const problemHandlers = [
  http.get('/api/problems', async ({ request }) => guarded(async () => {
    const user = userFromOptionalToken(request.headers.get('Authorization'));
    const url = new URL(request.url);
    const query = Object.fromEntries(url.searchParams.entries());
    const result = rules.listProblems(user, query);
    return ok(result.items, { page: result.page, meta: result.meta });
  })),

  http.get('/api/problems/my-progress', async ({ request }) => guarded(async () => {
    const user = userFromOptionalToken(request.headers.get('Authorization'));
    return ok(rules.getProblemBankProgress(user.id === '__guest__' ? null : user));
  })),

  http.get('/api/problems/random', async ({ request }) => guarded(async () => {
    const user = userFromOptionalToken(request.headers.get('Authorization'));
    const list = rules.listProblems(user).items;
    const problem = list[Math.floor(Math.random() * list.length)] ?? null;
    return ok(problem);
  })),

  http.get('/api/problems/:id', async ({ request, params }) => guarded(async () => {
    const user = userFromOptionalToken(request.headers.get('Authorization'));
    return ok(rules.getProblem(params.id as string, user.id === '__guest__' ? null : user));
  })),

  http.post('/api/problems', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json();
    return ok(rules.createProblem(user, payload as never), { status: 201 });
  })),

  http.patch('/api/problems/:id', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json();
    return ok(rules.updateProblem(user, params.id as string, payload as never));
  })),

  http.delete('/api/problems/:id', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.deleteProblem(user, params.id as string));
  })),

  http.post('/api/problems/:id/publish', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.publishProblem(user, params.id as string));
  })),

  http.post('/api/problems/:id/retire', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.retireProblem(user, params.id as string));
  })),

  http.post('/api/problems/:id/submit-review', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.submitProblemForReview(user, params.id as string));
  })),

  http.post('/api/problems/import', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json();
    return ok(rules.importProblems(user, payload as never), { status: 201 });
  })),

  http.post('/api/problems/:id/review/pass', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.reviewProblem(user, params.id as string, true));
  })),

  http.post('/api/problems/:id/review/reject', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.reviewProblem(user, params.id as string, false));
  })),

  http.post('/api/problems/:id/public-visibility', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json() as { publicVisible?: boolean };
    return ok(rules.setProblemPublicVisibility(user, params.id as string, Boolean(payload.publicVisible)));
  })),

  // 规格书里的测试数据上传接口：mock 环境只校验权限，不真正处理文件
  http.post('/api/problems/:id/testcases', async ({ request }) => guarded(async () => {
    userFromToken(request.headers.get('Authorization'));
    return ok(true);
  })),

  // SPJ 编译测试接口：已联调真实后端，不再 mock
];
