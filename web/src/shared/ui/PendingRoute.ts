import { createContext } from 'react';

/** 页面模块尚未就绪时，只更新导航提示，正文仍对应上一次已提交的路由。 */
export const PendingRoute = createContext<string | null>(null);
