import { Loader } from 'lucide-react';

/** 提交 loading 占位（左侧 panel + 控制中心无结果时） */
export function SubmissionPendingPanel({ problemNo }: { problemNo: string }) {
  return (
    <div className="prob-section lc-section">
      <div className="submission-detail-head pending">
        <Loader />
        <div>
          <h1><span className="pid">{problemNo}.</span>判题中...</h1>
          <p className="muted">提交已发送，正在等待判题服务器返回结果。</p>
        </div>
      </div>
      <div className="judge-timeline">
        <span className="active">排队</span>
        <span className="active">编译</span>
        <span>运行测试点</span>
        <span>汇总结果</span>
      </div>
    </div>
  );
}
