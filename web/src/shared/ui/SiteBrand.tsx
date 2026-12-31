import { useLayoutEffect, useRef, useState } from 'react';
import { DEFAULT_SITE_MARK, fitBrandFontSize, splitBrand } from '../lib/siteBrand';
import type { PublicSiteInfo } from '../types';
import { AppLink } from './AppLink';

export function SiteMark({ logoUrl, size = 30 }: { logoUrl?: string; size?: number }) {
  const url = logoUrl?.trim();
  const [failedUrl, setFailedUrl] = useState<string>();
  const custom = !!url && url !== failedUrl;
  return (
    <img
      className={custom ? 'site-mark custom' : 'site-mark'}
      width={size}
      height={size}
      alt=""
      src={custom ? url : DEFAULT_SITE_MARK}
      onError={custom ? () => setFailedUrl(url) : undefined}
    />
  );
}

function SicnuWordmark() {
  return (
    <svg className="site-wordmark" viewBox="0 0 248 40" fill="none" stroke="currentColor" aria-hidden="true">
      <g strokeWidth="7.2">
        <path d="M27.3 11.9C26.2 1.2 5 1 5 11.8C5 22.4 28.2 16.2 28.2 28.2C28.2 39.3 4.8 39 4 27.7" />
        <path d="M42 1.2V38.8M84.2 14C80 1.4 54 0 54 20C54 40 80 38.6 84.2 26M97 38.8V1.2M96.2 3.2L120.9 36.8M120 38.8V1.2M135 1.2V23.5C135 40.6 161 40.6 161 23.5V1.2" />
        <g stroke="var(--wordmark-accent, #494de0)">
          <ellipse cx="196" cy="20" rx="15.8" ry="16.2" />
          <path d="M244 1.2V24.2C244 40 222.2 40.2 221.8 25" />
        </g>
      </g>
    </svg>
  );
}

function BrandName({ name }: { name: string }) {
  const { prefix, accent } = splitBrand(name);
  const ref = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState(17);
  useLayoutEffect(() => {
    const node = ref.current;
    if (node) setSize(fitBrandFontSize(name, node.clientWidth));
  }, [name]);
  return (
    <span className="name" ref={ref} style={{ fontSize: size }}>
      <span>{prefix}</span>{accent && <span className="brand-accent">{accent}</span>}
    </span>
  );
}

export function SiteBrand({ site }: { site: PublicSiteInfo | null | undefined }) {
  const name = site?.siteName?.trim() || 'EduOJ';
  return (
    <AppLink className="brand" href="/" aria-label={site === undefined ? '首页' : name}>
      <SiteMark key={site?.logoUrl} logoUrl={site?.logoUrl} />
      {site === undefined ? <span className="brand-skeleton" aria-hidden />
        : name === 'SICNU OJ' ? <SicnuWordmark /> : <BrandName key={name} name={name} />}
    </AppLink>
  );
}
