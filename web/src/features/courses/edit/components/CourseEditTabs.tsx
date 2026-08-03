import { BookOpen, KeyRound, Users } from 'lucide-react';
import type { CourseEditTab } from '../types';

const tabs: Array<{ key: CourseEditTab; label: string; icon: React.ReactNode }> = [
  { key: 'basic', label: '基本信息', icon: <BookOpen /> },
  { key: 'assignments', label: '作业考试', icon: <KeyRound /> },
  { key: 'members', label: '成员', icon: <Users /> },
];

export function CourseEditTabs({
  active,
  counts,
  disabledKeys = [],
  onChange,
}: {
  active: CourseEditTab;
  counts?: Partial<Record<CourseEditTab, number>>;
  disabledKeys?: CourseEditTab[];
  onChange: (tab: CourseEditTab) => void;
}) {
  return (
    <div className="contest-edit-tabs tabs">
      {tabs.map((item) => {
        const disabled = disabledKeys.includes(item.key);
        const count = counts?.[item.key];
        return (
          <button
            key={item.key}
            className={active === item.key ? 'active' : ''}
            disabled={disabled}
            title={disabled ? '保存课程基本信息后可用' : undefined}
            onClick={() => onChange(item.key)}
          >
            {item.icon}
            {item.label}
            {typeof count === 'number' && count > 0 ? <span className="cnt">{count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
