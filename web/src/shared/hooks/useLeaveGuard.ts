import { useEffect } from 'react';
import { setLeaveGuard } from '../lib/router';

/**
 * 编辑页未保存修改守卫：
 * isDirty 为 true 时注册全局守卫，浏览器后退 / 站内 navigate 离开会被拦截并弹出确认。
 * 编辑页自身的返回/取消按钮仍用内联 ConfirmDialog 提供更精确的上下文提示。
 */
export function useLeaveGuard(isDirty: boolean, enabled = true) {
  useEffect(() => {
    if (!enabled) {
      setLeaveGuard(null);
      return;
    }
    setLeaveGuard(() => isDirty);
    return () => setLeaveGuard(null);
  }, [isDirty, enabled]);
}
