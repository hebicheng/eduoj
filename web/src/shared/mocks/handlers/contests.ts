import { http } from 'msw';
import type { Difficulty, ProblemType } from '../../types';
import { db, rules, userFromOptionalToken, userFromToken } from '../db';
import { guarded, ok } from '../respond';

/** 发气球演示内存态：key = `${contestId}:${userId}:${label}` → confirmed */
const balloonDeliveries = new Map<string, boolean>();
/** 气球配置演示内存态（独立接口 balloon-config） */
const balloonConfigStore = new Map<string, { colors: Record<string, string>; showOnBoard: boolean }>();

export const contestHandlers = [
  http.get('/api/contests', async ({ request }) => guarded(async () => {
    const user = userFromOptionalToken(request.headers.get('Authorization'));
    const url = new URL(request.url);
    const owner = url.searchParams.get('owner');
    const status = url.searchParams.get('status');
    const participated = url.searchParams.get('participated');
    const keyword = url.searchParams.get('keyword');
    const format = url.searchParams.get('format');
    const pageNo = Math.max(1, Number(url.searchParams.get('pageNo') ?? '1') || 1);
    const pageSize = Math.min(200, Number(url.searchParams.get('pageSize') ?? '20') || 20);

    // 与真实服务端 ContestService.list 保持同一语义（docs/19）：owner/status/participated/keyword/format + 分页
    let list = rules.listContests(user, owner === 'mine' ? 'mine' : undefined);
    if (participated === 'true') {
      if (!user) return ok({ items: [], total: 0, pageNo, pageSize });
      list = list.filter((c) => c.access?.hasEntered);
    }
    if (status === 'all' || !status) {
      list = list.filter((c) => c.status !== 'archived');
    } else {
      list = list.filter((c) => c.status === status);
    }
    if (keyword) {
      const kw = keyword.trim().toLowerCase();
      list = list.filter((c) => c.title.toLowerCase().includes(kw));
    }
    if (format) {
      const fmt = format.trim().toUpperCase();
      list = list.filter((c) => c.format?.toUpperCase() === fmt);
    }
    const total = list.length;
    const items = list.slice((pageNo - 1) * pageSize, pageNo * pageSize);
    return ok({ items, total, pageNo, pageSize });
  })),

  http.get('/api/contests/:id', async ({ request, params }) => guarded(async () => {
    userFromOptionalToken(request.headers.get('Authorization'));
    return ok(rules.getContest(params.id as string));
  })),

  http.post('/api/contests', async ({ request }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json();
    return ok(rules.createContest(user, payload as never), { status: 201 });
  })),

  http.patch('/api/contests/:id', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json();
    return ok(rules.updateContest(user, params.id as string, payload as never));
  })),

  http.delete('/api/contests/:id', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.deleteContest(user, params.id as string));
  })),

  // v2 移除 publish(创建即 waiting,无需发布)
  // publishContest handler 已删除

  http.post('/api/contests/:id/archive', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.archiveContest(user, params.id as string));
  })),

  // v2 移除 register/unregister(无报名机制)
  // registerContest handler 已删除

  http.post('/api/contests/:id/enter', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    // 免报名:进入即参赛,返回最新 contest
    return ok(rules.getContest(params.id as string));
  })),

  http.post('/api/contests/:id/virtual', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    // v2: 虚拟参赛单独处理(待后端实现)
    return ok(rules.getContest(params.id as string));
  })),

  http.get('/api/contests/:id/standings', async ({ request, params }) => guarded(async () => {
    // v2: 返回完整 board 结构(不再返回 registeredUserIds)
    const user = userFromOptionalToken(request.headers.get('Authorization'));
    const contestId = String(params.id ?? ''); // docs/19: MSW params 为 string|string[]|undefined，需显式转字符串
    const contest = rules.listContests(user).find((item) => item.id === contestId);
    if (!contest) return ok({ frozen: false, rows: [] });
    // 从提交记录构建榜单(简化版,后端真实实现会走物化表)
    const contestSubs = rules.listSubmissions(user, { contextType: 'contest', contextId: contestId });
    const rows = buildMockStandings(contest, contestSubs);
    return ok({
      frozen: Boolean(contest.frozen),
      updatedAt: new Date().toISOString(),
      format: contest.format,
      rows,
      problemStats: contest.problems.map((p) => ({
        label: p.label,
        solvedCount: rows.filter((r) => (r.cells as any)?.[p.label]?.state === 'ac').length,
        firstBlood: null,
      })),
    });
  })),

  // v2: 榜单 stream-token 端点(后端已实现 SSE,前端暂不调用但保留端点)
  http.post('/api/contests/:id/standings/stream-token', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok({ ticket: 'mock-ticket', streamEndpoint: `/api/contests/${params.id}/standings/stream` });
  })),

  http.post('/api/contests/:id/freeze', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.updateContest(user, params.id as string, { frozen: true }));
  })),

  http.post('/api/contests/:id/unfreeze', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.updateContest(user, params.id as string, { frozen: false }));
  })),

  http.post('/api/contests/:id/export', async ({ request, params }) => guarded(async () => {
    userFromToken(request.headers.get('Authorization'));
    return ok({ exportedAt: new Date().toISOString(), contestId: params.id });
  })),

  http.post('/api/contests/:id/problems/import-from-asset', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json() as { assetProblemId: string; label?: string; aliasTitle?: string; score?: number; weight?: number };
    return ok(rules.importContestProblemFromAsset(user, params.id as string, payload.assetProblemId, payload));
  })),

  http.post('/api/contests/:id/problems', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json() as { title: string; type?: ProblemType; difficulty?: Difficulty; label?: string; aliasTitle?: string; score?: number; weight?: number };
    return ok(rules.createContestProblemEntry(user, params.id as string, payload));
  })),

  http.patch('/api/contests/:id/problems/:problemId', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    const payload = await request.json() as { label?: string; aliasTitle?: string; score?: number; weight?: number };
    return ok(rules.updateContestProblemEntry(user, params.id as string, params.problemId as string, payload));
  })),

  http.delete('/api/contests/:id/problems/:problemId', async ({ request, params }) => guarded(async () => {
    const user = userFromToken(request.headers.get('Authorization'));
    return ok(rules.removeContestProblemEntry(user, params.id as string, params.problemId as string));
  })),

  // ── ACM 发气球（演示：仅 ct-week7 生成首次 AC；确认状态为内存态） ──
  http.get('/api/contests/:id/balloons', async ({ request, params }) => guarded(async () => {
    const user = userFromOptionalToken(request.headers.get('Authorization'));
    const contestId = String(params.id ?? '');
    const contest = rules.listContests(user).find((item) => item.id === contestId);
    if (!contest || contest.format !== 'ACM') return ok([]);
    const labels = Object.fromEntries(contest.problems.map((p: any) => [p.problemId, p.label]));
    const colors = balloonConfigStore.get(contestId)?.colors ?? {};
    // 演示首次 AC：每人每题只出现一次（按提交时间），含一次重复 AC 验证去重
    const demo: Array<{ userId: string; problemId: string; minutes: number }> = [
      { userId: 'u-stu', problemId: 'P1001', minutes: 5 },
      { userId: 'u-stu2', problemId: 'P1001', minutes: 8 },
      { userId: 'u-stu', problemId: 'P1427', minutes: 21 },
      { userId: 'u-stu2', problemId: 'P1208', minutes: 15 },
      { userId: 'u-stu3', problemId: 'P1208', minutes: 40 },
      { userId: 'u-stu', problemId: 'P1001', minutes: 30 }, // 重复 AC，应被去重
      { userId: 'u-stu3', problemId: 'P1502', minutes: 50 },
    ];
    // 一血：每 label 最早提交
    const firstByLabel = new Map<string, string>();
    for (const item of demo) {
      const label = labels[item.problemId];
      if (!label) continue;
      if (!firstByLabel.has(label)) firstByLabel.set(label, item.userId);
    }
    const startMs = new Date(contest.startAt).getTime();
    return ok(demo
      .filter((item, index, all) => all.findIndex((x) => x.userId === item.userId && x.problemId === item.problemId) === index)
      .map((item) => {
        const label = labels[item.problemId];
        const u = db.users.find((x) => x.id === item.userId);
        const key = `${contestId}:${item.userId}:${label}`;
        return {
          id: encodeURIComponent(key),
          userId: item.userId,
          username: u?.username ?? item.userId,
          realName: u?.realName ?? null,
          problemId: item.problemId,
          problemLabel: label,
          color: colors[label] ?? null,
          firstBlood: firstByLabel.get(label) === item.userId,
          confirmed: balloonDeliveries.get(key) ?? false,
          submittedAt: new Date(startMs + item.minutes * 60_000).toISOString(),
        };
      })
      .sort((a, b) => new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime()));
  })),

  http.post('/api/contests/:id/balloons/:deliveryId/confirm', async ({ request, params }) => guarded(async () => {
    userFromToken(request.headers.get('Authorization'));
    balloonDeliveries.set(decodeURIComponent(params.deliveryId as string), true);
    return ok(true);
  })),

  http.post('/api/contests/:id/balloons/:deliveryId/unconfirm', async ({ request, params }) => guarded(async () => {
    userFromToken(request.headers.get('Authorization'));
    balloonDeliveries.set(decodeURIComponent(params.deliveryId as string), false);
    return ok(true);
  })),

  // ── 气球配置独立接口（与榜单/题目接口解耦；读开放、写仅管理） ──
  http.get('/api/contests/:id/balloon-config', async ({ request, params }) => guarded(async () => {
    const user = userFromOptionalToken(request.headers.get('Authorization'));
    const contestId = String(params.id ?? '');
    const contest = rules.listContests(user).find((item) => item.id === contestId);
    if (!contest) return ok({ colors: {}, showOnBoard: true });
    const stored = balloonConfigStore.get(contestId);
    return ok(stored ?? { colors: {}, showOnBoard: true });
  })),

  http.patch('/api/contests/:id/balloon-config', async ({ request, params }) => guarded(async () => {
    userFromToken(request.headers.get('Authorization'));
    const contestId = String(params.id ?? '');
    const body = (await request.json()) as { colors?: Record<string, string>; showOnBoard?: boolean };
    const prev = balloonConfigStore.get(contestId) ?? { colors: {}, showOnBoard: true };
    const next = {
      colors: body.colors ?? prev.colors,
      showOnBoard: body.showOnBoard ?? prev.showOnBoard,
    };
    balloonConfigStore.set(contestId, next);
    return ok(next);
  })),
];

