import type { ComponentProps } from 'react';
import { appHref } from '../lib/basePath';
import { isKnownRoute, navigate } from '../lib/router';

export function AppLink({ href, onClick, ...props }: ComponentProps<'a'>) {
  return (
    <a {...props} href={appHref(href)} onClick={event => {
      onClick?.(event);
      const link = event.currentTarget;
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
          event.shiftKey || event.altKey || link.hasAttribute('download') ||
          (link.target && link.target !== '_self')) return;
      // 只有站内页面交给路由。保留文件、锚点、外部地址及新标签页的浏览器行为。
      if (!href?.startsWith('/') || href.startsWith('//') || href.includes('#') ||
          link.origin !== window.location.origin || !isKnownRoute(href.split('?')[0])) return;
      event.preventDefault();
      navigate(href);
    }} />
  );
}
