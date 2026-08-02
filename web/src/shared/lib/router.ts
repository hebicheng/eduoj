export function normalizeAppPath(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '/';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function currentAppRoute(): string {
  return `${window.location.pathname}${window.location.search || ''}` || '/';
}

export function navigate(path: string, options: { replace?: boolean } = {}) {
  const next = normalizeAppPath(path);
  const current = `${window.location.pathname}${window.location.search || ''}`;
  if (current === next) return;
  history[options.replace ? 'replaceState' : 'pushState']({}, '', next);
  window.dispatchEvent(new PopStateEvent('popstate'));
}
