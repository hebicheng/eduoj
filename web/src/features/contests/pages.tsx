import {
  BarChart3,
  BookmarkPlus,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  History,
  Info,
  Layers,
  ListChecks,
  Play,
  Timer,
  Trophy,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { navigate } from '../../shared/lib/router';
import type { Contest, User } from '../../shared/types';
import { Button, Modal } from '../../shared/ui';
import { contestDuration, formatContestPeriod, formatCountdown } from './utils/contest';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

function statusBadge(status: Contest['status']) {
  switch (status) {
    case 'running':
      return <span className="badge live"><Play />进行中</span>;
    case 'waiting':
      return <span className="badge upcoming"><Clock />未开始</span>;
    case 'ended':
      return <span className="badge ended"><Flag />已结束</span>;
    case 'archived':
      return <span className="badge ghost"><Flag />已归档</span>;
    default:
      return <span className="badge ghost"><Info />{status}</span>;
  }
}

const FMT_LABEL: Record<string, string> = { ACM: 'ACM', OI: 'OI' };

export function ContestsPage({ user, toast }: { user: User | null; toast: ToastFn }) {
  const [contests, setContests] = useState<Contest[]>([]);
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);

  useEffect(() => { api.listContests().then(setContests); }, [user?.id]);
  useEffect(() => { setPage(1); }, [filter]);

  const running = contests.filter((c) => c.status === 'running');
  // P1-1（docs/19）："我的" = 服务端返回的 access.hasEntered（已进入/已参赛），不再用空 Set
  const myContestIds = new Set(contests.filter((c) => c.access?.hasEntered).map((c) => c.id));
  const filtered = filter === 'all'
    ? contests
    : filter === 'mine'
      ? contests.filter((c) => myContestIds.has(c.id))
      : contests.filter((c) => c.status === filter);

  const pageSize = 6;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageItems = filtered.slice((page - 1) * pageSize, page * pageSize);

  const total = contests.length;
  const runningCount = contests.filter((c) => c.status === 'running').length;
  const waitingCount = contests.filter((c) => c.status === 'waiting').length;
  const myCount = myContestIds.size;

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>比赛</h2>
          <p>共 {total} 场比赛 · 进行中 {runningCount} · 未开始 {waitingCount} · 已参赛 {myCount} 场</p>
        </div>
        <div className="sp" />
        <div className="segmented">
          {(['all', 'running', 'waiting', 'ended', 'mine'] as const).map((key) => {
            const label = { all: '全部', running: '进行中', waiting: '未开始', ended: '已结束', mine: '我的' }[key];
            return <button key={key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>{label}</button>;
          })}
        </div>
      </div>

      {running[0] ? <ContestHero contest={running[0]} /> : null}

      <div className="sec-h mb-16">全部比赛</div>
      <div className="clist">
        {pageItems.map((contest) => (
          <ContestCard
            key={contest.id}
            contest={contest}
            fmtLabel={FMT_LABEL[contest.format] || contest.format}
            user={user}
            toast={toast}
            setContests={setContests}
          />
        ))}
      </div>

      <div className="flex items-center justify-between mt-24">
        <span className="muted t-sm">第 {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, filtered.length)} 场，共 {filtered.length} 场</span>
        <div className="flex gap-6">
          <button className="btn btn-sm btn-ghost btn-icon" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            <ChevronLeft />
          </button>
          {Array.from({ length: totalPages }, (_, i) => i + 1).map((num) => {
            if (num === 1 || num === totalPages || Math.abs(num - page) <= 1) {
              return <button key={num} className={`btn btn-sm ${num === page ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setPage(num)}>{num}</button>;
            }
            if (Math.abs(num - page) === 2) return <button key={num} className="btn btn-sm btn-ghost" disabled>…</button>;
            return null;
          })}
          <button className="btn btn-sm btn-ghost btn-icon" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
            <ChevronRight />
          </button>
        </div>
      </div>
    </div>
  );
}

function ContestHero({ contest }: { contest: Contest }) {
  // P1-2（docs/19）：倒计时每秒刷新（原只在 render 时算一次，页面停留会一直显示初始剩余时间）
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const remain = Math.max(0, new Date(contest.endAt).getTime() - now);
  const cd = formatCountdown(remain);
  return (
    <div className="hero mb-24">
      <div className="hero-in">
        <div>
          <div className="eyebrow"><Zap />正在进行</div>
          <h3>{contest.title}</h3>
          <div className="flex items-center gap-8 wrap mb-16">
            <span className="badge live onbrand">进行中</span>
            <span className="badge ghost"><Trophy />{contest.format} 赛制</span>
            <span className="badge ghost"><ListChecks />{contest.problems.length} 题</span>
          </div>
          <div className="meta-row">
            <span className="m"><Users /><b>{contest.participants}</b> 人参赛</span>
            <span className="m"><Calendar />{formatContestPeriod(contest.startAt, contest.endAt)}</span>
          </div>
        </div>
        <div className="cd-box">
          <div className="lbl"><Timer style={{ width: 13, height: 13, verticalAlign: -2 }} /> 距结束剩余</div>
          <div className="cd mono">{cd}</div>
          <a href={`/contests/${contest.id}`} className="btn btn-lg btn-enter"><Play />进入比赛</a>
        </div>
      </div>
    </div>
  );
}

function ContestCard({ contest, fmtLabel, user, toast, setContests }: { contest: Contest; fmtLabel: string; user: User | null; toast: ToastFn; setContests: (fn: (items: Contest[]) => Contest[]) => void }) {
  const [pwdOpen, setPwdOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  // v2: 无报名,进入即参赛
  const needsPassword = contest.visibility === 'password' || Boolean(contest.hasPassword);

  const applyContest = (saved: Contest) => {
    setContests((items) => items.map((c) => (c.id === contest.id ? saved : c)));
  };

  const runEnter = async (pwd?: string) => {
    if (!user) {
      navigate('/login');
      return;
    }
    setBusy(true);
    try {
      const saved = await api.enterContest(contest.id, pwd ? { password: pwd } : {});
      applyContest(saved);
      toast('success', `已进入：${contest.title}`);
      setPwdOpen(false);
      setPassword('');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onEnterClick = () => {
    if (!user) {
      navigate('/login');
      return;
    }
    if (needsPassword) {
      setPwdOpen(true);
      return;
    }
    void runEnter();
  };

  return (
    <div className="card card-hover ccard">
      <div className="cc-top">
        <div className="cc-title">
          <div>
            <h4><a href={`/contests/${contest.id}`}>{contest.title}</a></h4>
            <div className="flex items-center gap-8 mt-8">
              <span className={`fmt ${contest.format.toLowerCase()}`}>{fmtLabel} 赛制</span>
              {statusBadge(contest.status)}
              <span className="badge ghost">免报名</span>
            </div>
          </div>
          <span className="cc-sp" />
        </div>
        <div className="cc-info">
          <div className="li"><Calendar />{formatContestPeriod(contest.startAt, contest.endAt)} <span className="muted">· {contestDuration(contest.startAt, contest.endAt)}</span></div>
          <div className="li"><ListChecks /><b>{contest.problems.length}</b> 道题目<span className="dot-sep" /><Users style={{ marginLeft: 0 }} /><b>{contest.participants}</b> 人参赛</div>
        </div>
      </div>
      <div className="cc-foot">
        {/* v2: 无报名,按状态显示进入/详情 */}
        {contest.status === 'running'
          ? <a className="btn btn-sm btn-primary" href={`/contests/${contest.id}`}><Play />进入比赛</a>
          : <a className="btn btn-sm btn-ghost" href={`/contests/${contest.id}`}><Info />详情</a>}
        {contest.status === 'ended' ? <a className="btn btn-sm btn-soft" href={`/contests/${contest.id}`}><BarChart3 />查看榜单</a> : null}
        {contest.status === 'ended' && contest.allowVirtual ? <a className="btn btn-sm btn-ghost" href={`/contests/${contest.id}`}><History />虚拟参赛</a> : null}
        <span className="sp" />
        <span className="muted t-xs" style={{ cursor: 'pointer' }} onClick={() => toast('info', '已收藏比赛')}><BookmarkPlus style={{ width: 15, height: 15 }} /></span>
      </div>

      <Modal
        title="输入比赛口令"
        open={pwdOpen}
        onClose={() => { if (!busy) { setPwdOpen(false); setPassword(''); } }}
        footer={(
          <>
            <Button className="btn-ghost btn-sm" disabled={busy} onClick={() => { setPwdOpen(false); setPassword(''); }}>取消</Button>
            <Button className="btn-primary btn-sm" disabled={busy || !password.trim()} onClick={() => void runEnter(password.trim())}>{busy ? '提交中' : '确认进入'}</Button>
          </>
        )}
      >
        <p className="muted mb-12">该比赛需要口令才能进入。</p>
        <input className="input" type="password" value={password} placeholder="请输入比赛口令" onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && password.trim()) void runEnter(password.trim()); }} />
      </Modal>
    </div>
  );
}
