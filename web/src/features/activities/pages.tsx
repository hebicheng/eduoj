import { SkeletonBar } from '../../shared/ui/Skeleton';
import { useListRequest } from '../../shared/hooks/useListRequest';
import { ListPlaceholder } from '../../shared/components/ListPlaceholder';
import { AppLink } from '../../shared/ui/AppLink';
import { Calendar, CalendarDays, SearchX, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { Button, EmptyState, Pagination, SearchBox, useSearchKeywordState } from '../../shared/ui';
import type { ActivityListItem, User } from '../../shared/types';
import { ActivityHeroCarousel } from './ActivityHeroCarousel';
import { activityModeMeta, activityPhaseMeta, ActivityThumb, formatActivityPeriod } from './activityCells';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

export function ActivitiesPage({ user, toast }: { user: User | null; toast: ToastFn }) {
  const [activities, setActivities] = useState<ActivityListItem[]>([]);
  const [banners, setBanners] = useState<ActivityListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState('all');
  const { inputValue: keywordInput, keyword, setInputValue: setKeywordInput, commitKeyword } = useSearchKeywordState();
  const [page, setPage] = useState(1);
  const [pageSize] = useState(9);

  useEffect(() => {
    api.listActivityBanners().then(setBanners).catch(() => {});
  }, [user?.id]);

  const filtering = Boolean(keyword) || filter !== 'all';
  const clearFilters = () => {
    setKeywordInput('');
    commitKeyword('');
    setFilter('all');
    setPage(1);
  };
  const request = useListRequest();
  useEffect(() => {
    const phase = filter === 'mine' || filter === 'all' ? (filter as 'all' | 'open' | 'upcoming' | 'ended') : (filter as 'open' | 'upcoming' | 'ended');
    request.run(() => api.listActivities({
      phase,
      mine: filter === 'mine' || undefined,
      keyword: keyword || undefined,
      pageNo: page,
      pageSize,
    }), (result) => {
      setActivities(result.items);
      setTotal(result.total);
      setCounts(result.counts ?? {});
    });
  }, [user?.id, filter, keyword, page]);

  useEffect(() => { setPage(1); }, [filter, keyword]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>活动报名</h2>
          <p>{request.loading && !total ? <SkeletonBar width="75%" /> : request.failed ? null : <>共 {counts.all ?? total} 个活动 · 报名中 {counts.open ?? 0} · 即将开始 {counts.upcoming ?? 0} · 已结束 {counts.ended ?? 0}</>}</p>
        </div>
        <div className="sp" />
        <div className="segmented tab-hscroll">
          {(['all', 'open', 'upcoming', 'ended', 'mine'] as const)
            .filter((key) => key !== 'mine' || user)
            .map((key) => {
            const label = { all: '全部', open: '报名中', upcoming: '即将开始', ended: '已结束', mine: '我的' }[key];
            return <button key={key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>{label}</button>;
          })}
        </div>
      </div>

      {banners?.length ? <ActivityHeroCarousel activities={banners} /> : null}

      <div className="sec-h mb-16">
        <span>活动列表</span>
        <span className="sp" />
        <SearchBox
          value={keywordInput}
          onChange={setKeywordInput}
          onSearch={(kw) => { commitKeyword(kw); setPage(1); }}
          live
          placeholder="搜索活动…"
        />
      </div>

      {request.failed || (request.loading && !activities?.length) ? (
        <ListPlaceholder request={request} layout="cards" />
      ) : activities?.length ? (
        <div className="activity-grid">
          {activities.map((a) => <ActivityCard key={a.id} activity={a} />)}
        </div>
      ) : (
        <EmptyState
          title={filtering ? '没有符合条件的活动' : '暂无活动'}
          detail={filtering ? '试试其他关键词或清除筛选条件。' : '新活动发布后会显示在这里。'}
          icon={filtering ? <SearchX /> : <CalendarDays />}
          action={filtering && <Button className="btn-soft btn-sm" onClick={clearFilters}>清除筛选</Button>}
        />
      )}

      <Pagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onChange={setPage} className="mt-24" />
    </div>
  );
}

function ActivityCard({ activity }: { activity: ActivityListItem }) {
  const phaseMeta = activityPhaseMeta(activity.phase);
  const modeMeta = activityModeMeta(activity.registrationMode);
  const pct = activity.capacity != null ? Math.min(100, Math.round((activity.registrationCount ?? 0) / activity.capacity * 100)) : 0;
  return (
    <AppLink className="act-card" href={`/activities/${activity.id}`}>
      <div className="act-card-cover">
        <ActivityThumb activity={activity} className="act-card-cover-img" />
        <span className={`act-card-chip tone-${phaseMeta.tone}`}>{phaseMeta.label}</span>
        <span className="act-card-mode"><Users size={12} />{modeMeta.label}</span>
      </div>
      <div className="act-card-body">
        <h4 className="act-card-title">{activity.title}</h4>
        <p className="act-card-tag">{activity.tagline || '快来加入这场活动吧～'}</p>
        <div className="act-card-foot">
          <span className="act-card-when"><Calendar size={12} />{formatActivityPeriod(activity.startAt, activity.endAt)}</span>
        </div>
        <div className="act-card-bar"><span className="act-card-bar-fill" style={{ width: `${pct}%` }} /></div>
        <div className="act-card-count"><Users size={12} />{activity.registrationCount ?? 0}{activity.capacity != null ? ` / ${activity.capacity}` : ''} {activity.registrationMode === 'team' ? '队' : '人'}已报名</div>
      </div>
    </AppLink>
  );
}
