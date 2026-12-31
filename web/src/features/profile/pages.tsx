import { RequestFailure } from '../../shared/components/RequestFailure';
import { Skeleton } from '../../shared/ui/Skeleton';
import { AppLink } from '../../shared/ui/AppLink';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bookmark,
  Calendar,
  CheckCircle2,
  Flame,
  GraduationCap,
  History,
  LineChart,
  Loader2,
  MailCheck,
  Medal,
  PieChart,
  RefreshCw,
  Send,
  Settings2,
  Target,
  Trash2,
  TrendingUp,
  Trophy,
  Upload,
} from 'lucide-react';
import { Chart, registerables } from 'chart.js';
import { api, type UserPublicProfile } from '../../shared/api';
import { navigate } from '../../shared/lib/router';
import { passwordMatches, passwordStrengthHint, usePasswordStrength } from '../../shared/lib/passwordPolicy';
import { Heatmap } from '../../shared/components/Heatmap';
import { SubmissionDetailDrawer } from '../../shared/components/SubmissionDetailDrawer';
import { SubmissionTable } from '../../shared/components/SubmissionTable';
import { Avatar, Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, Modal, roleName, useUpload } from '../../shared/ui';
import type { Problem, RatingRecord, Role, Submission, User, UserActivityPoint, UserStats, UserTopicMastery } from '../../shared/types';

Chart.register(...registerables);

function profileErrors(results: Record<string, PromiseSettledResult<unknown>>) {
  const errors: Record<string, unknown> = {};
  for (const [name, result] of Object.entries(results)) {
    if (result.status === 'rejected') errors[name] = result.reason;
  }
  return errors;
}

