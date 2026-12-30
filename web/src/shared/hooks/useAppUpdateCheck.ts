import { useEffect, useRef } from 'react';

/** 前端更新检测轮询间隔（毫秒） */
const CHECK_INTERVAL = 60_000;
/** 检测目标：应用首页（Nginx try_files 回退到 index.html） */
const CHECK_URL = import.meta.env.BASE_URL;

/**
 * 前端更新检测（vben-admin 同款机制）：
 * 定时 HEAD 请求首页，对比 ETag / Last-Modified。dist 更新 → index.html 文件变化 →
 * 响应头标识变化 → 触发 onUpdate，由 UI 提示用户刷新。
 *
 * 纯前端实现，无需后端 / Nginx / 构建插件配合；前提是 index.html 未被浏览器强缓存
 * （HEAD 请求带 cache: 'no-cache' 强制回源校验）。
 */
export function useAppUpdateCheck(onUpdate: () => void) {
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;

  useEffect(() => {
    let disposed = false;
    let baseline: string | null = null;
    let timer: number | undefined;

    const check = async () => {
      try {
        const res = await fetch(CHECK_URL, { method: 'HEAD', cache: 'no-cache' });
        const tag = res.headers.get('etag') || res.headers.get('last-modified');
        if (!tag) return;
        if (baseline === null) {
          baseline = tag;
          return;
        }
        if (tag !== baseline && !disposed) onUpdateRef.current();
      } catch {
        // 网络异常 / 离线静默忽略，下轮再试
      }
    };

    void check();
    timer = window.setInterval(check, CHECK_INTERVAL);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
}
