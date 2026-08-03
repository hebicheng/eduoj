import { Gauge } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../../../shared/api';
import { Card, EmptyState } from '../../../../shared/ui';

/** 监考面板（从 assignmentManage ProctorTab 迁移，Phase 4 将替换为真实 UI） */
export function AssignmentProctorPanel({ assignmentId }: { assignmentId: string }) {
  const [data, setData] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.examProctor(assignmentId).then(setData).catch(() => {}).finally(() => setLoading(false));
  }, [assignmentId]);

  if (loading) return <EmptyState title="正在加载监考数据" />;
  return (
    <Card>
      <div className="sec-h"><Gauge /> 监考数据</div>
      <pre className="muted t-sm" style={{ padding: 12, whiteSpace: 'pre-wrap' }}>{JSON.stringify(data ?? {}, null, 2).slice(0, 3000)}</pre>
    </Card>
  );
}
