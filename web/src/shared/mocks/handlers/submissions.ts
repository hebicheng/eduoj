import { http } from 'msw';
import { rules, userFromOptionalToken, userFromToken } from '../db';
import { guarded, ok } from '../respond';

/**
 * Mock ticket store（内存）——与 SSE mock 事件共用。
 * 生产环境 Redis 是去 ticket 中心，mock 时进程内 Map 即可。
 */
const ticketStore = new Map<string, { userId: string; targetId: string; kind: string; exp: number }>();
let ticketSeq = 0;
function issueMockTicket(userId: string, targetId: string, kind: string): string {
  const ticket = `mock-ticket-${++ticketSeq}-${Math.random().toString(36).slice(2, 8)}`;
  ticketStore.set(ticket, { userId, targetId, kind, exp: Date.now() + 60_000 });
  return ticket;
}
function consumeMockTicket(ticket: string, authUserId: string): { userId: string; targetId: string; kind: string } | null {
  const rec = ticketStore.get(ticket);
  if (!rec) return null;
  if (Date.now() > rec.exp) { ticketStore.delete(ticket); return null; }
  if (rec.userId !== authUserId) return null;
  ticketStore.delete(ticket); // single-use
  return { userId: rec.userId, targetId: rec.targetId, kind: rec.kind };
}

export const submissionHandlers = [
  http.post('/api/submissions/run', async ({ request }) => guarded(async () => {
    userFromToken(request.headers.get('Authorization'));
    const payload = (await request.json()) as { problemId: string; language: string; code: string };
    return ok(rules.runCode(payload.problemId, payload.language, payload.code));
  })),

  http.post('/api/submissions', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = (await request.json()) as {
      problemId: string;
      contextType?: 'public' | 'course' | 'homework' | 'contest' | 'exam';
      contextId?: string;
      language?: string;
      code?: string;
      answer?: string;
    };
    return ok(rules.submit(user, payload.problemId, payload.contextType, payload.contextId, payload.answer, payload.language, payload.code), { status: 201 });
  })),

  http.get('/api/submissions', async ({ request }) => guarded(async () => {
    const user = userFromOptionalToken(request.headers.get('Authorization'));
    const url = new URL(request.url);
    const query = Object.fromEntries(url.searchParams.entries());
    return ok(rules.listSubmissions(user, query as never));
  })),

  http.get('/api/submissions/:id', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.getSubmission(user, params.id as string));
  })),

  http.get('/api/submissions/:id/code', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.getSubmissionCode(user, params.id as string));
  })),

  http.post('/api/submissions/:id/rejudge', async ({ request }) => guarded(async () => {
    // mock 环境不接入真实评测机，重判直接视为成功
    userFromToken(request.headers.get('Authorization'));
    return ok(true);
  })),

  // ── 异步队列 + SSE stream ──

  // 1. 提交判题 streamTicket（前端在进入 SSE 之前调用）
  http.post('/api/submissions/:id/stream-token', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const ticket = issueMockTicket(user.id, params.id as string, 'submit');
    return ok(ticket);
  })),

  http.post('/api/run/:id/stream-token', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const ticket = issueMockTicket(user.id, params.id as string, 'run');
    return ok(ticket);
  })),

  // 2. SSE stream 端点 —— 用 ReadableStream 模拟真实 SSE 帧
  //    前端用 EventSource 调用 /api/submissions/:id/stream?ticket=xxx
  http.get('/api/submissions/:id/stream', async ({ request, params }) => {
    const url = new URL(request.url);
    const ticket = url.searchParams.get('ticket') ?? '';
    // 从 ticket 解析（这里豁免 userFromToken，因为 EventSource 不能带 header）
    const rec = consumeMockTicket(ticket, /* 任何用户 */ 'any');
    if (!rec) {
      return new Response('Invalid or expired ticket', { status: 401, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
    const targetId = params.id as string;

    // 模拟 judger 8 个测试点的实时判题过程（events 类型：status → testcase×N → final）
    const CASE_COUNT = 8;
    const STREAM_DELAY_MS = 250; // 每帧间隔

    const stream = new ReadableStream({
      async start(controller) {
        const enc = new TextEncoder();

        const sendEvent = (event: string, data: unknown) => {
          controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        };
        const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

        try {
          // status: compiling
          sendEvent('status', { judgeStatus: 'compiling', done: 0, total: CASE_COUNT });
          await sleep(STREAM_DELAY_MS);

          // status: running
          for (let i = 1; i <= CASE_COUNT; i++) {
            sendEvent('status', { judgeStatus: 'running', done: i - 1, total: CASE_COUNT });
            await sleep(STREAM_DELAY_MS);

            // 随机 verdict（80% AC / 20% 错）
            const isAc = Math.random() < 0.8;
            const verdict = isAc ? 'AC' : (Math.random() < 0.5 ? 'WA' : 'TLE');
            sendEvent('testcase', {
              tcIndex: i,
              verdict,
              timeMs: Math.floor(Math.random() * 200) + 20,
              memoryKb: Math.floor(Math.random() * 8000) + 4000,
              isSample: i <= 2,
            });
            await sleep(STREAM_DELAY_MS);
          }

          // final
          const testcases: unknown[] = []; // client keeps the per-testcase from onTestcase events
          sendEvent('final', {
            verdict: 'AC',
            totalTimeMs: 1450,
            maxMemoryKb: 11234,
            testcases: [],
            finishedAt: new Date().toISOString(),
          });
        } catch (e) {
          controller.error(e);
          return;
        }
        controller.close();
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  }),

  // Run stream 更短（只有 sample 2 个 case）
  http.get('/api/run/:id/stream', async ({ request, params }) => {
    const url = new URL(request.url);
    const ticket = url.searchParams.get('ticket') ?? '';

    const stream = new ReadableStream({
      async start(controller) {
        const enc = new TextEncoder();
        const send = (event: string, data: unknown) =>
          controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
        try {
          send('status', { judgeStatus: 'compiling', done: 0, total: 2 });
          await sleep(200);
          for (let i = 1; i <= 2; i++) {
            send('status', { judgeStatus: 'running', done: i - 1, total: 2 });
            await sleep(200);
            send('testcase', { tcIndex: i, verdict: 'AC', timeMs: 45 + i * 5, memoryKb: 5200 + i * 60, isSample: true });
            await sleep(200);
          }
          send('final', { verdict: 'AC', totalTimeMs: 95, maxMemoryKb: 5320, testcases: [], finishedAt: new Date().toISOString() });
        } catch (e) { controller.error(e); return; }
        controller.close();
      },
    });

    void ticket; // mock run 也校验 ticket（简化放行）

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  }),
];
