import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * 通用分页器（docs/19：从用户管理页抽公共，对齐题库分页样式）。
 * 服务端分页列表统一使用：总数统计 + 页码组。
 *
 * 页码窗口遵循业界最佳实践（对齐 Ant Design 等）：
 *   - 总页数较少（≤ 2*sibling+5）时全部平铺，不出现省略号；
 *   - 否则以「当前页」为中心滑动窗口：1 … (cur-1) cur (cur+1) … last，
 *     靠近首/尾时自动展开为 1 2 3 4 5 … last / 1 … (last-4)…last。
 * 这样点击任意页码后窗口会跟随移动，而非永远停在 1 2 3 … last。
 *
 * note 用于附加说明文字（如「匹配结果」「（总计 N 条）」），可选。
 */
interface PaginationProps {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  onChange: (page: number) => void;
  className?: string;
  note?: string;
}

/**
 * 计算要渲染的页码序列（数字或 'ellipsis' 占位）。
 * @param current    当前页（1-based）
 * @param totalPages 总页数
 * @param siblingCount 当前页左右各保留的相邻页数
 */
export function paginationItems(
  current: number,
  totalPages: number,
  siblingCount = 1,
): Array<number | 'ellipsis'> {
  const range = (start: number, end: number): number[] =>
    Array.from({ length: end - start + 1 }, (_, i) => start + i);

  // 总页数较少时全部平铺，省略号没有意义
  const totalNumbersToShow = siblingCount * 2 + 5; // 首 + 尾 + 当前 + 2*兄弟 + 2*省略号占位
  if (totalPages <= totalNumbersToShow) {
    return range(1, totalPages);
  }

  const first = 1;
  const last = totalPages;
  const left = Math.max(current - siblingCount, first);
  const right = Math.min(current + siblingCount, last);

  const showLeftEllipsis = left > first + 1;
  const showRightEllipsis = right < last - 1;

  if (!showLeftEllipsis && showRightEllipsis) {
    // 靠近首页：1 2 3 4 5 … last
    const leftCount = totalNumbersToShow - 2; // 为末页与右侧省略号预留
    return [...range(1, leftCount), 'ellipsis', last];
  }

  if (showLeftEllipsis && !showRightEllipsis) {
    // 靠近末页：1 … (last-leftCount+1) … last
    const rightCount = totalNumbersToShow - 2;
    return [first, 'ellipsis', ...range(last - rightCount + 1, last)];
  }

  // 两端都需要省略号：1 … (cur-1) cur (cur+1) … last
  return [first, 'ellipsis', ...range(left, right), 'ellipsis', last];
}

export function Pagination({ page, totalPages, total, pageSize, onChange, className, note }: PaginationProps) {
  if (total === 0 && page <= 1) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className={`pager flex items-center justify-between mt-16 ${className ?? ''}`}>
      <span className="muted t-sm">
        {from <= to && <>第 {from}–{to} 条，</>}共 {total.toLocaleString()} 条{note}
      </span>
      <div className="flex gap-6">
        <button type="button" className="btn btn-sm btn-ghost btn-icon" disabled={page <= 1} aria-label="上一页"
          onClick={() => onChange(Math.max(1, page - 1))}><ChevronLeft width={14} height={14} /></button>
        {paginationItems(page, totalPages).map((item, index) => item === 'ellipsis' ? (
          <button key={`ellipsis-${index}`} type="button" className="btn btn-sm btn-ghost" disabled aria-label="更多页">…</button>
        ) : (
          <button key={item} type="button" className={`btn btn-sm ${page === item ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => onChange(item)}>{item}</button>
        ))}
        <button type="button" className="btn btn-sm btn-ghost btn-icon" disabled={page >= totalPages} aria-label="下一页"
          onClick={() => onChange(Math.min(totalPages, page + 1))}><ChevronRight width={14} height={14} /></button>
      </div>
    </div>
  );
}
