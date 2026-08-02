import { ListPlus, Settings, Trophy } from 'lucide-react';
import type { EditTab } from '../types';

const tabs: Array<{ key: EditTab; label: string; icon: React.ReactNode }> = [
  { key: 'basic', label: '基本信息', icon: <Trophy /> },
  { key: 'rules', label: '规则设置', icon: <Settings /> },
  { key: 'problems', label: '赛题配置', icon: <ListPlus /> },
];

export function ContestEditTabs({ active, problemCount, onChange }: { active: EditTab; problemCount: number; onChange: (tab: EditTab) => void }) {
  return (
    <div className="contest-edit-tabs tabs">
      {tabs.map((item) => (
        <button key={item.key} className={active === item.key ? 'active' : ''} onClick={() => onChange(item.key)}>
          {item.icon}
          {item.label}
          {item.key === 'problems' ? <span className="cnt">{problemCount}</span> : null}
        </button>
      ))}
    </div>
  );
}
