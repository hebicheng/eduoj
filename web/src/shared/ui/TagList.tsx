import { useState } from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * 标签列表（表格行内展示）：
 * - 默认最多显示 max 个标签，其余折叠为「+N」按钮
 * - 点击 +N 展开全部，再点收起——防止标签过多挤爆行高；箭头指示开合方向（展开后翻转）
 */
export function TagList({ tags, max = 2 }: { tags?: string[]; max?: number }) {
  const [expanded, setExpanded] = useState(false);
  const list = tags ?? [];
  if (!list.length) return null;
  const shown = expanded ? list : list.slice(0, max);
  const rest = list.length - shown.length;
  return (
    <div className="tag-list" data-expanded={expanded || undefined}>
      {shown.map((t) => (
        <span key={t} className="tag muted">{t}</span>
      ))}
      {rest > 0 || expanded ? (
        <button
          type="button"
          className={`tag-more ${expanded ? 'expanded' : ''}`}
          title={expanded ? '收起' : `还有 ${rest} 个标签`}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? '收起' : `+${rest}`}
          <ChevronDown className="tag-more-caret" />
        </button>
      ) : null}
    </div>
  );
}
