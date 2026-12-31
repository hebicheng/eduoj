import { isUnavailable } from '../api/http';
import { useCallback, useEffect, useRef, useState } from 'react';

/** 仅最新的分页或筛选请求可更新列表及其关联统计。 */
export function useListRequest(background = false) {
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'failed'; error?: unknown }>({ status: 'loading' });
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
    // 权限已收回时，下一次轮询成功前不能重新显示旧列表。
    setState(previous => isUnavailable(previous.error) || (background && previous.status === 'ready')
      ? previous : { status: 'loading' });
    fetchPage().then(page => {
      if (!isCurrent()) return;
      apply(page, isCurrent);
      setState({ status: 'ready' });
    }).catch((cause) => {
      if (!isCurrent()) return;
      setState(previous => !isUnavailable(cause) &&
        (isUnavailable(previous.error) || (background && previous.status === 'ready'))
        ? previous : { status: 'failed', error: cause });
    });
  }, [background]);

  const { status, error } = state;
  return { run, error, loading: status === 'loading', failed: status === 'failed', retry: retry.current };
}
