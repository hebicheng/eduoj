import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, type TagStatusMap } from '../api';

/**
 * 标签输入组件（chip 输入 + 标签库联想）：
 * - 已选标签以 chip 展示，可点 × 删除
 * - 输入防抖联想标签库候选（仅 approved），点击/回车添加
 * - 审核状态区分：approved 普通样式 / pending 虚线橙边（待审核）/ rejected 虚线红边（已驳回）
 */
export function TagInput({ value, onChange, placeholder = '输入标签后回车添加', tone }: {
  value: string[];
  onChange: (tags: string[]) => void;
  placeholder?: string;
  /** 色调：'ac' = 绿色（白名单/允许类语义，且不显示审核状态旗标） */
  tone?: 'ac';
}) {
  const [input, setInput] = useState('');
  const [statusMap, setStatusMap] = useState<TagStatusMap>({});
  const [suggestions, setSuggestions] = useState<Array<{ name: string }>>([]);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);

  // 加载全量标签状态（approved/pending/rejected），用于 chip 样式与联想基础
  useEffect(() => {
    api.listTagStatuses()
      .then(setStatusMap)
      .catch(() => {});
  }, []);

  // 点击外部关闭候选
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const onInput = (kw: string) => {
    setInput(kw);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(async () => {
      if (!kw.trim()) { setSuggestions([]); setOpen(false); return; }
      try {
        const list = await api.listTagCandidates(kw.trim());
        setSuggestions(list.filter((t) => !value.includes(t.name)));
        setOpen(true);
      } catch {
        setSuggestions([]);
        setOpen(false);
      }
    }, 250);
  };

  const addTag = (name: string) => {
    const t = name.trim().replace(/,/g, '');
    if (!t || value.includes(t)) return;
    onChange([...value, t]);
    setInput('');
    setSuggestions([]);
    setOpen(false);
  };

  return (
    <div className="tag-input" ref={wrapRef} onClick={() => wrapRef.current?.querySelector('input')?.focus()}>
      {value.map((t) => {
        const st = statusMap[t];
        const rejected = st === 'rejected';
        const pending = !rejected && st !== 'approved'; // pending 或库中不存在（未保存的新标签）
        const approved = st === 'approved'; // 标签库中已存在的标签 → 主题色
        // 白名单等 tone 场景：绿色 chip，不显示审核状态
        const plain = tone === 'ac';
        return (
          <span
            key={t}
            className={`tag muted${tone ? ` tone-${tone}` : ''}${approved && !plain ? ' brand' : ''}${!plain && pending ? ' pending' : ''}${!plain && rejected ? ' rejected' : ''}`}
          >
            {t}
            <button
              type="button"
              className="tag-x"
              aria-label={`移除 ${t}`}
              onClick={(e) => { e.stopPropagation(); onChange(value.filter((x) => x !== t)); }}
            >
              <X size={11} />
            </button>
          </span>
        );
      })}
      <input
        value={input}
        onChange={(e) => onInput(e.target.value)}
        onKeyDown={(e) => {
          // IME 组合中（中文输入法确认候选的回车/逗号、删拼音的退格）一律不触发提交逻辑
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(input); }
          else if (e.key === 'Backspace' && !input && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => { if (input.trim()) addTag(input); }}
        placeholder={value.length ? '' : placeholder}
      />
      {open && suggestions.length ? (
        <div className="tag-suggest">
          {suggestions.map((s) => (
            <button key={s.name} type="button" onMouseDown={(e) => { e.preventDefault(); addTag(s.name); }}>{s.name}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