export function ProfilePage({ user, toast, onUserChanged, editRequested }: { user: User; editRequested?: boolean; toast: (type: 'success' | 'error' | 'info', message: string) => void; onUserChanged?: (u: User) => void }) {
  // 查看他人：?userId= 且不同于自己 → 他人公开资料模式（无编辑/私密数据）
  const targetId = (() => {
    const t = new URLSearchParams(window.location.search).get('userId');
    return t && t !== String(user.id) ? Number(t) : null;
  })();
  const isSelf = targetId == null;
  const [publicProfile, setPublicProfile] = useState<UserPublicProfile | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [errors, setErrors] = useState<Record<string, unknown>>({});
  const retry = () => setAttempt(n => n + 1);
  const failure = (name: string) => <RequestFailure resource={name} error={errors[name]} retry={retry} />;
  const [pubLoading, setPubLoading] = useState(!isSelf);
  useEffect(() => {
    if (isSelf) return;
    let active = true;
    setPubLoading(true);
    setPublicProfile(null);
    setErrors({});
    setStats(null);
    setRatingRecords([]);
    setSubs([]);
    setHeatmapPoints(undefined);
    setTopicMastery([]);
    // 他人公开主页：资料卡 + Rating 走势 + 最近公开提交 + 公开统计（热度图/难度分布/知识点掌握，均公开口径）
    Promise.allSettled([
      api.getUserProfile(targetId as number),
      api.getUserRatingRecords(String(targetId)),
      api.listSubmissions({ userId: String(targetId), contextType: 'public', pageNo: 1, pageSize: 8 }),
      api.getUserStats(targetId as number),
      api.getUserActivityHeatmap(targetId as number),
      api.getUserTopicMastery(targetId as number),
    ]).then(([profileRes, ratingRes, submissionRes, statsRes, heatmapRes, topicRes]) => {
      if (!active) return;
      setErrors(profileErrors({ 用户主页: profileRes, 'Rating 走势': ratingRes, 最近提交: submissionRes, 题目难度分布: statsRes, 提交热力图: heatmapRes, 知识点掌握: topicRes }));
      if (profileRes.status === 'fulfilled') setPublicProfile(profileRes.value);
      if (ratingRes.status === 'fulfilled' && Array.isArray(ratingRes.value)) setRatingRecords(ratingRes.value);
      if (submissionRes.status === 'fulfilled') setSubs(submissionRes.value.data ?? []);
      if (statsRes.status === 'fulfilled') setStats(statsRes.value);
      setHeatmapPoints(heatmapRes.status === 'fulfilled' ? heatmapRes.value : null);
      if (topicRes.status === 'fulfilled') setTopicMastery(topicRes.value);
    }).finally(() => { if (active) setPubLoading(false); });
    return () => { active = false; };
  }, [isSelf, targetId, attempt]);

  const [subs, setSubs] = useState<Submission[]>([]);
  const [selectedSubmission, setSelectedSubmission] = useState<Submission | null>(null);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [heatmapPoints, setHeatmapPoints] = useState<UserActivityPoint[] | null | undefined>(undefined);
  const [topicMastery, setTopicMastery] = useState<UserTopicMastery[]>([]);
  const [ratingRecords, setRatingRecords] = useState<RatingRecord[]>([]);
  /** 最近提交表格的题目字典（从提交行自带字段回退构造） */
  const profileProblems = useMemo(() => {
    const map = new Map<string, Problem>();
    subs.forEach((s) => {
      if (!map.has(s.problemId)) {
        map.set(s.problemId, { id: s.problemId, title: s.problemTitle ?? s.problemId, difficulty: s.problemDifficulty } as Problem);
      }
    });
    return Array.from(map.values());
  }, [subs]);
  const editFromMenu = isSelf && editRequested === true;
  const [editOpen, setEditOpen] = useState(false);
  const closeEditor = () => {
    setEditOpen(false);
    if (editFromMenu) navigate('/profile', { replace: true });
  };
  const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState({
    realName: user.realName,
    email: user.email,
    className: user.className || user.department || '',
    studentNo: user.studentNo ?? '',
    avatarUrl: user.avatarUrl ?? null,
  });
  const { uploading: avatarUploading, upload: uploadAvatar } = useUpload('avatar', (msg) => toast('error', msg));
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [pwd, setPwd] = useState({ old: '', next: '', confirm: '' });
  const [pwdBusy, setPwdBusy] = useState(false);
  // 密码最小强度（平台安全配置，与后端 PasswordPolicy 一致，动态提示/校验）
  const strength = usePasswordStrength();
  // 已保存的资料快照：profile 与之比较得到 dirty；保存成功后更新
  const [savedProfile, setSavedProfile] = useState({ ...profile });
  // 编辑态 dirty：资料字段或密码输入任一变化；关闭编辑弹窗时需确认
  const profileDirty = profile.realName !== savedProfile.realName
    || profile.email !== savedProfile.email
    || profile.className !== savedProfile.className
    || profile.studentNo !== savedProfile.studentNo
    || profile.avatarUrl !== savedProfile.avatarUrl;
  const editDirty = profileDirty || Boolean(pwd.old || pwd.next || pwd.confirm);
  const [editLeaveOpen, setEditLeaveOpen] = useState(false);
  // 改邮箱邮件确认：待确认新邮箱（Redis 30min 窗口，与确认 token 同生命周期）
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  useEffect(() => {
    if (!isSelf) return;
    api.pendingEmailChange().then((r) => setPendingEmail(r.pendingEmail ?? null)).catch(() => {});
  }, [isSelf]);

  const resendEmailChange = async () => {
    if (resending || !pendingEmail) return;
    setResending(true);
    try {
      const res = await api.requestEmailChange(pendingEmail);
      if (res.sent) toast('success', '已重新发送确认邮件，请查收');
      else toast('error', '邮件服务不可用，无法发送确认邮件，请联系管理员');
    } catch (e) {
      toast('error', e instanceof Error && e.message ? e.message : '发送失败，请稍后再试');
    } finally {
      setResending(false);
    }
  };

  const changePassword = async () => {
    if (pwdBusy) return;
    if (!pwd.old || !pwd.next) { toast('error', '请填写原密码与新密码'); return; }
    if (!passwordMatches(strength, pwd.next)) { toast('error', '新密码强度不足：' + passwordStrengthHint(strength)); return; }
    if (pwd.next !== pwd.confirm) { toast('error', '两次输入的新密码不一致'); return; }
    setPwdBusy(true);
    try {
      await api.changePassword(pwd.old, pwd.next);
      setPwd({ old: '', next: '', confirm: '' });
      toast('success', '密码已修改，其他设备已退出登录');
    } catch (e) {
      toast('error', e instanceof Error && e.message ? e.message : '修改失败，请重试');
    } finally {
      setPwdBusy(false);
    }
  };

  const saveProfile = async () => {
    if (saving) return;
    setSaving(true);
    try {
      // 1. 非邮箱字段（姓名/学号/班级/头像）：如有变化立即保存
      const nonEmailChanged = profile.realName.trim() !== (savedProfile.realName ?? '')
        || (profile.studentNo.trim() || '') !== (savedProfile.studentNo ?? '')
        || (profile.className.trim() || '') !== (savedProfile.className || '')
        || (profile.avatarUrl ?? null) !== (savedProfile.avatarUrl ?? null);
      if (nonEmailChanged) {
        const updated = await api.updateMe({
          realName: profile.realName.trim(),
          studentNo: profile.studentNo.trim() || undefined,
          className: profile.className.trim() || undefined,
          // 移除头像时 avatarUrl 为 null：必须保留 null 让后端清空字段；
          // 转成 undefined 会被 JSON.stringify 丢弃，后端收不到 avatarUrl 就不会清空
          avatarUrl: profile.avatarUrl,
        });
        if (updated) onUserChanged?.(updated);
      }

      // 2. 邮箱：如有变化走邮件确认流程（独立处理，失败不影响资料保存）
      const emailChanged = profile.email.trim().toLowerCase() !== (user.email ?? '').toLowerCase();
      if (emailChanged) {
        const newEmail = profile.email.trim();
        const base = nonEmailChanged ? '资料已保存；' : '';
        try {
          const res = await api.requestEmailChange(newEmail);
          setPendingEmail(newEmail.toLowerCase());
          if (res.sent) {
            toast('success', `${base}确认邮件已发送至 ${newEmail}，请查收完成验证`);
          } else {
            toast('error', `${base}邮件服务不可用，邮箱修改待验证，请联系管理员`);
          }
        } catch (e) {
          toast('error', `${base}邮箱修改失败：${e instanceof Error && e.message ? e.message : '请稍后再试'}`);
        }
        // 邮箱保持旧值展示，避免误以为已改成功；弹窗不关闭，展示"待验证"状态
        const kept = { ...profile, email: user.email ?? '' };
        setProfile(kept);
        setSavedProfile(structuredClone(kept));
        return;
      }

      // 3. 无邮箱修改：保存完成即关闭
      setSavedProfile(structuredClone(profile));
      closeEditor();
      if (nonEmailChanged) toast('success', '资料已保存');
    } catch (e) {
      toast('error', e instanceof Error && e.message ? e.message : '保存失败，请重试');
    } finally {
      setSaving(false);
    }
  };

  const onPickAvatar = () => avatarInputRef.current?.click();
  const onAvatarFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const url = await uploadAvatar(file);
    if (url) setProfile((old) => ({ ...old, avatarUrl: url }));
  };

  const diffChartRef = useRef<HTMLCanvasElement>(null);
  const diffChartInstance = useRef<Chart | null>(null);
  const topicChartRef = useRef<HTMLCanvasElement>(null);
  const topicChartInstance = useRef<Chart | null>(null);

  useEffect(() => {
    if (!isSelf) return;
    let active = true;
    setErrors({});
    setStats(null);
    setRatingRecords([]);
    setSubs([]);
    setHeatmapPoints(undefined);
    setTopicMastery([]);
    Promise.allSettled([
      api.listSubmissions({ userId: user.id, pageNo: 1, pageSize: 8 }),
      api.getMyStats(),
      api.getMyActivityHeatmap(),
      api.getMyTopicMastery(),
      api.getUserRatingRecords(user.id),
    ]).then(([submissionRes, statsRes, heatmapRes, topicRes, ratingRes]) => {
      if (!active) return;
      setErrors(profileErrors({ 'Rating 走势': ratingRes, 最近提交: submissionRes, 题目难度分布: statsRes, 提交热力图: heatmapRes, 知识点掌握: topicRes }));
      if (submissionRes.status === 'fulfilled') setSubs(submissionRes.value.data ?? []);
      if (statsRes.status === 'fulfilled') setStats(statsRes.value);
      setHeatmapPoints(heatmapRes.status === 'fulfilled' ? heatmapRes.value : null);
      if (topicRes.status === 'fulfilled') setTopicMastery(topicRes.value);
      if (ratingRes.status === 'fulfilled' && Array.isArray(ratingRes.value)) setRatingRecords(ratingRes.value);
    });
    return () => { active = false; };
  }, [user.id, isSelf, attempt]);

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
    // 仅展示个人已覆盖（做对至少一题）的知识点；后端按全库标签聚合，solved=0 的标签不属于"掌握"
    const radarItems = topicMastery.filter((t) => (t.solved ?? 0) > 0).slice(0, 6);
    // 显示半径用 √比例：低掌握度（刚开始刷题）时点不会被挤在圆心，高掌握度仍以 100% 满格呈现；
    // tooltip 始终展示真实掌握度
    const displayScale = (v: number) => Math.round(Math.sqrt(Math.max(0, Math.min(100, v))) * 10);
    topicChartInstance.current = new Chart(topicChartRef.current, {
      type: 'radar',
      data: { labels: radarItems.map((item) => item.tag), datasets: [{ label: '掌握度', data: radarItems.map((item) => displayScale(item.mastery)), borderColor: '#5a5fe0', borderWidth: 2, pointBackgroundColor: '#5a5fe0', pointRadius: 3, backgroundColor: 'rgba(90,95,224,.16)' }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c: any) => `${c.label} 真实掌握度 ${radarItems[c.dataIndex]?.mastery ?? 0}%` } } }, scales: { r: { min: 0, max: 100, grid: { color: '#eef0f3' }, angleLines: { color: '#eef0f3' }, pointLabels: { color: '#5a6472', font: { size: 12 } }, ticks: { display: false, stepSize: 25 } } } },
    });
    return () => { topicChartInstance.current?.destroy(); };
  }, [topicMastery]);

  // 他人模式：公开资料卡 + 公开竞技数据（Rating 走势 / 最近公开提交），无编辑/私密数据
  if (!isSelf) {
    if (pubLoading && !publicProfile) return <Skeleton layout="detail" label="正在加载用户资料" />;
    if (!publicProfile) return <RequestFailure resource="用户主页" error={errors.用户主页} retry={retry} backHref="/profile" backLabel="返回个人主页" />;
    return (
      <div className="profile-page">
        <Card className="mb-16">
          <div className="phead">
            <Avatar size="xxl" name={publicProfile.realName || publicProfile.username || ''} avatarText={publicProfile.avatarText ?? undefined} avatarUrl={publicProfile.avatarUrl ?? undefined} />
            <div className="phead-id">
              <div className="phead-nm">
                <h2>{publicProfile.realName || publicProfile.username}</h2>
                <span className="handle">@{publicProfile.username}</span>
              </div>
              <div className="phead-sub">
                <span><GraduationCap />{publicProfile.className || '未设置班级'}</span>
                <span className="dot-sep" />
                <span><TrendingUp />Rating <b className="rate-big tier-purple">{publicProfile.rating ?? 0}</b></span>
              </div>
            </div>
            <Badge tone="gray">{roleName(publicProfile.role as Role)}</Badge>
          </div>
          <div className="kstats">
            <div className="k"><div className="v">{stats?.solvedCount ?? publicProfile.solved ?? 0}</div><div className="lab"><CheckCircle2 />已通过题目</div></div>
            <div className="k"><div className="v">{stats?.totalSubmissions ?? publicProfile.submissions ?? 0}</div><div className="lab"><Send />提交次数</div></div>
            <div className="k"><div className="v">{publicProfile.rating ?? 0}</div><div className="lab"><TrendingUp />Rating</div></div>
            <div className="k"><div className="v">{publicProfile.rank ? '#' + publicProfile.rank : '—'}</div><div className="lab"><Medal />学生榜排名</div></div>
          </div>
        </Card>

        {/* 提交热度图（全场景正式提交） */}
        <Card className="mb-16">
          <CardHeader title={`过去一年提交 ${stats?.yearlySubmissions?.toLocaleString() ?? '—'} 次`} icon={<Activity style={{ color: 'var(--brand)' }} />} action={<Badge tone="gray"><Flame style={{ color: 'var(--tle)' }} />当前连续 {stats?.currentStreak ?? '—'} 天</Badge>} />
          <div className="card-bd">
            {heatmapPoints === undefined ? <Skeleton layout="text" /> : heatmapPoints === null
              ? failure('提交热力图')
              : <Heatmap points={heatmapPoints}
              totalLabel={`活跃 ${stats?.activeDaysPastYear ?? '—'} 天 · 全年提交峰值 ${stats?.peakDailySubmissionsPastYear ?? '—'} 次/日`}
            />}
          </div>
        </Card>

        {/* Rating 走势（公开竞技数据） */}
        <Card className="mb-16">
          <CardHeader title="Rating 走势" icon={<LineChart style={{ color: 'var(--brand)' }} />} action={<Badge tone="gray">{'Rating 走势' in errors ? '—' : ratingRecords.length ? `${ratingRecords.length} 条记录` : '暂无记录'}</Badge>} />
          <div className="card-bd">
            {'Rating 走势' in errors ? failure('Rating 走势') : ratingRecords.length === 0 ? (
              <EmptyState title="暂无 Rating 历史数据" detail="rated 比赛终榜确认后会生成记录。" icon={<LineChart />} />
            ) : (
              <table className="table">
                <thead><tr><th>时间</th><th>比赛</th><th>名次</th><th>变化</th><th>之后</th></tr></thead>
                <tbody>
                  {ratingRecords.map((rec) => (
                    <tr key={rec.id}>
                      <td className="muted t-sm">{rec.settledAt ? new Date(rec.settledAt).toLocaleString() : '-'}</td>
                      <td><AppLink href={`/contests/${rec.contestId}`}>{rec.contestId}</AppLink></td>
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

        {/* 难度分布 + 知识点掌握（公开口径） */}
        <div className="charts-2 mb-16">
          <Card>
            <CardHeader title="题目难度分布" icon={<PieChart style={{ color: 'var(--brand)' }} />} />
            <div className="card-bd">{'题目难度分布' in errors ? failure('题目难度分布') : <div className="chart-box"><canvas ref={diffChartRef} /></div>}</div>
          </Card>
          <Card>
            <CardHeader title="知识点掌握" icon={<Target style={{ color: 'var(--brand)' }} />} action={<span className="muted t-xs">半径按√比例放大显示，悬停看真实值</span>} />
            <div className="card-bd">{'知识点掌握' in errors ? failure('知识点掌握') : <div className="chart-box tall"><canvas ref={topicChartRef} /></div>}</div>
          </Card>
        </div>

        {/* 最近公开提交（他人提交详情仅本人可见，列表展示公开刷题记录） */}
        <Card>
          <CardHeader title="最近提交" icon={<History style={{ color: 'var(--brand)' }} />} />
          {'最近提交' in errors ? failure('最近提交') : <SubmissionTable
            submissions={subs}
            problems={profileProblems}
            showUser={false}
            showFilters={false}
            onRowClick={() => {}}
            currentUser={user}
          />}
        </Card>
      </div>
    );
  }

  return (
    <div className="profile-page">
      {/* Profile header */}
      <Card className="mb-16">
        <div className="phead">
          <Avatar size="xxl" name={user.realName || user.username} avatarText={user.avatarText} avatarUrl={user.avatarUrl} />
          <div className="phead-id">
            <div className="phead-nm">
              <h2>{profile.realName || user.username}</h2>
              <span className="handle">@{user.username}</span>
            </div>
            <div className="phead-sub">
              <span><GraduationCap />{profile.className || '未设置班级'}</span>
              <span className="dot-sep" />
              <span><Calendar />加入于 {user.registeredAt ? new Date(user.registeredAt).toLocaleDateString() : '-'}</span>
              <span className="dot-sep" />
              <span><TrendingUp />Rating <b className="rate-big tier-purple">{stats?.rating ?? user.rating}</b></span>
            </div>
          </div>
          <div className="flex gap-8">
            <Button className="btn-ghost btn-sm" icon={<Bookmark />} onClick={() => navigate('/favorites')}>我的收藏</Button>
            <Button className="btn-soft btn-sm" icon={<Settings2 />} onClick={() => setEditOpen(true)}>编辑资料</Button>
            {pendingEmail && (
              <Button className="btn-ghost btn-sm ep-entry" icon={<MailCheck />} title={`待验证邮箱：${pendingEmail}`} onClick={() => setEditOpen(true)}>邮箱待验证</Button>
            )}
          </div>
        </div>
        <div className="kstats">
          <div className="k"><div className="v">{stats?.solvedCount ?? '—'}</div><div className="lab"><CheckCircle2 />已通过题目</div></div>
          <div className="k"><div className="v">{stats?.contestCount ?? '—'}</div><div className="lab"><Trophy />有提交的比赛</div></div>
          <div className="k"><div className="v">{stats?.longestStreak ?? '—'}<small>天</small></div><div className="lab"><Flame />最长连续打卡</div></div>
          <div className="k"><div className="v">{stats?.rank ? '#' + stats.rank : '—'}</div><div className="lab"><Medal />学生榜排名</div></div>
        </div>
      </Card>

      {/* Heatmap */}
      <Card className="mb-16">
        <CardHeader title={`过去一年提交 ${stats?.yearlySubmissions?.toLocaleString() ?? '—'} 次`} icon={<Activity style={{ color: 'var(--brand)' }} />} action={<Badge tone="gray"><Flame style={{ color: 'var(--tle)' }} />当前连续 {stats?.currentStreak ?? '—'} 天</Badge>} />
        <div className="card-bd">
          {heatmapPoints === undefined ? <Skeleton layout="text" /> : heatmapPoints === null
              ? failure('提交热力图')
              : <Heatmap points={heatmapPoints}
            totalLabel={`活跃 ${stats?.activeDaysPastYear ?? '—'} 天 · 全年提交峰值 ${stats?.peakDailySubmissionsPastYear ?? '—'} 次/日`}
          />}
        </div>
      </Card>

      {/* Rating */}
      <Card className="mb-16">
        <CardHeader title="Rating 走势" icon={<LineChart style={{ color: 'var(--brand)' }} />} action={<Badge tone="gray">{'Rating 走势' in errors ? '—' : ratingRecords.length ? `${ratingRecords.length} 条记录` : '暂无记录'}</Badge>} />
        <div className="card-bd">
          {'Rating 走势' in errors ? failure('Rating 走势') : ratingRecords.length === 0 ? (
            <EmptyState title="暂无 Rating 历史数据" detail="rated 比赛终榜确认后会生成记录。" icon={<LineChart />} />
          ) : (
            <table className="table">
              <thead><tr><th>时间</th><th>比赛</th><th>名次</th><th>变化</th><th>之后</th></tr></thead>
              <tbody>
                {ratingRecords.map((rec) => (
                  <tr key={rec.id}>
                    <td className="muted t-sm">{rec.settledAt ? new Date(rec.settledAt).toLocaleString() : '-'}</td>
                    <td><AppLink href={`/contests/${rec.contestId}`}>{rec.contestId}</AppLink></td>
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
          <div className="card-bd">{'题目难度分布' in errors ? failure('题目难度分布') : <div className="chart-box"><canvas ref={diffChartRef} /></div>}</div>
        </Card>
        <Card>
          <CardHeader title="知识点掌握" icon={<Target style={{ color: 'var(--brand)' }} />} action={<span className="muted t-xs">半径按√比例放大显示，悬停看真实值</span>} />
          <div className="card-bd">{'知识点掌握' in errors ? failure('知识点掌握') : <div className="chart-box tall"><canvas ref={topicChartRef} /></div>}</div>
        </Card>
      </div>

      {/* Recent submissions — 复用全局提交组件（点行看详情抽屉） */}
      <Card>
        <CardHeader title="最近提交" icon={<History style={{ color: 'var(--brand)' }} />} />
        {'最近提交' in errors ? failure('最近提交') : <SubmissionTable
          submissions={subs}
          problems={profileProblems}
          showUser={false}
          showFilters={false}
          onRowClick={setSelectedSubmission}
          currentUser={user}
        />}
      </Card>
      <SubmissionDetailDrawer submission={selectedSubmission} onClose={() => setSelectedSubmission(null)} currentUser={user} />

      <Modal
        title="编辑资料"
        open={editOpen || editFromMenu}
        onClose={() => {
          if (editDirty) { setEditLeaveOpen(true); return; }
          closeEditor();
        }}
        footer={
          <Button className="btn-primary" disabled={saving || !profileDirty} onClick={saveProfile}>
            {saving ? '保存中…' : '保存资料'}
          </Button>
        }
      >
        <div className="avatar-edit mb-12">
          <Avatar size="lg" name={profile.realName || user.realName || user.username} avatarText={user.avatarText} avatarUrl={profile.avatarUrl} />
          <div className="avatar-edit-info">
            <div className="avatar-edit-btns">
              <Button className="btn-soft btn-sm" icon={<Upload />} disabled={avatarUploading} onClick={onPickAvatar}>
                {avatarUploading ? '上传中…' : profile.avatarUrl ? '更换头像' : '上传头像'}
              </Button>
              {profile.avatarUrl ? (
                <Button className="btn-ghost btn-sm" icon={<Trash2 />} onClick={() => setProfile((old) => ({ ...old, avatarUrl: null }))}>移除头像</Button>
              ) : null}
            </div>
            <span className="muted t-sm">支持 JPG / PNG / WebP，≤ 2MB，展示为圆形</span>
          </div>
          <input ref={avatarInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={onAvatarFile} />
        </div>
        <div className="profile-edit-fields">
          <div className="field">
            <label>邮箱</label>
            <input className="input" value={profile.email} onChange={(event) => setProfile((old) => ({ ...old, email: event.target.value }))} />
            {pendingEmail && (
              <div className="email-pending">
                <MailCheck size={15} className="ep-ic" />
                <div className="ep-txt">
                  <div className="ep-title">邮箱修改待验证：{pendingEmail}</div>
                  <div className="ep-sub">请查收确认邮件完成验证，若未收到可重新发送</div>
                </div>
                <Button className="btn-soft btn-sm" disabled={resending} onClick={resendEmailChange}
                  icon={resending ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}>
                  {resending ? '发送中…' : '重新发送'}
                </Button>
              </div>
            )}
          </div>
          <div className="field"><label>姓名</label><input className="input" value={profile.realName} onChange={(event) => setProfile((old) => ({ ...old, realName: event.target.value }))} /></div>
          <div className="field"><label>学号</label><input className="input" value={profile.studentNo} onChange={(event) => setProfile((old) => ({ ...old, studentNo: event.target.value }))} /></div>
          <div className="field"><label>班级 / 院系</label><input className="input" value={profile.className} onChange={(event) => setProfile((old) => ({ ...old, className: event.target.value }))} /></div>
        </div>
        <div className="pwd-section">
          <div className="pwd-title">修改密码</div>
          <div className="profile-edit-fields">
            <div className="field"><label>原密码</label><input className="input" type="password" autoComplete="current-password" value={pwd.old} onChange={(e) => setPwd((old) => ({ ...old, old: e.target.value }))} /></div>
            <div className="field"><label>新密码</label><input className="input" type="password" autoComplete="new-password" value={pwd.next} onChange={(e) => setPwd((old) => ({ ...old, next: e.target.value }))} placeholder={passwordStrengthHint(strength)} /></div>
            <div className="field"><label>确认新密码</label><input className="input" type="password" autoComplete="new-password" value={pwd.confirm} onChange={(e) => setPwd((old) => ({ ...old, confirm: e.target.value }))} onKeyDown={(e) => e.key === 'Enter' && changePassword()} /></div>
          </div>
          <div className="pwd-actions">
            <Button className="btn-ghost btn-sm" disabled={pwdBusy} onClick={changePassword}>{pwdBusy ? '提交中…' : '更新密码'}</Button>
            <span className="t-sm muted">修改成功后其他设备将自动退出登录</span>
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={editLeaveOpen}
        title="有未保存的修改"
        detail="关闭后，本次编辑的资料与密码输入将丢失。"
        confirmText="放弃修改并关闭"
        danger
        onCancel={() => setEditLeaveOpen(false)}
        onConfirm={() => {
          setEditLeaveOpen(false);
          setProfile(savedProfile);
          setPwd({ old: '', next: '', confirm: '' });
          closeEditor();
        }}
      />
    </div>
  );
}
