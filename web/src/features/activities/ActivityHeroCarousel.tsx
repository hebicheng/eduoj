import { AppLink } from '../../shared/ui/AppLink';
import { ArrowRight, Calendar, ChevronLeft, ChevronRight, Clock, Sparkles, Timer, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ActivityListItem } from '../../shared/types';
import { activityModeMeta, activityPhaseMeta, formatActivityPeriod, formatCountdown } from './activityCells';

/** 工作台/活动中心横幅轮播(清新活力风格,独立于比赛 .hero-*):自动播放 + 卡片切换 */
export function ActivityHeroCarousel({ activities }: { activities: ActivityListItem[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => { setIndex(0); }, [activities.length]);
  useEffect(() => {
    if (activities.length <= 1) return;
    const timer = setInterval(() => {
      if (!paused) setIndex((i) => (i + 1) % activities.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [activities.length, paused]);
  if (!activities.length) return null;
  const single = activities.length === 1;
  const go = (next: number) => setIndex((next + activities.length) % activities.length);
  return (
    <div className="act-hero-carousel mb-24" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="act-hero-track" style={{ transform: `translateX(-${index * 100}%)` }}>
        {activities.map((a) => (
          <div className="act-hero-slide" key={a.id}><ActivityHero activity={a} /></div>
        ))}
      </div>
      {!single ? (
        <>
          <div className="act-hero-dots">
            {activities.map((a, i) => (
              <button key={a.id} type="button" className={i === index ? 'active' : ''} aria-label={`第 ${i + 1} 个`} onClick={() => setIndex(i)} />
            ))}
          </div>
          <button type="button" className="act-hero-nav prev" aria-label="上一个" onClick={() => go(index - 1)}><ChevronLeft /></button>
          <button type="button" className="act-hero-nav next" aria-label="下一个" onClick={() => go(index + 1)}><ChevronRight /></button>
        </>
      ) : null}
    </div>
  );
}

function ActivityHero({ activity }: { activity: ActivityListItem }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const phase = activity.phase;
  const isOpen = phase === 'open';
  const isUpcoming = phase === 'upcoming';
  const remain = Math.max(0, new Date(isOpen ? activity.endAt : activity.startAt).getTime() - now);
  const cd = formatCountdown(remain);
  const phaseMeta = activityPhaseMeta(phase);
  const modeMeta = activityModeMeta(activity.registrationMode);
  return (
    <div
      className={`act-hero ${activity.coverKey ? 'has-cover' : 'no-cover'}`}
      style={activity.coverKey ? { backgroundImage: `linear-gradient(120deg,rgba(16,185,129,.82),rgba(56,189,248,.55)),url(${activity.coverKey})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
    >
      <span className="act-hero-deco act-hero-deco-a" aria-hidden />
      <span className="act-hero-deco act-hero-deco-b" aria-hidden />
      <div className="act-hero-in">
        <div className="act-hero-main">
          <span className="act-hero-kicker"><Sparkles size={13} />活动报名</span>
          <span className={`act-hero-eyebrow tone-${phaseMeta.tone}`}>
            {isOpen ? <><Zap />报名中</> : isUpcoming ? <><Clock />即将开始</> : <><Calendar />已结束</>}
          </span>
          <h3 className="act-hero-title">{activity.title}</h3>
          {activity.tagline ? <p className="act-hero-tag">{activity.tagline}</p> : null}
          <div className="act-hero-pills">
            <span className="act-hero-pill"><Users size={13} />{modeMeta.label}</span>
            {activity.capacity != null ? (
              <span className="act-hero-pill"><Users size={13} />{activity.registrationCount ?? 0}/{activity.capacity}</span>
            ) : (
              <span className="act-hero-pill"><Users size={13} />已报 {activity.registrationCount ?? 0}</span>
            )}
            {activity.category ? <span className="act-hero-pill cat">{activity.category}</span> : null}
          </div>
          <div className="act-hero-period"><Calendar size={13} />{formatActivityPeriod(activity.startAt, activity.endAt)}</div>
        </div>
        <div className="act-hero-aside">
          <div className="act-hero-cd">
            <div className="act-hero-cd-lbl">
              {isOpen ? <><Timer size={13} />距报名结束</> : isUpcoming ? <><Timer size={13} />距报名开始</> : <><Calendar size={13} />活动状态</>}
            </div>
            <div className="act-hero-cd-time mono">{isOpen || isUpcoming ? cd : '已结束'}</div>
          </div>
          <AppLink href={`/activities/${activity.id}`} className="act-hero-cta">
            <span>查看详情</span><ArrowRight size={15} />
          </AppLink>
        </div>
      </div>
    </div>
  );
}

function Zap() {
  return <span style={{ display: 'inline-flex', width: 13, height: 13 }}>⚡</span>;
}
