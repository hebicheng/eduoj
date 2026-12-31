import { isUnavailable } from '../api/http';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SetStateAction } from 'react';

/** 调用方按资源标识挂载。写入成功后，旧读取不能再覆盖本地结果。 */
export function useRemoteData<T>(fetchData: () => Promise<T>, initial: T, enabled: boolean) {
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(enabled);
  const [failure, setFailure] = useState<{ source: typeof fetchData; error: unknown } | null>(null);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    const current = ++request.current;
    setLoading(true);
    setFailure(null);
    try {
      const result = await fetchData();
      if (current === request.current) setData(result);
    } catch (error) {
      if (current !== request.current) return;
      if (isUnavailable(error)) setData(initial);
      setFailure({ source: fetchData, error });
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [enabled, fetchData, initial]);

  useEffect(() => {
    if (enabled) void refresh();
    else {
      setData(initial);
      setLoading(false);
      setFailure(null);
    }
    return () => { ++request.current; };
  }, [enabled, refresh, initial]);

  const update = useCallback((next: SetStateAction<T>) => {
    ++request.current;
    setFailure(null);
    setData(next);
    setLoading(false);
  }, []);
  const failed = failure?.source === fetchData;
  return { data, loading, failed, error: failed ? failure.error : undefined, refresh, update };
}
