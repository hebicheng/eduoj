import { ClipboardCheck, ListPlus, Settings } from 'lucide-react';
import type { AssignmentEditTab } from '../types';

const tabs: Array<{ key: AssignmentEditTab; label: string; icon: React.ReactNode; examOnly?: boolean }> = [
  { key: 'basic', label: '基本信息', icon: <Settings /> },
  { key: 'problems', label: '题目配置', icon: <ListPlus /> },
  { key: 'config', label: '提交规则', icon: <ClipboardCheck /> },
  { key: 'scores', label: '成绩', icon: <ClipboardCheck /> },
  { key: 'proctor', label: '监考', icon: <ClipboardCheck />, examOnly: true },
];

export function AssignmentEditTabs({
  active,
  problemCount,
  isExam,
  disabledKeys = [],
  onChange,
}: {
  active: AssignmentEditTab;
  problemCount: number;
  isExam: boolean;
  disabledKeys?: AssignmentEditTab[];
  onChange: (tab: AssignmentEditTab) => void;
}) {
  const visible = tabs.filter((t) => !t.examOnly || isExam);
  return (
    <div className="contest-edit-tabs tabs">
      {visible.map((item) => {
        const disabled = disabledKeys.includes(item.key);
        return (
          <button
            key={item.key}
            className={active === item.key ? 'active' : ''}
            disabled={disabled}
            onClick={() => !disabled && onChange(item.key)}
          >
            {item.icon}
            {item.label}
            {item.key === 'problems' ? <span className="cnt">{problemCount}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
