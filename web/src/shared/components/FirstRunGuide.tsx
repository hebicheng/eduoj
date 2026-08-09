import { CheckCircle2, ChevronRight, X } from 'lucide-react';

export interface FirstRunStep<T extends string = string> {
  key: T;
  label: string;
  /** done=已完成（通常是基本信息）；active=引导焦点步（下一步） */
  state: 'done' | 'active' | 'todo';
}

/**
 * 首次创建后的一次性配置引导条（URL 带 fresh=1 触发，关闭后移除参数）。
 * 步骤由调用方传入：基本信息(done) → 主内容步(active) → 后续步(todo)。
 * active 焦点步始终高亮，直到用户点进它所在的 tab；每步可点击跳转。
 */
export function FirstRunGuide<T extends string>({ title, steps, active, onJump, onClose }: {
  title: string;
  steps: FirstRunStep<T>[];
  active: T;
  onJump: (key: T) => void;
  onClose: () => void;
}) {
  return (
    <div className="first-run-guide">
      <div className="frg-title">
        <CheckCircle2 />
        <b>{title}</b>
        <div className="sp" />
        <button type="button" title="关闭引导" onClick={onClose}><X /></button>
      </div>
      <div className="frg-steps">
        {steps.map((s, index) => {
          // 焦点步（active）在用户到达之前一直高亮；用户当前所在的步优先高亮
          const state = s.state === 'done' ? 'done' : active === s.key ? 'active' : s.state === 'active' ? 'active' : 'todo';
          return (
            <button key={s.key} type="button" className={`frg-step ${state}`} onClick={() => onJump(s.key)}>
              <span className="frg-dot">
                {s.state === 'done' ? <CheckCircle2 /> : <span className="frg-num">{index + 1}</span>}
              </span>
              <span>{s.label}</span>
              <ChevronRight />
            </button>
          );
        })}
      </div>
    </div>
  );
}
