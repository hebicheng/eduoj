import { http } from 'msw';
import { rules, userFromToken } from '../db';
import { guarded, ok } from '../respond';

export const userHandlers = [
  http.get('/api/users', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.listUsers(user, 'all'));
  })),

  http.post('/api/users', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json();
    return ok(rules.createUser(user, payload as never), { status: 201 });
  })),

  http.patch('/api/users/:id', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json();
    return ok(rules.updateUser(user, params.id as string, payload as never));
  })),

  http.post('/api/users/:id/disable', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = (await request.json().catch(() => ({}))) as { disabled?: boolean };
    return ok(rules.disableUser(user, params.id as string, payload.disabled ?? true));
  })),

  http.post('/api/users/import', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = (await request.json()) as { users?: Array<Record<string, unknown>>; names?: string[] };
    const rows = payload.users?.length
      ? payload.users
      : (payload.names ?? []).map((name) => ({ realName: name }));
    const created = rows.map((item) => rules.createUser(user, item as never));
    return ok({ success: created, failures: [] }, { status: 201 });
  })),

  http.post('/api/users/:id/roles', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = (await request.json()) as { role: 'user' | 'teacher' | 'admin' | 'super' };
    return ok(rules.assignRole(user, params.id as string, payload.role));
  })),
];
