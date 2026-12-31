import { actionError } from '../api/http';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Loader2, Search, SearchX, X } from 'lucide-react';

/**
 * 搜索框（docs/19，业界最佳实践——Linear/Notion 风格）。
 * - 纯搜索模式：Enter 提交（管理端/比赛列表）
 * - 实时搜索模式（live）：输入防抖（debounceMs，默认 300ms）后自动触发 onSearch，业界最佳实践
 * - 实时候选模式：传入 suggest 后，输入防抖请求候选并下拉展示；
 *   键盘 ↑↓ 选择、Enter 选中或提交、Esc/外部点击关闭、空态"无匹配"、关键字高亮。
 * 视觉克制：浅色底候选面板、单一 hover 选中态、不堆边框。
 */
export interface SearchOption {
  id: string;
  title: string;
  subtitle?: string;
}

interface SearchBoxProps {
  value: string;
  onChange: (value: string) => void;
  /** Enter / 点击搜索时提交 */
  onSearch: (keyword: string) => void;
  /** 实时搜索：输入防抖后自动触发 onSearch（业界最佳实践），不再等 Enter */
  live?: boolean;
  /** 选中候选（实时候选模式） */
  onSelectOption?: (option: SearchOption) => void;
  /** 实时候选：返回候选列表；不传则仅纯搜索模式 */
  suggest?: (keyword: string) => Promise<SearchOption[]>;
  placeholder?: string;
  className?: string;
  debounceMs?: number;
  clearable?: boolean;
}

export function SearchBox({
  value,
  onChange,
  onSearch,
  live,
  onSelectOption,
  suggest,
  placeholder,
  className,
  debounceMs,
  clearable = true,
}: SearchBoxProps) {
  const [error, setError] = useState('');
  const [options, setOptions] = useState<SearchOption[]>([]);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [loading, setLoading] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const seq = useRef(0);
  // live 模式用 ref 持有最新输入，防抖回调内取最新值提交
  const valueRef = useRef(value);
  valueRef.current = value;

  // 外部点击关闭
  useEffect(() => {
    const onDoc = (event: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);

  const runSuggest = (keyword: string) => {
    setError('');
    if (!suggest || !keyword.trim()) {
      setOptions([]);
      setOpen(false);
      return;
    }
    const id = ++seq.current;
    setLoading(true);
    suggest(keyword.trim())
      .then((list) => {
        if (seq.current !== id) return;
        setOptions(list ?? []);
        setOpen(true);
        setHighlight(-1);
      })
      .catch(error => {
        if (seq.current !== id) return;
        setOptions([]);
        setError(actionError(error, '暂时无法获取搜索建议'));
        setOpen(!!boxRef.current?.contains(document.activeElement));
      })
      .finally(() => { if (seq.current === id) setLoading(false); });
  };

  const onInputChange = (next: string) => {
    onChange(next);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (next !== valueRef.current) return;
      runSuggest(next);
      // live：防抖后自动提交搜索（业界最佳实践——停顿即搜）
      if (live) onSearch(next);
    }, debounceMs ?? 300);
  };

  const commit = (keyword: string) => {
    window.clearTimeout(timer.current);
    setOpen(false);
    onSearch(keyword);
  };

  const clear = () => {
    if (timer.current) window.clearTimeout(timer.current);
    seq.current += 1;
    setError('');
    setLoading(false);
    setOptions([]);
    setOpen(false);
    setHighlight(-1);
    valueRef.current = '';
    onChange('');
    onSearch('');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setHighlight((h) => Math.min(options.length - 1, h + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlight((h) => Math.max(-1, h - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (open && highlight >= 0 && options[highlight]) {
        onSelectOption?.(options[highlight]);
        setOpen(false);
      } else {
        commit(valueRef.current);
      }
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  const highlightTitle = (title: string) => {
    const kw = value.trim();
    if (!kw) return title;
    const index = title.toLowerCase().indexOf(kw.toLowerCase());
    if (index < 0) return title;
    return (
      <>
        {title.slice(0, index)}
        <mark className="sb-mark">{title.slice(index, index + kw.length)}</mark>
        {title.slice(index + kw.length)}
      </>
    );
  };

  return (
    <div className={`searchbox sb ${className ?? ''}`} ref={boxRef}>
      <Search width={15} height={15} className="sb-icon" />
      <input
        className="sb-input"
        value={value}
        placeholder={placeholder ?? '搜索…'}
        onChange={(event) => onInputChange(event.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => { if (options.length || loading || error) setOpen(true); }}
      />
      {loading ? <Loader2 width={14} height={14} className="sb-spin" /> : null}
      {!loading && clearable && value ? (
        <button type="button" className="sb-clear" onMouseDown={(event) => event.preventDefault()} onClick={clear} aria-label="清空搜索">
          <X width={14} height={14} />
        </button>
      ) : null}
      {open && (
        <ul className="sb-menu" role="listbox">
          {error ? <li className="sb-empty" role="alert">{error}</li> : options.length === 0 ? (
            <li className="sb-empty"><SearchX width={14} height={14} /> 无匹配结果</li>
          ) : options.map((option, index) => (
            <li
              key={option.id}
              role="option"
              aria-selected={index === highlight}
              className={`sb-item ${index === highlight ? 'active' : ''}`}
              onMouseEnter={() => setHighlight(index)}
              onMouseDown={(event) => { event.preventDefault(); onSelectOption?.(option); setOpen(false); }}
            >
              <div className="sb-title">{highlightTitle(option.title)}</div>
              {option.subtitle ? <div className="sb-sub">{option.subtitle}</div> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
