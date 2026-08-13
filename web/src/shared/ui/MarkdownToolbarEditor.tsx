import { useCallback, useRef, useState } from 'react';
import MDEditor from '@uiw/react-md-editor';
import { GripHorizontal } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  Bold,
  Italic,
  Strikethrough,
  Heading1,
  Heading2,
  List,
  ListOrdered,
  Code,
  Quote,
  Link,
  Image,
  Minus,
  SquarePen,
  Eye,
} from 'lucide-react';
import { RichText } from './RichText';
import { useUpload } from './useUpload';

interface ToolbarAction {
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  title: string;
  wrap?: { prefix: string; suffix: string };
  linePrefix?: string;
}

const TOOLBAR_ACTIONS: (ToolbarAction | 'divider')[] = [
  { icon: Bold, title: '粗体', wrap: { prefix: '**', suffix: '**' } },
  { icon: Italic, title: '斜体', wrap: { prefix: '*', suffix: '*' } },
  { icon: Strikethrough, title: '删除线', wrap: { prefix: '~~', suffix: '~~' } },
  'divider',
  { icon: Heading1, title: '一级标题', linePrefix: '# ' },
  { icon: Heading2, title: '二级标题', linePrefix: '## ' },
  'divider',
  { icon: List, title: '无序列表', linePrefix: '- ' },
  { icon: ListOrdered, title: '有序列表', linePrefix: '1. ' },
  { icon: Quote, title: '引用', linePrefix: '> ' },
  'divider',
  { icon: Code, title: '行内代码', wrap: { prefix: '`', suffix: '`' } },
  { icon: Link, title: '链接', wrap: { prefix: '[', suffix: '](url)' } },
  { icon: Image, title: '图片', wrap: { prefix: '![alt](', suffix: ')' } },
  { icon: Minus, title: '分割线', linePrefix: '\n---\n' },
];

export function MarkdownToolbarEditor({
  value,
  onChange,
  height: initialHeight = 280,
  minHeight = 160,
  maxHeight = 600,
  placeholder = '题目描述，支持 Markdown 格式...',
  toast,
}: {
  value: string;
  onChange: (value: string) => void;
  height?: number;
  minHeight?: number;
  maxHeight?: number;
  placeholder?: string;
  /** 上传图片失败/超限提示（不传则静默） */
  toast?: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [preview, setPreview] = useState(false);
  const [height, setHeight] = useState(initialHeight);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dragRef = useRef<{ startY: number; startH: number } | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const { uploading: imageUploading, upload: uploadImage } = useUpload('editor', toast ? (msg) => toast('error', msg) : undefined);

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

  const apply = useCallback(
    (action: ToolbarAction) => {
      const el = textareaRef.current;
      if (!el) return;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const before = value.slice(0, start);
      const selected = value.slice(start, end);
      const after = value.slice(end);

      let next: string;
      let cursorOffset: number;

      if (action.wrap) {
        next = before + action.wrap.prefix + (selected || '文本') + action.wrap.suffix + after;
        cursorOffset = selected
          ? start + action.wrap.prefix.length + selected.length + action.wrap.suffix.length
          : start + action.wrap.prefix.length;
      } else if (action.linePrefix) {
        const lineStart = before.lastIndexOf('\n') + 1;
        next = value.slice(0, lineStart) + action.linePrefix + value.slice(lineStart);
        cursorOffset = lineStart + action.linePrefix.length;
      } else {
        return;
      }

      onChange(next);
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(cursorOffset, cursorOffset);
      });
    },
    [value, onChange],
  );

  /** 图片按钮：选文件 → 上传 COS（editor 目录）→ 在光标处插入 markdown 图片 */
  const onImageClick = () => imageInputRef.current?.click();

  const onImageFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const url = await uploadImage(file);
    if (!url) return;
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const markdown = `![图片](${url})`;
    onChange(value.slice(0, start) + markdown + value.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + markdown.length, start + markdown.length);
    });
  };

  return (
    <div data-color-mode="light" className="md-editor-wrap">
      <div className="md-toolbar">
        <div className="md-toolbar-group">
          {TOOLBAR_ACTIONS.map((action, i) => {
            if (action === 'divider') return <span key={`d-${i}`} className="md-divider" />;
            const Icon = action.icon;
            if (action.title === '图片') {
              return (
                <button
                  key={action.title}
                  type="button"
                  title={imageUploading ? '上传中…' : action.title}
                  className={imageUploading ? 'disabled' : ''}
                  onClick={onImageClick}
                >
                  <Icon size={14} strokeWidth={2.2} />
                </button>
              );
            }
            return (
              <button
                key={action.title}
                type="button"
                title={action.title}
                onClick={() => apply(action)}
              >
                <Icon size={14} strokeWidth={2.2} />
              </button>
            );
          })}
        </div>
        <div className="md-toggle">
          <button
            type="button"
            className={!preview ? 'active' : ''}
            title="编辑"
            onClick={() => setPreview(false)}
          >
            <SquarePen size={12} />
            <span className="md-toggle-label">编辑</span>
          </button>
          <button
            type="button"
            className={preview ? 'active' : ''}
            title="预览"
            onClick={() => setPreview(true)}
          >
            <Eye size={12} />
            <span className="md-toggle-label">预览</span>
          </button>
        </div>
      </div>
      {preview ? (
        <div className="md-preview-pane" style={{ height: `${height}px` }}>
          <RichText text={value} />
        </div>
      ) : (
        <textarea
          ref={textareaRef}
          className="md-textarea"
          style={{ height: `${height}px` }}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          spellCheck={false}
        />
      )}
      <div className="md-resize-handle" onMouseDown={onDragStart} title="拖动调整高度">
        <GripHorizontal size={14} />
      </div>
      <input ref={imageInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={onImageFile} />
    </div>
  );
}
