export const appBase = import.meta.env.BASE_URL.replace(/\/$/, '');

/** Only prefix local, root-relative application links. Keep external and fragment URLs intact. */
export function appHref(path: string): string;
export function appHref(path?: string): string | undefined;
export function appHref(path?: string) {
  if (!appBase || !path?.startsWith('/') || path.startsWith('//')) return path;
  return appBase + path;
}
