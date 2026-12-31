import { actionError, isUnavailable } from '../api/http';
import { Bookmark, ChevronDown, LogOut, MessageSquarePlus, Settings2, UserRound } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api';
import { hasCapability } from '../auth';
import { useListRequest } from '../hooks/useListRequest';
import { displayName, roleName } from '../lib/userIdentity';
import type { User, UserStats } from '../types';
import { AppLink } from './AppLink';
import { Avatar } from './Avatar';
import { SkeletonBar } from './Skeleton';
import './AccountMenu.css';

// 仅展开时读取本人统计，避免在每个页面请求数据，或一直显示登录时的旧数字。
function AccountStats() {
  const [stats, setStats] = useState<UserStats | null>(null);
  const { run, failed, error, loading, retry } = useListRequest();
  useEffect(() => { run(api.getMyStats, setStats); }, [run]);

  if (failed) return (
    <div className="account-stats-error" role="status">
      {actionError(error, '统计暂时不可用')} {!isUnavailable(error) && <button type="button" onClick={retry}>重试</button>}
    </div>
  );
  const metrics = [
    ['已解题', stats?.solvedCount],
    ['总提交', stats?.totalSubmissions],
    ['Rating', stats?.rating],
  ] as const;
  return (
    <dl className="account-stats" aria-label="我的学习数据" aria-busy={loading}>
      {metrics.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{loading ? <SkeletonBar width={38} height={16} /> : (label === 'Rating' ? value : value?.toLocaleString('zh-CN')) ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AccountMenu({ user, route, onLogout }: { user: User; route: string; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const name = displayName(user);
  const role = roleName(user.role);
  const affiliation = user.className?.trim() || user.department?.trim();
  const avatar = { name, avatarText: user.avatarText, avatarUrl: user.avatarUrl };
  const close = () => setOpen(false);

  useEffect(() => { setOpen(false); }, [route]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div ref={root} className="account-menu">
      <button type="button" ref={trigger} className="account-trigger"
        aria-label={`账号菜单，${name}，${role}`} aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(value => !value)}>
        <Avatar {...avatar} />
        <span className="account-label"><strong>{name}</strong><small>{role}</small></span>
        <ChevronDown aria-hidden="true" />
      </button>
      {open && (
        <section id={panelId} className="account-panel" aria-label="我的账号">
          <div className="account-summary">
            <div className="account-identity">
              <Avatar {...avatar} size="lg" />
              <div>
                <div className="account-name">
                  <strong title={name}>{name}</strong>
                  <span>{role}</span>
                </div>
                <div className="account-handle" title={user.username}>@{user.username}</div>
                {affiliation && <div className="account-affiliation" title={affiliation}>{affiliation}</div>}
              </div>
            </div>
            <AccountStats />
          </div>
          <nav className="account-links" aria-label="个人快捷入口">
            {hasCapability(user, 'profile.read.own') && (
              <AppLink href="/profile" onClick={close}><UserRound />个人主页</AppLink>
            )}
            <AppLink href="/favorites" onClick={close}><Bookmark />我的收藏</AppLink>
            {hasCapability(user, 'profile.update.own') && (
              <AppLink href="/profile?edit=1" onClick={close}><Settings2 />编辑资料</AppLink>
            )}
            <AppLink href="/feedback" onClick={close}><MessageSquarePlus />问题反馈</AppLink>
          </nav>
          <div className="account-exit">
            <button type="button" onClick={() => { close(); onLogout(); }}><LogOut />退出登录</button>
          </div>
        </section>
      )}
    </div>
  );
}
