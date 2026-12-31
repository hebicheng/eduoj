import { RequestFailure } from '../../shared/components/RequestFailure';
import { Skeleton } from '../../shared/ui/Skeleton';
import { AppLink } from '../../shared/ui/AppLink';
import { Bookmark, Calendar, Clock, FolderKanban, GraduationCap, ListChecks, Play, Target, Trophy, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../shared/api';
import { navigate } from '../../shared/lib/router';
import { problemCanonicalId, problemPublicCode } from '../../shared/lib/problemIdentity';
import { Badge, Button, Card, CardHeader, diffName, EmptyState, Pagination } from '../../shared/ui';
import { FavoriteButton } from '../../shared/components/FavoriteButton';
import { formatContestPeriod, contestDuration } from '../contests/utils/contest';
import type { Contest, Course, FavoriteTargetType, PracticeCollectionListItem, PracticeListItem, Problem, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const TABS: Array<{ key: FavoriteTargetType; label: string; icon: React.ReactNode }> = [
  { key: 'problem', label: '题目', icon: <Bookmark /> },
  { key: 'course', label: '课程', icon: <GraduationCap /> },
  { key: 'contest', label: '比赛', icon: <Trophy /> },
  { key: 'practice', label: '练习', icon: <Target /> },
  { key: 'practice_collection', label: '合集', icon: <FolderKanban /> },
];

const CONTEST_STATUS_LABEL: Record<string, { label: string; tone: string }> = {
  waiting: { label: '未开始', tone: 'gray' },
  running: { label: '进行中', tone: 'ac' },
  ended: { label: '已结束', tone: 'muted' },
  archived: { label: '已归档', tone: 'muted' },
};

/** 我的收藏：题目/课程/比赛 分 tab，前后端分页 */
export function FavoritesPage({ user, toast }: { user: User; toast: ToastFn }) {
  const [tab, setTab] = useState<FavoriteTargetType>('problem');
  const [items, setItems] = useState<Array<Problem | Course | Contest | PracticeListItem | PracticeCollectionListItem>>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [counts, setCounts] = useState<Record<FavoriteTargetType, number>>({ problem: 0, course: 0, contest: 0, practice: 0, practice_collection: 0 });
  const pageSize = 10;

  const [error, setError] = useState<Error | null>(null);
  const [retry, setRetry] = useState(0);
  const current = useRef(0);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const request = ++current.current;
    setLoading(true);
    setError(null);
    setTotal(0);
    setItems([]);
    api.listFavorites(tab, { pageNo: page, pageSize })
      .then((res) => {
        if (request !== current.current) return;
        const last = Math.max(1, Math.ceil((res.total ?? 0) / pageSize));
        if (page > last) return setPage(last);
        setVersion(request);
        setItems(res.items ?? []);
        setTotal(res.total ?? 0);
      })
      .catch(e => { if (request === current.current) setError(e); })
      .finally(() => { if (request === current.current) setLoading(false); });
    return () => { ++current.current; };
  }, [tab, page, user?.id, retry]);

  // 各个 tab 的收藏总数（一次接口取齐，切换 tab 不重复请求；取消收藏时本地递减）
  useEffect(() => {
    let alive = true;
    api.favoriteCounts()
      .then((res) => {
        if (!alive) return;
        setCounts({ problem: res.problem ?? 0, course: res.course ?? 0, contest: res.contest ?? 0, practice: res.practice ?? 0, practice_collection: res.practice_collection ?? 0 });
      })
      .catch(() => { /* 数量加载失败不阻塞页面 */ });
    return () => { alive = false; };
  }, [user?.id]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const removeItem = (targetId: string) => {
    setCounts((c) => ({ ...c, [tab]: Math.max(0, c[tab] - 1) }));
    if (version !== current.current) return;
    if (items.length === 1 && page > 1) setPage(page - 1);
    else if (total > page * pageSize) setRetry((v) => v + 1);
    setItems((prev) => prev.filter((it) => String((it as { id: string }).id) !== String(targetId)));
    setTotal((t) => Math.max(0, t - 1));
  };

  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <h2>我的收藏</h2>
          <p>收藏的题目、课程与比赛，随时回顾。</p>
        </div>
      </div>

      <div className="segmented mb-16 tab-hscroll">
        {TABS.map((t) => (
          <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => { if (tab !== t.key || page !== 1) setLoading(true); setTab(t.key); setPage(1); }}>
            {t.icon}{t.label}
            {counts[t.key] > 0 ? <span className="cnt">{counts[t.key]}</span> : null}
          </button>
        ))}
      </div>

      {loading ? (
        <Card className="card-pad"><Skeleton layout="list" label="正在加载" /></Card>
      ) : error ? (
        <RequestFailure resource="收藏" error={error} retry={() => setRetry(v => v + 1)} />
      ) : items.length === 0 ? (
        <Card className="card-pad">
          <EmptyState
            title="暂无收藏"
            detail={tab === 'problem' ? '在解题页点击收藏图标，把想做的题目收进来。' : tab === 'course' ? '在课程详情页或课程广场点击收藏图标。' : tab === 'contest' ? '在比赛列表点击收藏图标，关注感兴趣的比赛。' : tab === 'practice_collection' ? '在合集列表或详情页点击收藏图标，收藏想练的合集。' : '在练习列表或详情页点击收藏图标，收藏想练的题单。'}
            icon={<Bookmark />}
          />
        </Card>
      ) : tab === 'problem' ? (
        <Card>
          <CardHeader title="收藏的题目" icon={<Bookmark style={{ color: 'var(--brand)' }} />} />
          <div className="scroll-x">
            <table className="table problem-table">
            <thead>
              <tr>
                <th style={{ width: 46 }}>#</th>
                <th>题目</th>
                <th style={{ width: 160 }}>标签</th>
                <th style={{ width: 90 }}>难度</th>
                <th style={{ width: 130 }}>通过率</th>
                <th style={{ width: 60 }} className="num">操作</th>
              </tr>
            </thead>
            <tbody>
              {(items as Problem[]).map((problem) => (
                <tr key={problem.id}>
                  <td className="muted mono">{problemPublicCode(problem)}</td>
                  <td><AppLink className="title" href={`/problems/${problemCanonicalId(problem)}`}>{problem.title}</AppLink></td>
                  <td className="muted t-sm">{(problem.tags ?? []).slice(0, 3).join(' · ') || '—'}</td>
                  <td><span className={`diff ${problem.difficulty}`}>{diffName(problem.difficulty)}</span></td>
                  <td>
                    <span className="acc-mini">
                      <span className="progress"><i style={{ width: `${problem.acceptance}%` }} /></span>
                      <span className="muted t-xs tabnum">{problem.acceptance}%</span>
                    </span>
                  </td>
                  <td className="num">
                    {/* 收藏 API 用整数 id；本地移除匹配用展示 id（"P1002"） */}
                    <FavoriteButton type="problem" targetId={String(problem.idInt ?? problem.id)} favorited toast={toast} onChanged={() => removeItem(problem.id)} />
                  </td>
                </tr>
              ))}
            </tbody>
            </table>
          </div>
        </Card>
      ) : tab === 'course' ? (
        <div className="course-grid">
          {(items as Course[]).map((course) => (
            <div key={course.id} className="course-card" style={{ cursor: 'pointer' }} onClick={() => navigate(`/course/${course.id}`)}>
              {course.coverUrl ? (
                <img className="cover" src={course.coverUrl} alt={course.name} loading="lazy" />
              ) : (
                <div className="cover placeholder">
                  <span className="ph-dot" aria-hidden="true" />
                  <span className="ph-text">{course.name || '未命名课程'}</span>
                </div>
              )}
              <div className="body">
                <div className="title-row"><h3>{course.name}</h3></div>
                <div className="meta-row">{course.ownerName || '教师'} · {course.memberCount} 人</div>
                <p className="desc">{course.brief || course.description || '暂无简介'}</p>
                <div className="foot-row">
                  <div className="top-row">
                    <Badge tone={course.visibility === 'public' ? 'ac' : 'gray'}>{course.visibility === 'public' ? '公开课程' : '加课码课程'}</Badge>
                  </div>
                  <FavoriteButton type="course" targetId={course.id} favorited toast={toast} onChanged={() => removeItem(course.id)} className="fav-in-card" />
                  <div className="sp" />
                  <button className="btn btn-sm btn-soft" onClick={(e) => { e.stopPropagation(); navigate(`/course/${course.id}`); }}>进入课程</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : tab === 'contest' ? (
        <div className="card-stack">
          {(items as Contest[]).map((contest) => {
            const st = CONTEST_STATUS_LABEL[contest.status] ?? { label: contest.status ?? '未知', tone: 'gray' };
            const fmt = contest.format ?? 'OI';
            return (
              <div key={contest.id} className="card card-hover ccard">
                <div className="cc-top">
                  <div className="cc-title">
                    <div>
                      <h4><AppLink href={`/contests/${contest.id}`}>{contest.title}</AppLink></h4>
                      <div className="flex items-center gap-8 mt-8">
                        <span className={`fmt ${fmt.toLowerCase()}`}>{fmt} 赛制</span>
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </div>
                    </div>
                    <span className="cc-sp" />
                  </div>
                  <div className="cc-info">
                    <div className="li"><Calendar />{formatContestPeriod(contest.startAt, contest.endAt)} <span className="muted">· {contestDuration(contest.startAt, contest.endAt)}</span></div>
                    <div className="li"><ListChecks /><b>{contest.problemCount ?? 0}</b> 道题目<span className="dot-sep" /><Users style={{ marginLeft: 0 }} /><b>{contest.participants}</b> 人参赛</div>
                  </div>
                </div>
                <div className="cc-foot">
                  <AppLink className="btn btn-sm btn-ghost" href={`/contests/${contest.id}`}>进入详情</AppLink>
                  <span className="sp" />
                  <FavoriteButton type="contest" targetId={contest.id} favorited toast={toast} onChanged={() => removeItem(contest.id)} />
                </div>
              </div>
            );
          })}
        </div>
      ) : tab === 'practice_collection' ? (
        <div className="collection-grid">
          {(items as PracticeCollectionListItem[]).map((c) => (
            <div key={c.id} className="collection-card" style={{ cursor: 'pointer' }} onClick={() => navigate(`/collections/${c.id}`)}>
              {c.coverUrl ? (
                <img className="cc-cover" src={c.coverUrl} alt={c.name} loading="lazy" />
              ) : (
                <div className="cc-cover placeholder">
                  <span className="ph-dot" aria-hidden="true" />
                  <span className="ph-text">{c.name || '未命名合集'}</span>
                </div>
              )}
              <div className="cc-body">
                <div className="cc-title-row"><span className="bar" /><h3>{c.name}</h3><span className="sp" /><FavoriteButton type="practice_collection" targetId={c.id} favorited toast={toast} onChanged={() => removeItem(c.id)} /></div>
                <div className="cc-meta">{c.practiceCount} 个练习 · {c.problemCount} 题</div>
                <p className="cc-desc">{c.brief || '暂无简介'}</p>
                <div className="cc-foot">
                  <span className="cc-users"><Users size={13} />{c.participants} 人练习</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="card-stack">
          {(items as PracticeListItem[]).map((p) => (
            <div key={p.id} className="card card-hover practice-row" onClick={() => navigate(`/practices/${p.id}`)}>
              <div className="pr-main">
                <div className="pr-top">
                  <h3 className="pr-title">{p.title}</h3>
                </div>
                {p.tagline ? <p className="pr-desc">{p.tagline}</p> : null}
                <div className="pr-meta">
                  <span className="pr-meta-item"><ListChecks />{p.problemCount ?? 0} 题</span>
                  <span className="pr-meta-item"><Users />{p.participants} 人练习</span>
                </div>
              </div>
              <div className="pr-side">
                <FavoriteButton type="practice" targetId={p.id} favorited toast={toast} onChanged={() => removeItem(p.id)} />
                <Button className="btn-primary btn-sm" icon={<Play />} onClick={(e) => { e.stopPropagation(); navigate(`/practices/${p.id}`); }}>进入</Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {total > 0 ? (
        <Pagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onChange={setPage} className="mt-24" />
      ) : null}
    </div>
  );
}
