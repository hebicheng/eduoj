import type { ComponentProps } from 'react';
import { appHref } from '../lib/basePath';

export function AppLink({ href, ...props }: ComponentProps<'a'>) {
  return <a {...props} href={appHref(href)} />;
}
