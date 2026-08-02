import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';

/** 通用 Markdown 渲染组件（支持 GFM 表格/删除线/任务列表 + KaTeX 数学公式） */
export function RichText({
  text,
  collapsed = false,
  compact = false,
  allowLinks = true,
  className = '',
}: {
  text: string;
  collapsed?: boolean;
  compact?: boolean;
  allowLinks?: boolean;
  className?: string;
}) {
  return (
    <div className={`rich-text ${compact ? 'compact' : ''} ${collapsed ? 'collapsed' : ''} ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          a: ({ href, children, ...props }) => {
            if (!allowLinks) return <span>{children}</span>;
            const external = href && /^https?:\/\//.test(href);
            return (
              <a href={href} target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined} {...props}>
                {children}
              </a>
            );
          },
        }}
        urlTransform={(url) => {
          if (/^(https?:)?\/\/|#|mailto:/.test(url)) return url;
          return '';
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
