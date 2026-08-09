import { Bookmark } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { FavoriteTargetType } from '../types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 收藏图标按钮（题目/课程/比赛通用）：点击收藏/取消，实心=已收藏；自动阻止事件冒泡（卡片可点击场景） */
export function FavoriteButton({
  type, targetId, favorited, size = 15, title, className = '', toast, onChanged,
}: {
  type: FavoriteTargetType;
  targetId: string;
  favorited?: boolean;
  size?: number;
  title?: string;
  className?: string;
  toast?: ToastFn;
  /** 收藏状态变化后回调（true=已收藏，false=已取消） */
  onChanged?: (favorited: boolean) => void;
}) {
  const [on, setOn] = useState(Boolean(favorited));
  const [busy, setBusy] = useState(false);
  // 外部数据刷新（列表重载）时同步状态
  useEffect(() => { setOn(Boolean(favorited)); }, [favorited]);

  const toggle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      if (on) {
        await api.unfavorite(type, targetId);
        setOn(false);
        toast?.('success', '已取消收藏');
      } else {
        await api.favorite(type, targetId);
        setOn(true);
        toast?.('success', '已收藏');
      }
      onChanged?.(!on);
    } catch (err) {
      toast?.('error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span
      className={`fav-btn ${on ? 'on' : ''} ${className}`}
      onClick={toggle}
      title={title ?? (on ? '取消收藏' : '收藏')}
      style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
    >
      <Bookmark
        style={{ width: size, height: size, color: on ? 'var(--brand)' : 'var(--ink-3)' }}
        fill={on ? 'currentColor' : 'none'}
      />
    </span>
  );
}
