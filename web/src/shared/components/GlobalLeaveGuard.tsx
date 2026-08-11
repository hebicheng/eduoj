import { useEffect, useState } from 'react';
import { forceNavigate, onRouteBlocked } from '../lib/router';
import { ConfirmDialog } from '../ui';

/**
 * 全局离开守卫确认层（独立 React root，见 main.tsx）：
 * 编辑页有未保存修改时，浏览器前进/后退与站内 navigate 跳转会被拦截，
 * 由这里统一弹出确认框；确认后 forceNavigate 继续导航。
 */
export function GlobalLeaveGuard() {
  const [blockedNav, setBlockedNav] = useState<string | null>(null);

  useEffect(() => {
    return onRouteBlocked((target) => setBlockedNav(target));
  }, []);

  return (
    <ConfirmDialog
      open={blockedNav != null}
      title="有未保存的修改"
      detail="当前页面有尚未保存的修改，离开将丢失；赛题、公告等即时操作已生效不会回退。"
      confirmText="放弃修改并离开"
      danger
      onCancel={() => setBlockedNav(null)}
      onConfirm={() => {
        const target = blockedNav;
        setBlockedNav(null);
        if (target) forceNavigate(target);
      }}
    />
  );
}
