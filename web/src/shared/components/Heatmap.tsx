import { useMemo, useState, useEffect } from 'react';

interface HeatCell { date: Date; count: number; lvl: number }
interface HeatmapPoint { date: string | Date; count: number }

function isLeapYear(y: number) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 }

/** 计算热力图数据：从今天往前推一整年（365/366 天），按周分组共 53 周 — TODO: 替换为真实提交记录 */
export function useHeatmapData(today = new Date()) {
  return useMemo(() => {
    const start = new Date(today);
    start.setFullYear(start.getFullYear() - 1);
    const daysInRange = isLeapYear(start.getFullYear()) || isLeapYear(today.getFullYear()) ? 366 : 365;
    const DAYS = daysInRange;
    const cells: HeatCell[] = [];
    for (let i = DAYS - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const week = Math.floor((DAYS - 1 - i) / 7);
      const dow = (DAYS - 1 - i) % 7;
      const wave = Math.sin(i * 0.37) + Math.cos(week * 0.21) + Math.sin(i * 1.13);
      const weekendDamp = (dow === 5 || dow === 6) ? -0.9 : 0.35;
      const recentBoost = week > 40 ? 0.8 : 0;
      const v = wave + weekendDamp + recentBoost + ((i * 73) % 11) / 9 - 0.7;
      const count = Math.max(0, Math.round(v * 6));
      const lvl = v < -0.4 ? 0 : v < 0.4 ? 1 : v < 1.1 ? 2 : v < 1.8 ? 3 : 4;
      cells.push({ date: d, count, lvl });
    }
    return cells;
  }, [today]);
}

function toLevel(count: number) {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 6) return 3;
  return 4;
}

function useHeatmapDataFromPoints(points: HeatmapPoint[]) {
  return useMemo(() => {
    const byDate = new Map<string, number>();
    for (const point of points) {
      const date = typeof point.date === 'string' ? new Date(point.date) : point.date;
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      byDate.set(key, point.count);
    }
    const today = new Date();
    const cells: HeatCell[] = [];
    for (let i = 364; i >= 0; i -= 1) {
      const date = new Date(today);
      date.setDate(today.getDate() - i);
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      const count = byDate.get(key) ?? 0;
      cells.push({ date, count, lvl: toLevel(count) });
    }
    return cells;
  }, [points]);
}

/** 月份标签：从当前月起往前 12 个月，定位到对应周列 */
function useMonthLabels(cells: HeatCell[]) {
  return useMemo(() => {
    if (!cells.length) return [];
    const today = cells[cells.length - 1].date;
    const labels: Array<{ label: string; col: number }> = [];
    for (let m = 0; m < 12; m++) {
      const d = new Date(today.getFullYear(), today.getMonth() - m, 1);
      const idx = cells.findIndex((c) => c.date.getFullYear() === d.getFullYear() && c.date.getMonth() === d.getMonth() && c.date.getDate() === 1);
      if (idx === -1) continue;
      const week = Math.floor(idx / 7);
      const col = week + 1;
      if (labels.some((l) => Math.abs(l.col - col) < 2)) continue;
      labels.unshift({ label: `${d.getMonth() + 1}月`, col });
    }
    return labels;
  }, [cells]);
}

function HeatmapTooltip({ tip }: { tip: { text: string; x: number; y: number; show: boolean } }) {
  return <div className={`hm-tooltip${tip.show ? ' show' : ''}`} style={{ left: tip.x, top: tip.y }}>{tip.text}</div>;
}

export function Heatmap({ totalLabel, points }: { totalLabel?: string; points?: HeatmapPoint[] }) {
  const cells = points ? useHeatmapDataFromPoints(points) : useHeatmapData();
  const monthLabels = useMonthLabels(cells);
  const [tip, setTip] = useState<{ text: string; x: number; y: number; show: boolean }>({ text: '', x: 0, y: 0, show: false });

  const total = useMemo(() => cells.reduce((s, c) => s + c.count, 0), [cells]);

  return (
    <div className="hm-wrap">
      <div className="hm-layout">
        <div className="hm-row-labels">
          <span>Mon</span><span /><span>Wed</span><span /><span>Fri</span><span /><span>Sun</span>
        </div>
        <div className="hm-main">
          <div className="hm-months">
            {monthLabels.map(({ label, col }) => (
              <span key={label + col} style={{ gridColumnStart: col }}>{label}</span>
            ))}
          </div>
          <div className="hm-grid">
            {cells.map((cell, i) => {
              const dateStr = `${cell.date.getMonth() + 1}月${cell.date.getDate()}日`;
              const tipText = cell.count > 0 ? `${dateStr} 提交 ${cell.count} 次` : `${dateStr} 无提交`;
              return (
                <i
                  key={i}
                  className={cell.lvl ? `l${cell.lvl}` : ''}
                  onMouseEnter={(e) => setTip({ text: tipText, x: e.clientX, y: e.clientY, show: true })}
                  onMouseMove={(e) => setTip((t) => ({ ...t, x: e.clientX, y: e.clientY }))}
                  onMouseLeave={() => setTip((t) => ({ ...t, show: false }))}
                />
              );
            })}
          </div>
        </div>
      </div>
      <div className="hm-legend">
        <span>少</span>
        <i /><i className="l1" /><i className="l2" /><i className="l3" /><i className="l4" />
        <span>多</span>
        {totalLabel ? <span className="sp" /> : null}
        {totalLabel ? <span className="muted">{totalLabel}</span> : null}
      </div>
      <HeatmapTooltip tip={tip} />
    </div>
  );
}
