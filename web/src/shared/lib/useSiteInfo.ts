import { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../api';
import type { PublicSiteInfo } from '../types';
import { SITE_CHANGED_EVENT } from './siteBrand';

const SITE_CACHE_KEY = 'eduoj:site-info';

type SiteInfo = PublicSiteInfo | null | undefined;
export const SiteInfoContext = createContext<SiteInfo>(undefined);

export function useSiteInfo() {
  return useContext(SiteInfoContext);
}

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
 * - undefined 表示加载中，null 表示无缓存且请求失败，使用默认标识；
 * - 首次访问：localStorage 无缓存 → undefined → 骨架 → 加载后显示配置名；
 *   之后访问：先读缓存直接显示配置名，再后台刷新。
 * - 系统设置保存后经 SITE_CHANGED_EVENT 广播刷新并更新缓存。
 */
export function useSiteInfoSource(): SiteInfo {
  const [siteInfo, setSiteInfo] = useState<SiteInfo>(readSiteCache);
  useEffect(() => {
    let version = 0;
    const refresh = () => {
      const request = ++version;
      api.publicSite()
        .then((info) => {
          if (request !== version) return;
          setSiteInfo(info);
          writeSiteCache(info);
        })
        .catch(() => {
          if (request === version) setSiteInfo(current => current ?? null);
        });
    };
    refresh();
    window.addEventListener(SITE_CHANGED_EVENT, refresh);
    return () => {
      version++;
      window.removeEventListener(SITE_CHANGED_EVENT, refresh);
    };
  }, []);
  return siteInfo;
}
