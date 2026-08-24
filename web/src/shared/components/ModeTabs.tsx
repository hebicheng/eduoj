import { FolderKanban, Target } from 'lucide-react';
import type { ReactNode } from 'react';

/** 练习模块模式：练习 / 合集（docs/24 滑动指示胶囊 tab，不用现有 segmented/tabs 样式） */
export type PracticeMode = 'practices' | 'collections';

interface ModeTabsProps {
  mode: PracticeMode;
  /** 练习总数（tab 计数，可选） */
  practiceCount?: number;
  /** 合集总数（tab 计数，可选） */
  collectionCount?: number;
  onChange: (mode: PracticeMode) => void;
}

const MODES: Array<{ key: PracticeMode; icon: ReactNode; title: string }> = [
  { key: 'practices', icon: <Target />, title: '练习' },
  { key: 'collections', icon: <FolderKanban />, title: '合集' },
];

/** 滑动指示胶囊 tab（docs/24 §7.1 方案 A）：选中项白浮层 + 品牌字 + 计数徽标 */
export function ModeTabs({ mode, practiceCount, collectionCount, onChange }: ModeTabsProps) {
  return (
    <div className="mode-tabs">
      {MODES.map((m) => {
        const active = mode === m.key;
        const count = m.key === 'practices' ? practiceCount : collectionCount;
        return (
          <button
            key={m.key}
            type="button"
            className={`mode-tab${active ? ' active' : ''}`}
            onClick={() => onChange(m.key)}
          >
            <span className="mode-ic">{m.icon}</span>
            <span className="mode-t">{m.title}</span>
            {count != null ? <span className="mode-cnt">{count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