// ── 榜单构建 helper(简化 mock,后端真实实现走物化表) ──
function buildMockStandings(contest: any, subs: import('../../types').Submission[]): import('../../types').ContestStandingRow[] {
  const isAcm = contest.format === 'ACM';
  const byUser = new Map<string, import('../../types').Submission[]>();
  for (const s of subs) {
    const list = byUser.get(s.userId) ?? [];
    list.push(s);
    byUser.set(s.userId, list);
  }
  const rows: import('../../types').ContestStandingRow[] = [];
  for (const [userId, userSubs] of byUser.entries()) {
    const cells: Record<string, any> = {};
    let solved = 0;
    let penalty = 0;
    let totalScore = 0;
    const startMs = new Date(contest.startAt).getTime();
    for (const prob of contest.problems) {
      const probSubs = userSubs
        .filter((s) => s.problemId === prob.problemId)
        .sort((a, b) => new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime());
      if (!probSubs.length) { cells[prob.label] = { state: 'empty' }; continue; }
      if (isAcm) {
        const ac = probSubs.find((s) => s.verdict === 'AC');
        if (ac) {
          const wrong = probSubs.filter((s) => s.verdict !== 'AC' && s !== ac).length;
          const timeMin = Math.floor((new Date(ac.submittedAt).getTime() - startMs) / 60000);
          cells[prob.label] = { state: 'ac', time: timeMin, wrong, first: false };
          solved += 1;
          penalty += timeMin + wrong * (contest.competitive?.penaltyMinutes ?? 20);
        } else {
          const tries = probSubs.filter((s) => s.verdict !== 'CE').length;
          cells[prob.label] = { state: 'wa', tries };
        }
      } else {
        const best = probSubs.reduce((max, s) => Math.max(max, s.score ?? 0), 0);
        const bestSub = probSubs.find((s) => (s.score ?? 0) === best);
        cells[prob.label] = { state: 'score', score: best, countedSubmissionId: bestSub?.id ?? '' };
        totalScore += Math.round((best * (prob.weight ?? 100)) / 100);
      }
    }
    rows.push({ userId, solved, penalty, totalScore, cells, virtual: false });
  }
  rows.sort((a, b) => {
    // docs/19: mock 字段可能缺失，兜底 0 避免 undefined 运算
    const as = a.solved ?? 0, bs = b.solved ?? 0, ap = a.penalty ?? 0, bp = b.penalty ?? 0;
    const ats = a.totalScore ?? 0, bts = b.totalScore ?? 0;
    if (isAcm) return bs - as || ap - bp;
    return bts - ats || ap - bp;
  });
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

