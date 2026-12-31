import { useMemo, useState } from 'react';

interface HeatCell { date: Date; count: number; lvl: number }
interface HeatmapPoint { date: string | Date; count: number }

function toLevel(count: number) {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 6) return 3;
  return 4;
}

function useHeatmapDataFromPoints(points: HeatmapPoint[]) {
  return useMemo(() => {
    // API 日期是东八区的日历日期，避免浏览器把 YYYY-MM-DD 当作 UTC 零点再转本地时区。
    const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' });
    const byDate = new Map(points.map(point => [
      typeof point.date === 'string' ? point.date.slice(0, 10) : calendar.format(point.date),
      point.count,
    ]));
    const today = new Date(calendar.format(new Date()) + 'T12:00:00');
    const cells: HeatCell[] = [];
    for (let i = 364; i >= 0; i -= 1) {
      const date = new Date(today);
      date.setDate(today.getDate() - i);
      const key = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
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
      const week = Math.floor((idx + (cells[0].date.getDay() + 6) % 7) / 7);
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
  const cells = useHeatmapDataFromPoints(points ?? []);
  const monthLabels = useMonthLabels(cells);
  const [tip, setTip] = useState<{ text: string; x: number; y: number; show: boolean }>({ text: '', x: 0, y: 0, show: false });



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
                  style={i === 0 ? { gridRowStart: (cell.date.getDay() + 6) % 7 + 1 } : undefined}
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
