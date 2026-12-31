import { actionError } from '../api/http';
import { Skeleton } from '../ui/Skeleton';
import { BookOpen, FolderKanban, Loader2, Megaphone, Search, Tag as TagIcon, Target, Trophy, UserRound } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type GlobalSearchResult } from '../api';
import { navigate } from '../lib/router';
import type { User } from '../types';

type GroupKey = 'problems' | 'contests' | 'practices' | 'collections' | 'courses' | 'users' | 'announcements' | 'tags';

const GROUP_META: Array<{ key: GroupKey; label: string; icon: React.ReactNode }> = [
  { key: 'problems', label: '题目', icon: <BookOpen /> },
  { key: 'contests', label: '比赛', icon: <Trophy /> },
  { key: 'practices', label: '练习', icon: <Target /> },
  { key: 'collections', label: '合集', icon: <FolderKanban /> },
  { key: 'courses', label: '课程', icon: <Megaphone /> },
  { key: 'users', label: '用户', icon: <UserRound /> },
  { key: 'announcements', label: '公告', icon: <Megaphone /> },
  { key: 'tags', label: '标签', icon: <TagIcon /> },
];

interface Row {
  group: GroupKey;
  id: string;
  title: string;
  sub?: string;
  href: string;
}

const EMPTY: GlobalSearchResult = { problems: [], contests: [], practices: [], collections: [], courses: [], users: [], announcements: [], tags: [] };

/** 匹配片段高亮（大小写不敏感，仅首个匹配） */
function highlight(text: string, q: string) {
  if (!q || !text) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark>{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

function announceHref(scope: string, targetId?: string | null) {
  if (scope === 'course' && targetId) return `/courses/${targetId}`;
  if (scope === 'contest' && targetId) return `/contests/${targetId}`;
  return '/';
}

/**
 * 全局搜索（docs/20 P1）：顶部搜索框 + 分组实时联想下拉。
 * 防抖 250ms；键盘 ↑↓/Enter/Esc；点击外部关闭；匹配高亮。
 */
export function GlobalSearch({ user }: { user: User | null }) {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [data, setData] = useState<GlobalSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // 展平为带分组的行列表（供键盘导航与渲染）
  const rows: Row[] = useMemo(() => {
    const d = data ?? EMPTY;
    const out: Row[] = [];
    const push = (group: GroupKey, id: string, title: string, sub: string | undefined, href: string) => {
      out.push({ group, id, title, sub, href });
    };
    // 题目/比赛/练习：详情页匿名/登录均可看，直接进详情（最短路径）；课程：登录可进详情（未加入也可浏览+加入），游客进浏览页定位
    d.problems.forEach((p) => push('problems', String(p.id), p.title, p.difficulty ? `难度 ${p.difficulty}` : undefined, `/problems/${p.id}`));
    d.contests.forEach((c) => push('contests', c.id, c.title, c.format ? `${c.format} 赛制` : undefined, `/contests/${c.id}`));
    d.practices.forEach((p) => push('practices', p.id, p.title, undefined, `/practices/${p.id}`));
    d.collections.forEach((c) => push('collections', c.id, c.name, `${c.practiceCount} 个练习 · ${c.problemCount} 题`, `/collections/${c.id}`));
    d.courses.forEach((c) => push('courses', c.id, c.name, undefined, user ? `/courses/${c.id}` : `/courses/browse?keyword=${encodeURIComponent(c.name)}`));
    d.users.forEach((u) => push('users', String(u.id), u.realName || u.username, u.className || u.role, `/profile?userId=${u.id}`));
    d.announcements.forEach((a) => push('announcements', String(a.id), a.title, `公告`, announceHref(a.scope, a.targetId)));
    d.tags.forEach((t) => push('tags', String(t.id), t.name, '标签', `/problems?tag=${encodeURIComponent(t.name)}`));
    return out;
  }, [data, user]);

  // 防抖
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 250);
    return () => window.clearTimeout(t);
  }, [q]);

  // 请求
  useEffect(() => {
    let active = true;
    setError('');
    setData(null);
    if (!debounced) { setOpen(false); setLoading(false); return; }
    setLoading(true);
    api.globalSearch(debounced, 5)
      .then(result => { if (active) setData(result); })
      .catch(error => { if (active) setError(actionError(error, '搜索失败，请稍后重试')); })
      .finally(() => {
        if (!active) return;
        setLoading(false);
        setOpen(document.activeElement === inputRef.current);
        setActive(0);
      });
    return () => { active = false; };
  }, [debounced]);

  // 点击外部或键盘焦点离开时关闭，避免和账号菜单叠在一起。
  useEffect(() => {
    const onDown = (e: Event) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('focusin', onDown);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('focusin', onDown);
    };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open || rows.length === 0) {
      if (e.key === 'Enter' && q.trim()) { /* 无结果回车无操作 */ }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, rows.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const r = rows[Math.min(active, rows.length - 1)];
      if (r) { navigate(r.href); setOpen(false); setQ(''); setDebounced(''); }
    } else if (e.key === 'Escape') { setOpen(false); }
  };

  const pick = (r: Row) => { navigate(r.href); setOpen(false); setQ(''); setDebounced(''); };

  // 分组计数
  const groupCount = (key: GroupKey) => rows.filter((r) => r.group === key).length;
  const total = rows.length;

  return (
    <div className="gsearch" ref={boxRef}>
      <label className="searchbox">
        <Search />
        <input
          ref={inputRef}
          aria-label="全站搜索"
          placeholder="搜索题目、比赛、课程等…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => { if (debounced && (rows.length || error)) setOpen(true); }}
          onKeyDown={onKeyDown}
        />
        {loading ? <Loader2 size={14} className="spin" /> : <span className="kbd">↵</span>}
      </label>

      {open && debounced ? (
        <div className="gsearch-drop">
          {error ? <div role="alert" className="gsearch-status">{error}</div> : loading && !data ? (
            <Skeleton rows={3} label="正在搜索" />
          ) : !total ? (
            <div className="gsearch-status">未找到与「{debounced}」相关的结果</div>
          ) : (
            <div className="gsearch-groups">
              {GROUP_META.map((g) => {
                const count = groupCount(g.key);
                if (!count) return null;
                const startIdx = rows.findIndex((r) => r.group === g.key);
                const groupRows = rows.filter((r) => r.group === g.key);
                return (
                  <div className="gsearch-group" key={g.key}>
                    <div className="gsearch-group-hd">{g.icon}<span>{g.label}</span><span className="cnt">{count}</span></div>
                    {groupRows.map((r, i) => {
                      const idx = startIdx + i;
                      return (
                        <div
                          key={r.group + r.id}
                          className={`gsearch-row ${idx === active ? 'active' : ''}`}
                          role="button"
                          tabIndex={-1}
                          onMouseEnter={() => setActive(idx)}
                          onClick={() => pick(r)}
                        >
                          <b>{highlight(r.title, debounced)}</b>
                          {r.sub ? <small>{r.sub}</small> : null}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
