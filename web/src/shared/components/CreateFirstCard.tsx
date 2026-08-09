import { Pencil, Sparkle } from 'lucide-react';
import { Button } from '../../shared/ui';

/** 新建态锁定 Tab 的引导卡：说明"为什么锁、怎么解锁"，一键回基本信息 */
export function CreateFirstCard({ title, detail, onGoBasic }: { title: string; detail: string; onGoBasic: () => void }) {
  return (
    <div className="create-guide-card">
      <Sparkle />
      <b>{title}</b>
      <p>{detail}</p>
      <Button className="btn-primary btn-sm" icon={<Pencil />} onClick={onGoBasic}>去填写基本信息</Button>
    </div>
  );
}
