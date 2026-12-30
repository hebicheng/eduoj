import { useCallback, useEffect, useRef, useState } from 'react';
import type { SetStateAction } from 'react';

/** 调用方按资源标识挂载。写入成功后，旧读取不能再覆盖本地结果。 */
export function useRemoteData<T>(fetchData: () => Promise<T>, initial: T, enabled: boolean) {
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(enabled);
  const [failed, setFailed] = useState(false);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    const current = ++request.current;
    setLoading(true);
    setFailed(false);
    try {
      const result = await fetchData();
      if (current === request.current) setData(result);
    } catch {
      if (current === request.current) setFailed(true);
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [enabled, fetchData]);

  useEffect(() => {
    if (enabled) void refresh();
    else {
      setData(initial);
      setLoading(false);
      setFailed(false);
    }
    return () => { ++request.current; };
  }, [enabled, refresh, initial]);

  const update = useCallback((next: SetStateAction<T>) => {
    ++request.current;
    setData(next);
    setLoading(false);
  }, []);
  return { data, loading, failed, refresh, update };
}
