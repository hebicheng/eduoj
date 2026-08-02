/** 运行 / 提交 摘要，跨组件共享的 KPI 形状 */
export interface SummaryLike {
  timeMs?: number;
  memoryKb?: number;
  passed: number;
  total: number;
}
