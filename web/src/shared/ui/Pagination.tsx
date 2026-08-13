import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * 通用分页器（docs/19：从用户管理页抽公共，对齐题库分页样式）。
 * 服务端分页列表统一使用：总数统计 + 页码组（≤5 全显，>5 首/尾省略）。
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

function paginationItems(page: number, totalPages: number) {
  if (totalPages <= 5) return Array.from({ length: totalPages }, (_, index) => index + 1);
  return [1, 2, 3, 'ellipsis', totalPages].filter((item, index, list) => list.indexOf(item) === index) as Array<number | 'ellipsis'>;
}

export function Pagination({ page, totalPages, total, pageSize, onChange, className, note }: PaginationProps) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className={`pager flex items-center justify-between mt-16 ${className ?? ''}`}>
      <span className="muted t-sm">第 {from}–{to} 条，共 {total.toLocaleString()} 条{note}</span>
      <div className="flex gap-6">
        <button type="button" className="btn btn-sm btn-ghost btn-icon" disabled={page <= 1} aria-label="上一页"
          onClick={() => onChange(Math.max(1, page - 1))}><ChevronLeft width={14} height={14} /></button>
        {paginationItems(page, totalPages).map((item) => item === 'ellipsis' ? (
          <button key={`ellipsis-${page}`} type="button" className="btn btn-sm btn-ghost" disabled>…</button>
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
