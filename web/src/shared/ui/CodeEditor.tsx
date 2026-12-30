import { Skeleton } from './Skeleton';
import '../monaco';
import { useCallback, useEffect, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import { GripHorizontal } from 'lucide-react';
import type { editor } from 'monaco-editor';

export interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language?: string;
  height?: number;
  minHeight?: number;
  maxHeight?: number;
  loading?: string;
  options?: editor.IStandaloneEditorConstructionOptions;
}

function findScrollableParent(el: HTMLElement | null): HTMLElement {
  let node = el?.parentElement;
  while (node) {
    const style = getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY)) return node;
    node = node.parentElement;
  }
  return document.documentElement;
}

/** Monaco 代码编辑器（可拖动调整高度 + 滚轮在边界时滚动外层页面） */
export function CodeEditor({
  value,
  onChange,
  language = 'plaintext',
  height: initialHeight = 200,
  minHeight = 120,
  maxHeight = 600,
  loading,
  options,
}: CodeEditorProps) {
  const [height, setHeight] = useState(initialHeight);
  const dragRef = useRef<{ startY: number; startH: number } | null>(null);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const onMount: OnMount = useCallback((ed) => {
    editorRef.current = ed;
  }, []);

  // 原生滚轮（捕获阶段）：编辑器到边界时接管，滚动外层页面
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onWheel = (e: WheelEvent) => {
      const ed = editorRef.current;
      if (!ed) return;
      const scrollTop = ed.getScrollTop();
      const scrollHeight = ed.getScrollHeight();
      const layoutHeight = ed.getLayoutInfo().height;
      const canScrollUp = scrollTop > 1;
      const canScrollDown = scrollTop + layoutHeight < scrollHeight - 2;
      const wantUp = e.deltaY < 0;
      const wantDown = e.deltaY > 0;
      // 编辑器已经到边界、且用户还想往同一个方向滚 → 接管给外层
      if ((wantUp && !canScrollUp) || (wantDown && !canScrollDown)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        // 找到最近的真实滚动容器（模态抽屉可滚动 → 滚抽屉；否则滚页面）
        const scrollable = findScrollableParent(container);
        if (scrollable === document.documentElement || scrollable === document.body) {
          window.scrollBy({ top: e.deltaY, behavior: 'auto' });
        } else {
          scrollable.scrollTop += e.deltaY;
        }
      }
    };
    // capture:true 确保先于 Monaco 的 wheel handler 执行
    container.addEventListener('wheel', onWheel, { passive: false, capture: true });
    return () => container.removeEventListener('wheel', onWheel, { capture: true });
  }, []);

  const onDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    dragRef.current = { startY: e.clientY, startH: height };
    const onMove = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      const next = dragRef.current.startH + (ev.clientY - dragRef.current.startY);
      setHeight(Math.max(minHeight, Math.min(maxHeight, next)));
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [height, minHeight, maxHeight]);

  return (
    <div className="code-editor-resizable" ref={containerRef}>
      <Editor
        height={`${height}px`}
        language={language}
        value={value}
        onChange={(v) => onChange(v || '')}
        options={{ ...options }}
        loading={loading ?? <Skeleton layout="code" label="正在加载编辑器" />}
        onMount={onMount}
      />
      <div className="md-resize-handle" onMouseDown={onDragStart} title="拖动调整高度">
        <GripHorizontal size={14} />
      </div>
    </div>
  );
}
