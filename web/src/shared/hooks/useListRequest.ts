import { useCallback, useEffect, useRef, useState } from 'react';

/** 仅最新的分页或筛选请求可更新列表及其关联统计。 */
export function useListRequest(background = false) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const sequence = useRef(0);
  const retry = useRef<() => void>(() => {});
  useEffect(() => () => { ++sequence.current; }, []);

  const run = useCallback(function request<T>(
    fetchPage: () => Promise<T>,
    apply: (page: T, isCurrent: () => boolean) => void,
  ) {
    const id = ++sequence.current;
    const isCurrent = () => id === sequence.current;
    retry.current = () => request(fetchPage, apply);
    setStatus(previous => background && previous === 'ready' ? previous : 'loading');
    fetchPage().then(page => {
      if (!isCurrent()) return;
      apply(page, isCurrent);
      setStatus('ready');
    }).catch(() => {
      if (isCurrent()) setStatus(previous => background && previous === 'ready' ? previous : 'failed');
    });
  }, [background]);

  return { run, loading: status === 'loading', failed: status === 'failed', retry: retry.current };
}
