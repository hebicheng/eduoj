import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Calendar,
  CheckCircle2,
  Copy,
  Flame,
  GraduationCap,
  History,
  LineChart,
  Medal,
  PieChart,
  Send,
  Settings2,
  Share2,
  Target,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { Chart, registerables } from 'chart.js';
import { api } from '../../shared/api';
import { Heatmap } from '../../shared/components/Heatmap';
import { SubmissionTable } from '../../shared/components/SubmissionTable';
import { Badge, Button, Card, CardHeader, EmptyState, Modal } from '../../shared/ui';
import type { Problem, RatingRecord, Submission, User, UserActivityPoint, UserStats, UserTopicMastery } from '../../shared/types';

Chart.register(...registerables);

export function ProfilePage({ user }: { user: User }) {
  const [subs, setSubs] = useState<Submission[]>([]);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [heatmapPoints, setHeatmapPoints] = useState<UserActivityPoint[]>([]);
  const [topicMastery, setTopicMastery] = useState<UserTopicMastery[]>([]);
  const [ratingRecords, setRatingRecords] = useState<RatingRecord[]>([]);
  const [editOpen, setEditOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [profile, setProfile] = useState({ realName: user.realName, email: user.email, className: user.className || user.department || '' });
  const shareLink = `${location.origin}/profile?user=${user.username}`;

  const diffChartRef = useRef<HTMLCanvasElement>(null);
  const diffChartInstance = useRef<Chart | null>(null);
  const topicChartRef = useRef<HTMLCanvasElement>(null);
  const topicChartInstance = useRef<Chart | null>(null);

  useEffect(() => {
    Promise.all([
      api.listSubmissions({ userId: user.id, pageNo: 1, pageSize: 8 }),
      api.getMyStats(),
      api.getMyActivityHeatmap(),
      api.getMyTopicMastery(),
      api.getUserRatingRecords(user.id).catch(() => []),
    ]).then(([submissionRes, statsRes, heatmapRes, topicRes, ratingRes]) => {
      setSubs(submissionRes.data ?? []);
      setStats(statsRes);
      setHeatmapPoints(heatmapRes);
      setTopicMastery(topicRes);
      setRatingRecords(Array.isArray(ratingRes) ? ratingRes : []);
    });
  }, [user.id]);

  // 难度环形图
  useEffect(() => {
    if (!diffChartRef.current) return;
    if (diffChartInstance.current) diffChartInstance.current.destroy();
    const solvedByDiff = stats?.solvedByDiff ?? { easy: 0, mid: 0, hard: 0 };
    diffChartInstance.current = new Chart(diffChartRef.current, {
      type: 'doughnut',
      data: { labels: ['简单', '中等', '困难'], datasets: [{ data: [solvedByDiff.easy, solvedByDiff.mid, solvedByDiff.hard], backgroundColor: ['#15915c', '#e8920c', '#e5484d'], borderColor: '#fff', borderWidth: 3, hoverOffset: 6 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'bottom', labels: { color: '#5a6472', font: { size: 12.5 }, padding: 14, usePointStyle: true, pointStyle: 'circle' } }, tooltip: { callbacks: { label: (c: any) => `${c.label} ${c.parsed} 道` } } } },
    });
    return () => { diffChartInstance.current?.destroy(); };
  }, [stats]);

  // 知识点雷达图
  useEffect(() => {
    if (!topicChartRef.current) return;
    if (topicChartInstance.current) topicChartInstance.current.destroy();
    const radarItems = topicMastery.slice(0, 6);
    topicChartInstance.current = new Chart(topicChartRef.current, {
      type: 'radar',
      data: { labels: radarItems.map((item) => item.tag), datasets: [{ label: '掌握度', data: radarItems.map((item) => item.mastery), borderColor: '#5a5fe0', borderWidth: 2, pointBackgroundColor: '#5a5fe0', pointRadius: 3, backgroundColor: 'rgba(90,95,224,.16)' }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c: any) => `${c.label} ${c.parsed.r}%` } } }, scales: { r: { min: 0, max: 100, grid: { color: '#eef0f3' }, angleLines: { color: '#eef0f3' }, pointLabels: { color: '#5a6472', font: { size: 12 } }, ticks: { display: false, stepSize: 25 } } } },
    });
    return () => { topicChartInstance.current?.destroy(); };
  }, [topicMastery]);

  return (
    <div className="profile-page">
      {/* Profile header */}
      <Card className="mb-16">
        <div className="phead">
          <span className="avatar xl">{user.avatarText}</span>
          <div className="phead-id">
            <div className="phead-nm">
              <h2>{profile.realName}</h2>
              <span className="tier-pill">专家 · 紫</span>
              <span className="handle">@{user.username}</span>
            </div>
            <div className="phead-sub">
              <span><GraduationCap />{profile.className}</span>
              <span className="dot-sep" />
              <span><Calendar />加入于 2023-09-12</span>
              <span className="dot-sep" />
              <span><TrendingUp />Rating <b className="rate-big tier-purple">{stats?.rating ?? user.rating}</b></span>
            </div>
          </div>
          <div className="flex gap-8">
            <Button className="btn-ghost btn-sm" icon={<Settings2 />} onClick={() => setEditOpen(true)}>编辑资料</Button>
            <Button className="btn-soft btn-sm" icon={<Share2 />} onClick={() => setShareOpen(true)}>分享</Button>
          </div>
        </div>
        <div className="kstats">
          <div className="k"><div className="v">{stats?.solvedCount ?? user.solved}</div><div className="lab"><CheckCircle2 />已通过题目</div></div>
          <div className="k"><div className="v">{stats?.contestCount ?? 0}</div><div className="lab"><Trophy />参加比赛</div></div>
          <div className="k"><div className="v">{stats?.longestStreak ?? 0}<small>天</small></div><div className="lab"><Flame />最长连续打卡</div></div>
          <div className="k"><div className="v">#{stats?.rank ?? 0}</div><div className="lab"><Medal />全校排名</div></div>
        </div>
      </Card>

      {/* Heatmap */}
      <Card className="mb-16">
        <CardHeader title={`过去一年提交 ${(stats?.yearlySubmissions ?? 0).toLocaleString()} 次`} icon={<Activity style={{ color: 'var(--brand)' }} />} action={<Badge tone="gray"><Flame style={{ color: 'var(--tle)' }} />当前连续 {stats?.currentStreak ?? 0} 天</Badge>} />
        <div className="card-bd">
          <Heatmap
            points={heatmapPoints}
            totalLabel={`活跃 ${stats?.activeDaysPastYear ?? 0} 天 · 全年提交峰值 ${stats?.peakDailySubmissionsPastYear ?? 0} 次/日`}
          />
        </div>
      </Card>

      {/* Rating */}
      <Card className="mb-16">
        <CardHeader title="Rating 走势" icon={<LineChart style={{ color: 'var(--brand)' }} />} action={<Badge tone="gray">{ratingRecords.length ? `${ratingRecords.length} 条记录` : '暂无记录'}</Badge>} />
        <div className="card-bd">
          {ratingRecords.length === 0 ? (
            <EmptyState title="暂无 Rating 历史数据" detail="rated 比赛终榜确认后会生成记录。" />
          ) : (
            <table className="table">
              <thead><tr><th>时间</th><th>比赛</th><th>名次</th><th>变化</th><th>之后</th></tr></thead>
              <tbody>
                {ratingRecords.map((rec) => (
                  <tr key={rec.id}>
                    <td className="muted t-sm">{rec.settledAt ? new Date(rec.settledAt).toLocaleString() : '-'}</td>
                    <td><a href={`/contests/${rec.contestId}`}>{rec.contestId}</a></td>
                    <td className="mono">#{rec.rankInContest ?? '-'}</td>
                    <td className="num">{rec.delta > 0 ? `+${rec.delta}` : rec.delta}</td>
                    <td className="num">{rec.after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      {/* Doughnut + Radar */}
      <div className="charts-2 mb-16">
        <Card>
          <CardHeader title="题目难度分布" icon={<PieChart style={{ color: 'var(--brand)' }} />} />
          <div className="card-bd"><div className="chart-box"><canvas ref={diffChartRef} /></div></div>
        </Card>
        <Card>
          <CardHeader title="知识点掌握" icon={<Target style={{ color: 'var(--brand)' }} />} />
          <div className="card-bd"><div className="chart-box tall"><canvas ref={topicChartRef} /></div></div>
        </Card>
      </div>

      {/* Recent submissions — 复用公共组件 */}
      <SubmissionsCard subs={subs} />

      <Modal title="编辑资料" open={editOpen} onClose={() => setEditOpen(false)} footer={<Button className="btn-primary" onClick={() => setEditOpen(false)}>保存资料</Button>}>
        <div className="grid">
          <div className="field"><label>姓名</label><input className="input" value={profile.realName} onChange={(event) => setProfile((old) => ({ ...old, realName: event.target.value }))} /></div>
          <div className="field"><label>邮箱</label><input className="input" value={profile.email} onChange={(event) => setProfile((old) => ({ ...old, email: event.target.value }))} /></div>
          <div className="field"><label>班级 / 院系</label><input className="input" value={profile.className} onChange={(event) => setProfile((old) => ({ ...old, className: event.target.value }))} /></div>
        </div>
      </Modal>
      <Modal title="分享个人主页" open={shareOpen} onClose={() => setShareOpen(false)} footer={<Button className="btn-primary" icon={<Copy />} onClick={() => setShareOpen(false)}>复制完成</Button>}>
        <p className="muted-2 mb-12">mock 环境已生成可分享链接。</p>
        <div className="copy-box">{shareLink}</div>
      </Modal>
    </div>
  );
}

/** 最近提交卡片 — 复用公共 SubmissionTable 组件（无用户列、无筛选，纯展示） */
function SubmissionsCard({ subs }: { subs: Submission[] }) {
  const problems = useMemo(() => {
    const map = new Map<string, Problem>();
    subs.forEach((s) => {
      if (!map.has(s.problemId)) {
        map.set(s.problemId, { id: s.problemId, title: s.problemTitle ?? s.problemId, difficulty: s.problemDifficulty } as Problem);
      }
    });
    return Array.from(map.values());
  }, [subs]);

  return (
    <Card>
      <CardHeader title="最近提交" icon={<History style={{ color: 'var(--brand)' }} />} />
      <SubmissionTable
        submissions={subs}
        problems={problems}
        showUser={false}
        showFilters={false}
        onRowClick={() => {}}
      />
    </Card>
  );
}
