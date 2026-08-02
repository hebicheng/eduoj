/** 题目通过情况单行（题号 + 进度条 + 通过率） */
export function ProbSumRow({ label, solved, total, pct }: { label: string; solved: number; total: number; pct: number }) {
  const cls = pct >= 60 ? 'hot' : pct <= 20 ? 'cold' : '';
  return (
    <div className="row">
      <span className="lab">{label}</span>
      <span className="bar"><i className={cls} style={{ width: Math.max(pct, 4) }} /></span>
      <span className="val"><b>{solved}</b>/{total} <span className="muted">{pct}%</span></span>
    </div>
  );
}
