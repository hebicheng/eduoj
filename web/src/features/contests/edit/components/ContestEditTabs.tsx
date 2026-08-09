import { ListPlus, Lock, Megaphone, Settings, Trophy } from 'lucide-react';
import type { EditTab } from '../types';

const tabs: Array<{ key: EditTab; label: string; icon: React.ReactNode }> = [
  { key: 'basic', label: '基本信息', icon: <Trophy /> },
  { key: 'rules', label: '规则设置', icon: <Settings /> },
  { key: 'problems', label: '赛题配置', icon: <ListPlus /> },
  { key: 'announcements', label: '公告', icon: <Megaphone /> },
];

export function ContestEditTabs({ active, problemCount, announcementCount, lockedKeys = [], onChange }: {
  active: EditTab; problemCount: number; announcementCount?: number; lockedKeys?: EditTab[]; onChange: (tab: EditTab) => void;
}) {
  const locked = new Set(lockedKeys);
  return (
    <div className="contest-edit-tabs tabs">
      {tabs.map((item) => {
        const isLocked = locked.has(item.key);
        return (
          <button
            key={item.key}
            className={active === item.key ? 'active' : ''}
            title={isLocked ? '创建比赛后才能进入' : undefined}
            onClick={() => onChange(item.key)}
          >
            {item.icon}
            {item.label}
            {isLocked ? <Lock size={12} style={{ opacity: 0.6 }} /> : null}
            {item.key === 'problems' ? <span className="cnt">{problemCount}</span> : null}
            {item.key === 'announcements' && typeof announcementCount === 'number' && announcementCount > 0 ? <span className="cnt">{announcementCount}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
