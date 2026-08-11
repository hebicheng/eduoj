import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';

export interface SelectMenuOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  disabled?: boolean;
}

export function SelectMenu<T extends string>({
  value,
  options,
  onChange,
  placeholder = '请选择',
  icon,
  disabled = false,
  className = '',
}: {
  value: T;
  options: Array<SelectMenuOption<T>>;
  onChange: (value: T) => void;
  placeholder?: string;
  icon?: ReactNode;
  disabled?: boolean;
  /** 透传给根容器，用于尺寸/风格变体（如 compact 编辑器工具栏） */
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.value === value);

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  return (
    <div className={`select-menu ${open ? 'open' : ''} ${disabled ? 'disabled' : ''} ${className}`} ref={ref}>
      <button type="button" className="select-menu-trigger" disabled={disabled} onClick={() => setOpen((value) => !value)}>
        {icon ? <span className="select-menu-icon">{icon}</span> : null}
        <span className="select-menu-value">{selected?.label ?? placeholder}</span>
        <ChevronDown className="select-menu-caret" />
      </button>
      {open ? (
        <div className="select-menu-list">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              disabled={option.disabled}
              className={`select-menu-option ${value === option.value ? 'selected' : ''}`}
              onClick={() => {
                if (option.disabled) return;
                onChange(option.value);
                setOpen(false);
              }}
            >
              <span>{option.label}</span>
              {option.description ? <small>{option.description}</small> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
