import { http } from 'msw';
import { rules, userFromToken } from '../db';
import { guarded, ok } from '../respond';

export const courseHandlers = [
  http.get('/api/courses/my', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.listCourses(user, 'my'));
  })),

  http.get('/api/courses', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const url = new URL(request.url);
    const scope = url.searchParams.get('scope') === 'all' ? 'all' : 'my';
    return ok(rules.listCourses(user, scope));
  })),

  http.post('/api/courses', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json();
    return ok(rules.createCourse(user, payload as never), { status: 201 });
  })),

  http.patch('/api/courses/:id', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json();
    return ok(rules.updateCourse(user, params.id as string, payload as never));
  })),

  http.get('/api/courses/:id/analytics', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const course = rules.listCourses(user, 'all').find((item) => item.id === params.id) ?? null;
    return ok(course);
  })),

  http.get('/api/courses/:courseId/students', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.listUsers(user, 'course', params.courseId as string));
  })),

  http.post('/api/courses/:courseId/students/import', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = (await request.json()) as { names: string[] };
    return ok(rules.importStudents(user, params.courseId as string, payload.names ?? []), { status: 201 });
  })),

  http.post('/api/courses/:courseId/students/:studentId/reset-password', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.resetStudentPassword(user, params.courseId as string, params.studentId as string));
  })),

  http.delete('/api/courses/:courseId/students/:studentId', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.removeCourseStudent(user, params.courseId as string, params.studentId as string));
  })),

  http.get('/api/courses/:id', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const course = rules.getCourse(params.id as string);
    if (!course) return ok(null);
    return ok(course);
  })),

  http.get('/api/announcements', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const url = new URL(request.url);
    const courseId = url.searchParams.get('courseId') ?? undefined;
    return ok(rules.listAnnouncements(courseId));
  })),
];
