import { AppLink } from './AppLink';
import { useEffect, useState, type ReactNode } from 'react';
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
  /** 富文本图片点击预览：记录当前查看的原图 URL，null 表示关闭 */
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // ESC 关闭大图预览
  useEffect(() => {
    if (!lightboxUrl) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLightboxUrl(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxUrl]);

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
              <AppLink href={href} target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined} {...props}>
                {children}
              </AppLink>
            );
          },
          // 富文本图片：容器内限宽显示（styles .rich-text img），点击弹出原图预览
          img: ({ src, alt }) => (
            <img
              src={src}
              alt={alt}
              loading="lazy"
              onClick={(event) => {
                event.stopPropagation();
                if (src) setLightboxUrl(src);
              }}
            />
          ),
        }}
        urlTransform={(url, key) => {
          if (key === 'src' && /^\/new\/uploads\/[a-z0-9/-]+\.(png|jpg|gif|webp)$/i.test(url)) return url;
          if (/^(https?:)?\/\/|#|mailto:/.test(url)) return url;
          return '';
        }}
      >
        {text}
      </ReactMarkdown>
      {lightboxUrl ? (
        <div className="rich-text-lightbox" onClick={() => setLightboxUrl(null)} role="dialog" aria-label="图片预览">
          <img src={lightboxUrl} alt="预览大图" />
        </div>
      ) : null}
    </div>
  );
}
