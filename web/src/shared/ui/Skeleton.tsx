import type { CSSProperties } from 'react';
import './Skeleton.css';

export type SkeletonLayout = 'page' | 'table' | 'list' | 'cards' | 'detail' | 'form' | 'code' | 'text' | 'solve' | 'dashboard' | 'metrics' | 'submission';

export function SkeletonBar({ width = '100%', height }: Pick<CSSProperties, 'width' | 'height'>) {
  return <span className="sk-bar" aria-hidden="true" style={{ width, height }} />;
}

function Lines({ rows, code = false }: { rows: number; code?: boolean }) {
  const widths = code ? [42, 68, 51, 28, 56, 34, 14] : [96, 85, 66, 90, 53];
  return (
    <div className={code ? 'sk-code' : 'sk-lines'}>
      {Array.from({ length: rows }, (_, i) => (
        <SkeletonBar key={i} width={widths[i % widths.length] + '%'} />
      ))}
    </div>
  );
}

function Shape({ layout, rows }: { layout: SkeletonLayout; rows?: number }) {
  const repeat = (count: number) => Array.from({ length: rows ?? count }, (_, i) => i);
  switch (layout) {
    case 'table':
    case 'list':
      return <div className={'sk-' + layout}>
        {repeat(5).map(i => (
          <div className="sk-row" key={i}>
            <SkeletonBar />
            {layout === 'list' ? <Lines rows={2} /> : <SkeletonBar width={[68, 86, 54, 77][i % 4] + '%'} />}
            <SkeletonBar /><SkeletonBar /><SkeletonBar />
          </div>
        ))}
      </div>;
    case 'cards':
      return <div className="sk-cards">{repeat(3).map(i => (
        <div key={i} className="sk-card"><SkeletonBar height={118} /><Lines rows={3} /></div>
      ))}</div>;
    case 'form':
      return <div className="sk-form">{repeat(4).map(i => (
        <div key={i}><SkeletonBar width={74} /><SkeletonBar height={i === 2 ? 100 : 38} /></div>
      ))}</div>;
    case 'code': return <Lines code rows={rows ?? 7} />;
    case 'text': return <Lines rows={rows ?? 3} />;
    case 'solve':
      return <div className="sk-solve"><div><Shape layout="detail" /></div><Shape layout="code" rows={14} /></div>;
    case 'metrics':
      return <div className="sk-metrics">{repeat(4).map(i => <SkeletonBar key={i} height={72} />)}</div>;
    case 'submission':
    case 'dashboard':
      return <>
        <SkeletonBar height={24} width="42%" />
        <Shape layout="metrics" />
        <Shape layout={layout === 'dashboard' ? 'list' : 'code'} />
      </>;
    case 'detail':
      return <><SkeletonBar height={26} width="55%" /><SkeletonBar width="35%" />
        <SkeletonBar height={44} /><Lines rows={rows ?? 5} /><SkeletonBar height={84} /></>;
    case 'page':
      return <><SkeletonBar height={26} width="32%" /><SkeletonBar width="48%" />
        <div className="sk-card"><Shape layout="table" rows={rows} /></div></>;
  }
}

export function Skeleton({ layout = 'list', rows, label = '正在加载' }: {
  layout?: SkeletonLayout; rows?: number; label?: string;
}) {
  return (
    <div className={'skeleton skeleton-' + layout} role="status" aria-label={label} aria-busy="true">
      <Shape layout={layout} rows={rows} />
    </div>
  );
}
