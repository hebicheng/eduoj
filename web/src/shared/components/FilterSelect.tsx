import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * 受控下拉筛选触发器。只显示标签名（不显示选中值），
 * 选中非"全部"状态时触发器高亮 + 右上角圆点提示。
 * 选中值以 chip 形式由父组件在下方展示。
 */
export function FilterSelect({ icon, label, value, options, onChange }: {
  icon?: React.ReactNode;
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = value !== 'all';

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  return (
    <div className={`filter-select ${open ? 'open' : ''} ${active ? 'active' : ''}`} ref={ref}>
      <button type="button" className="filter-select-trigger" onClick={() => setOpen((v) => !v)}>
        {icon && <span className="filter-select-icon">{icon}</span>}
        <span className="filter-select-label">{label}</span>
        <ChevronDown className="filter-select-caret" />
      </button>
      {active && <span className="filter-select-dot" />}
      {open && (
        <div className="filter-select-menu">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`filter-select-option ${value === option.value ? 'selected' : ''}`}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
