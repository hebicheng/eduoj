import { http } from 'msw';
import { rules, userFromToken } from '../db';
import { guarded, ok } from '../respond';

export const homeworkHandlers = [
  http.get('/api/homeworks/my', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.listHomeworks(user, 'my'));
  })),

  http.get('/api/homeworks', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const url = new URL(request.url);
    const scope = url.searchParams.get('scope') === 'teaching' ? 'teaching' : 'my';
    return ok(rules.listHomeworks(user, scope));
  })),

  http.post('/api/courses/:courseId/homeworks', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = (await request.json()) as Record<string, unknown>;
    return ok(rules.createHomework(user, { ...payload, courseId: params.courseId as string }), { status: 201 });
  })),

  http.patch('/api/homeworks/:id', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json();
    return ok(rules.updateHomework(user, params.id as string, payload as never));
  })),

  http.post('/api/homeworks/:id/publish', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.publishHomework(user, params.id as string));
  })),

  http.post('/api/homeworks/:id/submit', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = (await request.json()) as { problemId: string };
    return ok(rules.submit(user, payload.problemId, 'homework', params.id as string), { status: 201 });
  })),

  http.post('/api/homeworks/:id/problems', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = (await request.json()) as { problemId: string; score?: number; label?: string };
    return ok(rules.addHomeworkProblem(user, params.id as string, payload.problemId, payload.score, payload.label));
  })),

  http.delete('/api/homeworks/:id/problems/:problemId', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.removeHomeworkProblem(user, params.id as string, params.problemId as string));
  })),

  http.get('/api/homeworks/:id/grades', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.listSubmissions(user, { contextType: 'homework', contextId: params.id as string }));
  })),

  http.patch('/api/homeworks/:id/grades/:studentId', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = (await request.json()) as { scores: Record<string, number> };
    return ok(rules.gradeStudent(user, params.id as string, params.studentId as string, payload.scores ?? {}));
  })),

  http.post('/api/homeworks/:id/export', async ({ request, params }) => guarded(async () => {
    userFromToken(request.headers.get('Authorization'));
    return ok({ exportedAt: new Date().toISOString(), homeworkId: params.id });
  })),

  http.post('/api/homeworks/:id/plagiarism/run', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.runPlagiarism(user, params.id as string));
  })),

  http.post('/api/plagiarism/:id/resolve', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = (await request.json()) as { pairId: string; action: 'false_positive' | 'violation' };
    return ok(rules.resolvePlagiarism(user, params.id as string, payload.pairId, payload.action));
  })),
];
