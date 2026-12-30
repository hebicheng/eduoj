import { AppLink } from './AppLink';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * 截断提示链接：文本被 CSS 截断（ellipsis）时，悬停显示深色气泡展示全文。
 * 替代原生 title 属性（原生提示延迟长、样式不可控）。
 * - 仅当 scrollWidth 超出 clientWidth（确实被截断）时才显示
 * - 悬停 350ms 后出现，移出立即消失；气泡经 portal 挂到 body，不受表格 overflow 裁剪
 * - 自动避让视口左右边缘，优先显示在元素上方
 */
export function TipLink({ href, text, className = '', onClick }: {
  href: string;
  text: string;
  className?: string;
  onClick?: React.MouseEventHandler<HTMLAnchorElement>;
}) {
  const ref = useRef<HTMLAnchorElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean } | null>(null);

  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    setPos(null);
  }, []);

  const show = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      if (el.scrollWidth <= el.clientWidth + 1) return; // 未被截断，不提示
      const r = el.getBoundingClientRect();
      const below = r.top <= 60; // 上方空间不足则移到下方
      const left = Math.max(8, Math.min(r.left, window.innerWidth - 452));
      setPos({ left, top: below ? r.bottom + 6 : r.top - 6, below });
    }, 350);
  }, []);

  useEffect(() => hide, [hide]);

  return (
    <>
      <AppLink ref={ref} className={className} href={href} onClick={onClick} onMouseEnter={show} onMouseLeave={hide} onBlur={hide}>
        {text}
      </AppLink>
      {pos
        ? createPortal(
            <div
              className={`global-tip ${pos.below ? 'below' : ''}`}
              style={{ left: pos.left, top: pos.top }}
              onMouseLeave={hide}
            >
              {text}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
