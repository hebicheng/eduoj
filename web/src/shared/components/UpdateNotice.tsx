import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useAppUpdateCheck } from '../hooks/useAppUpdateCheck';
import { Button } from '../ui';

/**
 * 前端更新提示：独立 root 挂载（main.tsx），不侵入 App 各 return 分支。
 * 检测到 dist 更新后显示底部提示条，用户可立即刷新或稍后。
 */
export function UpdateNoticeHost() {
  const [show, setShow] = useState(false);
  useAppUpdateCheck(() => setShow(true));
  if (!show) return null;
  return (
    <div className="update-notice" role="alert">
      <div>
        <div className="txt">发现新版本，刷新后生效</div>
        <div className="sub">页面功能已更新，建议立即刷新</div>
      </div>
      <Button className="btn-primary btn-sm" icon={<RotateCcw width={14} height={14} />} onClick={() => window.location.reload()}>
        立即刷新
      </Button>
      <Button className="btn-ghost btn-sm" onClick={() => setShow(false)}>稍后</Button>
    </div>
  );
}
