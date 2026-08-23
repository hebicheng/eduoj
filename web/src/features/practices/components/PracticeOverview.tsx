import { FileText, LogIn } from 'lucide-react';
import { Button, Card, CardHeader, RichText } from '../../../shared/ui';
import { navigate } from '../../../shared/lib/router';
import type { Practice } from '../../../shared/types';

/** 练习总览（docs/23 §6.3）：进度卡在上（整行），练习介绍在下（整行富文本）。
 *  未登录显示登录引导；已登录未参加显示"未参加"标志。 */
export function PracticeOverview({ practice, loggedIn }: { practice: Practice; loggedIn: boolean }) {
  const total = practice.problemCount ?? practice.problems?.length ?? 0;
  const solved = practice.solved ?? 0;

  const problems = practice.problems ?? [];
  const accepted = problems.filter((p) => p.myStatus === 'accepted').length;
  const tried = problems.filter((p) => p.myStatus === 'tried' || p.myStatus === 'partial').length;
  const untouched = problems.filter((p) => p.myStatus === 'not_started').length;
  const donePct = total ? Math.round((solved * 100) / total) : 0;
  const notJoined = loggedIn && practice.joined === false;
  const canManage = Boolean(practice.access?.canManage);

  return (
    <div className="mt-16 flex col gap-16">
      <Card className="card-pad">
        <div className="po-progress">
          <div className="po-ring">
            <span className="pr-progress-ring" style={{ ['--p' as never]: `${donePct}%` }}>
              <span>{donePct}<i className="po-pct">%</i></span>
            </span>
          </div>
          <div className="po-progress-info">
            <div className="po-progress-title">我的进度</div>
            {loggedIn ? (
              <>
                <div className="po-progress-count"><b>{solved}</b> / {total} 题已做</div>
                <div className="po-dist">
                  <span className="po-dist-item"><i className="dot done" />已做 {accepted}</span>
                  <span className="po-dist-item"><i className="dot tried" />尝试 {tried}</span>
                  <span className="po-dist-item"><i className="dot none" />未做 {untouched}</span>
                </div>
                {notJoined ? (
                  canManage ? (
                    <div className="mt-8 flex items-center gap-8"><span className="pr-join-tag mgr">验题模式</span><span className="muted t-sm">管理员提交作为验题，不计入进度榜</span></div>
                  ) : (
                    <div className="mt-8 flex items-center gap-8"><span className="pr-join-tag">未参加</span><span className="muted t-sm">参加练习后开始记录进度</span></div>
                  )
                ) : null}
              </>
            ) : (
              <>
                <div className="po-progress-count"><b>0</b> / {total} 题已做</div>
                <p className="muted t-sm" style={{ marginBottom: 10 }}>登录后开始记录你的练习进度。</p>
                <Button className="btn-soft btn-sm" icon={<LogIn />} onClick={() => navigate('/login')}>登录查看进度</Button>
              </>
            )}
          </div>
        </div>
      </Card>
      <Card>
        <CardHeader title="练习介绍" icon={<FileText style={{ color: 'var(--brand)' }} />} />
        <div className="card-bd"><RichText text={practice.description ?? ''} className="overview-desc" /></div>
      </Card>
    </div>
  );
}
