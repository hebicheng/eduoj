import { BarChart3, ListPlus, Settings } from 'lucide-react';
import type { AssignmentEditTab } from '../types';

// 监考 tab 已移除：教师用户端考试详情「考试台」可见同份监考数据，编辑页不再重复提供
const tabs: Array<{ key: AssignmentEditTab; label: string; icon: React.ReactNode; examOnly?: boolean }> = [
  { key: 'basic', label: '基本信息', icon: <Settings /> },
  { key: 'problems', label: '题目配置', icon: <ListPlus /> },
  { key: 'scores', label: '成绩', icon: <BarChart3 /> },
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
