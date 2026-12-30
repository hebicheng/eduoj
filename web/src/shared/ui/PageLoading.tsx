/** 与 index.html 的启动占位共用样式。已有导航时只显示进度条。 */
export function PageLoading({ label = '正在加载页面', bar = false }: { label?: string; bar?: boolean }) {
  return <div className={bar ? 'page-loading page-loading-bar' : 'page-loading'} role="status" aria-label={label} />;
}
