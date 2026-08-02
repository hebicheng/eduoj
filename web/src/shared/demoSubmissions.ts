import type { Contest, Homework, Submission, TestcaseResult, User, Verdict } from './types';

const demoCodes: Record<string, string> = {
  cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
  ios::sync_with_stdio(false);
  cin.tie(nullptr);
  int n, target;
  cin >> n >> target;
  vector<int> a(n);
  unordered_map<int, int> pos;
  for (int i = 0; i < n; i++) {
    cin >> a[i];
    if (pos.count(target - a[i])) {
      cout << pos[target - a[i]] << " " << i << "\\n";
      return 0;
    }
    pos[a[i]] = i;
  }
  return 0;
}`,
  wa: `#include <bits/stdc++.h>
using namespace std;

int main() {
  int n, target;
  cin >> n >> target;
  vector<int> a(n);
  for (int i = 0; i < n; i++) cin >> a[i];
  cout << "0 1\\n";
  return 0;
}`,
  ce: `#include <bits/stdc++.h>
using namespace std;

int main() {
  vector<int> a = {1, 2, 3}
  cout << a.size() << "\\n";
}`,
  py: `n, target = map(int, input().split())
nums = list(map(int, input().split()))
seen = {}
for i, x in enumerate(nums):
    if target - x in seen:
        print(seen[target - x], i)
        break
    seen[x] = i`,
};

function isoMinutesAgo(minutes: number) {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function cases(verdict: Verdict): TestcaseResult[] {
  if (verdict === 'CE') return [];
  if (verdict === 'PENDING') {
    return Array.from({ length: 6 }, (_, index) => ({
      tcIndex: index + 1,
      verdict: index < 2 ? 'AC' : 'PENDING',
      score: index < 2 ? 16 : 0,
      timeMs: index < 2 ? 18 + index * 4 : 0,
      memoryKb: index < 2 ? 8192 + index * 512 : 0,
      isSample: index < 2,
      input: index === 0 ? '4 9\n2 7 11 15' : undefined,
      expected: index === 0 ? '0 1' : undefined,
      output: index === 0 ? '0 1' : undefined,
    }));
  }
  if (verdict === 'AC') {
    return Array.from({ length: 6 }, (_, index) => ({
      tcIndex: index + 1,
      verdict: 'AC',
      score: index < 5 ? 16 : 20,
      timeMs: 14 + index * 5,
      memoryKb: 7600 + index * 420,
      isSample: index < 2,
      input: index === 0 ? '4 9\n2 7 11 15' : undefined,
      expected: index === 0 ? '0 1' : undefined,
      output: index === 0 ? '0 1' : undefined,
    }));
  }
  if (verdict === 'PA') {
    return ['AC', 'AC', 'WA', 'AC', 'SKIPPED', 'SKIPPED'].map((v, index) => ({
      tcIndex: index + 1,
      verdict: v,
      score: v === 'AC' ? 16 : 0,
      timeMs: v === 'SKIPPED' ? 0 : 22 + index * 7,
      memoryKb: v === 'SKIPPED' ? 0 : 8800 + index * 380,
      isSample: index < 2,
      input: index === 0 ? '5 12\n2 4 6 8 10' : undefined,
      expected: index === 0 ? '0 4' : undefined,
      output: index === 0 ? '1 3' : undefined,
      error: v === 'WA' ? '第 3 个隐藏测试点输出不匹配。' : undefined,
    }));
  }
  return ['AC', 'WA', verdict, 'SKIPPED', 'SKIPPED', 'SKIPPED'].map((v, index) => ({
    tcIndex: index + 1,
    verdict: v,
    score: v === 'AC' ? 16 : 0,
    timeMs: v === 'SKIPPED' ? 0 : 30 + index * 11,
    memoryKb: v === 'SKIPPED' ? 0 : 9000 + index * 520,
    isSample: index < 2,
    input: index === 1 ? '4 9\n2 11 7 15' : undefined,
    expected: index === 1 ? '0 2' : undefined,
    output: index === 1 ? '0 1' : undefined,
    error: v === 'TLE' ? '程序运行超过时间限制。' : undefined,
  }));
}

function makeSubmission(args: {
  id: string;
  userId: string;
  problemId: string;
  contextType: Submission['contextType'];
  contextId?: string;
  language: string;
  verdict: Verdict;
  score: number;
  timeMs?: number;
  memoryKb?: number;
  minutesAgo: number;
  code: string;
  judgeStatus?: Submission['judgeStatus'];
  compileOutput?: string;
}): Submission {
  const submittedAt = isoMinutesAgo(args.minutesAgo);
  const finished = (args.judgeStatus ?? 'finished') === 'finished' && args.verdict !== 'PENDING';
  return {
    id: args.id,
    userId: args.userId,
    problemId: args.problemId,
    contextType: args.contextType,
    contextId: args.contextId,
    language: args.language,
    codeLength: args.code.length,
    verdict: args.verdict,
    score: args.score,
    timeMs: args.timeMs,
    memoryKb: args.memoryKb,
    judgeStatus: args.judgeStatus ?? 'finished',
    compileOutput: args.compileOutput,
    code: args.code,
    compileError: args.verdict === 'CE',
    problemVersionNo: 1,
    testdataVersion: 3,
    judgeNodeId: args.verdict === 'PENDING' ? 'judge-live-02' : 'judge-demo-01',
    ip: '127.0.0.1',
    submittedAt,
    judgedAt: finished ? isoMinutesAgo(Math.max(args.minutesAgo - 1, 0)) : undefined,
    testcaseResults: cases(args.verdict),
  };
}

function problemAt(ids: string[], index: number) {
  const fallback = ['P1001', 'P1208', 'P1427', 'P1502', 'P1601', 'P1703'];
  return ids[index] ?? fallback[index] ?? fallback[0];
}

export function createDemoContestSubmissions(contest: Contest, user: User): Submission[] {
  const ids = contest.problems.map((item) => item.problemId);
  return [
    makeSubmission({ id: 'demo-ct-1007', userId: user.id, problemId: problemAt(ids, 0), contextType: 'contest', contextId: contest.id, language: 'C++17', verdict: 'AC', score: 100, timeMs: 42, memoryKb: 8840, minutesAgo: 8, code: demoCodes.cpp }),
    makeSubmission({ id: 'demo-ct-1006', userId: 'u-stu2', problemId: problemAt(ids, 1), contextType: 'contest', contextId: contest.id, language: 'Python 3.10', verdict: 'PA', score: 64, timeMs: 118, memoryKb: 13200, minutesAgo: 17, code: demoCodes.py }),
    makeSubmission({ id: 'demo-ct-1005', userId: 'u-stu3', problemId: problemAt(ids, 2), contextType: 'contest', contextId: contest.id, language: 'C++17', verdict: 'WA', score: 16, timeMs: 97, memoryKb: 9360, minutesAgo: 26, code: demoCodes.wa }),
    makeSubmission({ id: 'demo-ct-1004', userId: user.id, problemId: problemAt(ids, 3), contextType: 'contest', contextId: contest.id, language: 'C++17', verdict: 'PENDING', score: 32, timeMs: 18, memoryKb: 8700, minutesAgo: 31, code: demoCodes.cpp, judgeStatus: 'running' }),
    makeSubmission({ id: 'demo-ct-1003', userId: 'u-stu2', problemId: problemAt(ids, 4), contextType: 'contest', contextId: contest.id, language: 'C++17', verdict: 'CE', score: 0, minutesAgo: 43, code: demoCodes.ce, compileOutput: 'main.cpp:6:29: error: expected ; before cout\n    6 |   vector<int> a = {1, 2, 3}\n      |                             ^\n      |                             ;' }),
    makeSubmission({ id: 'demo-ct-1002', userId: user.id, problemId: problemAt(ids, 5), contextType: 'contest', contextId: contest.id, language: 'C++17', verdict: 'TLE', score: 16, timeMs: 1000, memoryKb: 12400, minutesAgo: 58, code: demoCodes.wa }),
  ];
}

export function createDemoHomeworkSubmissions(homework: Homework, user: User): Submission[] {
  const ids = homework.problems.map((item) => item.problemId);
  return [
    makeSubmission({ id: 'demo-hw-2006', userId: user.id, problemId: problemAt(ids, 0), contextType: 'homework', contextId: homework.id, language: 'C++17', verdict: 'AC', score: 100, timeMs: 36, memoryKb: 8040, minutesAgo: 13, code: demoCodes.cpp }),
    makeSubmission({ id: 'demo-hw-2005', userId: user.id, problemId: problemAt(ids, 1), contextType: 'homework', contextId: homework.id, language: 'Python 3.10', verdict: 'PA', score: 72, timeMs: 146, memoryKb: 17800, minutesAgo: 39, code: demoCodes.py }),
    makeSubmission({ id: 'demo-hw-2004', userId: user.id, problemId: problemAt(ids, 2), contextType: 'homework', contextId: homework.id, language: 'C++17', verdict: 'WA', score: 20, timeMs: 88, memoryKb: 9120, minutesAgo: 55, code: demoCodes.wa }),
    makeSubmission({ id: 'demo-hw-2003', userId: user.id, problemId: problemAt(ids, 0), contextType: 'homework', contextId: homework.id, language: 'C++17', verdict: 'CE', score: 0, minutesAgo: 82, code: demoCodes.ce, compileOutput: 'main.cpp:6:29: error: expected ; before cout\ncompilation terminated due to -Wfatal-errors.' }),
    makeSubmission({ id: 'demo-hw-2002', userId: user.id, problemId: problemAt(ids, 1), contextType: 'homework', contextId: homework.id, language: 'C++17', verdict: 'PENDING', score: 32, timeMs: 21, memoryKb: 8400, minutesAgo: 94, code: demoCodes.cpp, judgeStatus: 'running' }),
  ];
}
