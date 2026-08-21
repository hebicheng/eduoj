import { useEffect, useState } from 'react';
import { api } from '../api';
import type { PublicSiteInfo } from '../types';
import { SITE_CHANGED_EVENT } from './siteBrand';

const SITE_CACHE_KEY = 'eduoj:site-info';

function readSiteCache(): PublicSiteInfo | undefined {
  try {
    const raw = localStorage.getItem(SITE_CACHE_KEY);
    return raw ? (JSON.parse(raw) as PublicSiteInfo) : undefined;
  } catch {
    return undefined;
  }
}

function writeSiteCache(info: PublicSiteInfo) {
  try {
    localStorage.setItem(SITE_CACHE_KEY, JSON.stringify(info));
  } catch {
    /* 隐私模式/禁用存储时静默 */
  }
}

/**
 * 站点公开信息（系统设置 siteName/logo/subtitle 等）：菜单栏、登录/注册/找回密码、
 * 答题页导航等所有需要展示站点品牌的组件共用。
 *
 * - 返回值 undefined = 仍在加载（品牌区应显示骨架占位，避免"先显示默认名再闪成配置名"）；
 * - 首次访问：localStorage 无缓存 → undefined → 骨架 → 加载后显示配置名；
 *   之后访问：先读缓存直接显示配置名，再后台刷新。
 * - 系统设置保存后经 SITE_CHANGED_EVENT 广播刷新并更新缓存。
 */
export function useSiteInfo(): PublicSiteInfo | undefined {
  const [siteInfo, setSiteInfo] = useState<PublicSiteInfo | undefined>(readSiteCache);
  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      api.publicSite()
        .then((info) => {
          if (!mounted) return;
          setSiteInfo(info);
          writeSiteCache(info);
        })
        .catch(() => {});
    };
    refresh();
    window.addEventListener(SITE_CHANGED_EVENT, refresh);
    return () => {
      mounted = false;
      window.removeEventListener(SITE_CHANGED_EVENT, refresh);
    };
  }, []);
  return siteInfo;
}
