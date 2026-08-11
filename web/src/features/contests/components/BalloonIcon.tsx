/** 可着色气球图标：与工具 tab 的 lucide Balloon 同款造型（主体 + 右上高光 + 底部小结绳子），
 *  主体 fill 随题目颜色，描边/高光/绳子独立着色，浅色背景下也清晰。 */
export function BalloonIcon({ color, size = 14, title, className = '' }: {
  color?: string;
  size?: number;
  title?: string;
  className?: string;
}) {
  const fill = color || 'var(--ink-3)';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      style={{ flex: 'none', display: 'inline-block' }}
    >
      {/* 气球主体（lucide Balloon 同款，fill 着色） */}
      <path
        d="M18 8c0 4-3.5 8-6 8s-6-4-6-8a6 6 0 0 1 12 0"
        fill={fill}
        stroke="#fff"
        strokeWidth="1.5"
      />
      {/* 右上高光 */}
      <path
        d="M12 6a2 2 0 0 1 2 2"
        stroke="rgba(255,255,255,.7)"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
      />
      {/* 底部小结 + 绳子（半透明深色，浅色/深色背景下都可见） */}
      <path
        d="M12 16v1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v1"
        stroke="rgba(0,0,0,.28)"
        strokeWidth="1.4"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}
