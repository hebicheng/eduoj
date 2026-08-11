import { PartyPopper, Settings2 } from 'lucide-react';
import { useState } from 'react';
import type { Contest, ContestProblemListItem } from '../../../../shared/types';
import { BalloonsTab } from './BalloonsTab';
import { BalloonConfigTab } from './BalloonConfigTab';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 比赛管理工具（ACM）：发气球 + 颜色配置。仅拥有者/超管可见。 */
export function ContestToolsTab({ contest, problems, toast, onContestRefresh }: {
  contest: Contest;
  problems: ContestProblemListItem[];
  toast: ToastFn;
  onContestRefresh?: () => void;
}) {
  const [subTab, setSubTab] = useState<'balloons' | 'config'>('balloons');
  // 配置保存后自增，触发发气球列表重载（颜色同步生效）
  const [configVersion, setConfigVersion] = useState(0);

  return (
    <div className="mt-16 card card-pad">
      <div className="tools-subtabs">
        <button className={subTab === 'balloons' ? 'active' : ''} onClick={() => setSubTab('balloons')}>
          <PartyPopper style={{ width: 15, height: 15 }} />发气球
        </button>
        <button className={subTab === 'config' ? 'active' : ''} onClick={() => setSubTab('config')}>
          <Settings2 style={{ width: 15, height: 15 }} />配置
        </button>
      </div>

      {subTab === 'balloons' ? (
        <BalloonsTab key={configVersion} contest={contest} problems={problems} toast={toast} />
      ) : (
        <BalloonConfigTab
          contest={contest}
          problems={problems}
          toast={toast}
          onSaved={() => {
            setConfigVersion((version) => version + 1);
            onContestRefresh?.();
          }}
        />
      )}
    </div>
  );
}
