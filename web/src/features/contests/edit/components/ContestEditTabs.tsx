import { ListPlus, Megaphone, Settings, Trophy } from 'lucide-react';
import type { EditTab } from '../types';

const tabs: Array<{ key: EditTab; label: string; icon: React.ReactNode }> = [
  { key: 'basic', label: '基本信息', icon: <Trophy /> },
  { key: 'rules', label: '规则设置', icon: <Settings /> },
  { key: 'problems', label: '赛题配置', icon: <ListPlus /> },
  { key: 'announcements', label: '公告', icon: <Megaphone /> },
];

export function ContestEditTabs({ active, problemCount, announcementCount, onChange }: {
  active: EditTab; problemCount: number; announcementCount?: number; onChange: (tab: EditTab) => void;
}) {
  return (
    <div className="contest-edit-tabs tabs">
      {tabs.map((item) => (
        <button key={item.key} className={active === item.key ? 'active' : ''} onClick={() => onChange(item.key)}>
          {item.icon}
          {item.label}
          {item.key === 'problems' ? <span className="cnt">{problemCount}</span> : null}
          {item.key === 'announcements' && typeof announcementCount === 'number' && announcementCount > 0 ? <span className="cnt">{announcementCount}</span> : null}
        </button>
      ))}
    </div>
  );
}
