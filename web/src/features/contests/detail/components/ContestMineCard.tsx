import { AppLink } from '../../../../shared/ui/AppLink';
import { History, Target } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../../../shared/api';
import { Badge, Button, Card, Modal } from '../../../../shared/ui';
import { displayName } from '../../../../shared/lib/userIdentity';
import type { Contest, User } from '../../../../shared/types';
import { contestProblemHref } from '../../utils/contest';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 详情页右侧"我的战况"卡 */
export function ContestMineCard({
  contest, problemCount, targetProblemId, myRank, mySolved, myPenalty, user, courseId, toast, onContestChange, effectiveAccess,
}: {
  contest: Contest;
  problemCount: number;
  /** "攻克下一题"目标：第一个未解决的题 */
  targetProblemId?: string;
  myRank: number | null;
  mySolved: number;
  myPenalty: number;
  user: User;
  courseId?: string;
  toast: ToastFn;
  onContestChange?: (contest: Contest) => void;
  effectiveAccess?: Contest['access'];
}) {
  const [pwdOpen, setPwdOpen] = useState(false);
  const [virtualConfirmOpen, setVirtualConfirmOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const registered = Boolean(
    effectiveAccess?.hasEntered ?? contest.access?.hasEntered
    ?? effectiveAccess?.canSubmit ?? contest.access?.canSubmit);
  // 虚拟参赛状态以后端 virtualParticipant 为准（canJoinVirtual 对已虚拟用户同样为 true，不能用于区分）
  const isVirtual = Boolean(effectiveAccess?.virtualParticipant ?? contest.access?.virtualParticipant);
  const canJoinVirtual = Boolean(effectiveAccess?.canJoinVirtual ?? contest.access?.canJoinVirtual);
  const virtualDurationMin = Math.max(1, Math.round(
    (new Date(contest.endAt).getTime() - new Date(contest.startAt).getTime()) / 60000));

  const joinVirtual = async (pwd?: string) => {
    setBusy(true);
    try {
      const saved = await api.joinVirtualContest(contest.id, pwd ? { password: pwd } : {});
      onContestChange?.(saved);
      toast('success', '已创建虚拟参赛');
      setPwdOpen(false);
      setVirtualConfirmOpen(false);
      setPassword('');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="card-pad">
      <div className="sec-h">我的战况</div>
      <div className="flex items-center gap-12 mb-12">
        <span className="avatar lg">{user.avatarText}</span>
        <div>
          <b style={{ fontSize: 15 }}>{displayName(user)}</b>
          <div className="muted t-xs mt-4">{user.className || '—'}</div>
        </div>
        <span className="grow" />
        {registered
          ? (
            <div style={{ textAlign: 'right' }}>
              <div className="rank r4" style={{ fontSize: 20, width: 'auto' }}>{myRank ? `#${myRank}` : '—'}</div>
              <div className="muted t-xs">{isVirtual ? '虚拟参赛' : (myRank ? '当前排名' : '已参赛')}</div>
            </div>
          )
          : <Badge tone="gray">未参赛</Badge>}
      </div>
      <div className="grid grid-2" style={{ gap: 10 }}>
        <div className="card-pad" style={{ padding: '11px 13px', background: 'var(--panel-2)', borderRadius: 10 }}>
          <div className="muted t-xs mb-4">解题数</div>
          <b className="tabnum" style={{ fontSize: 19, color: 'var(--ac)' }}>{mySolved} <span className="muted t-xs">/ {problemCount}</span></b>
        </div>
        <div className="card-pad" style={{ padding: '11px 13px', background: 'var(--panel-2)', borderRadius: 10 }}>
          <div className="muted t-xs mb-4">{contest.format === 'OI' ? '总分' : '总罚时'}</div>
          <b className="mono" style={{ fontSize: 19 }}>{myPenalty}</b>
        </div>
      </div>
      {effectiveAccess?.canViewProblems && targetProblemId
        ? (
          <AppLink className="btn btn-soft btn-block mt-16" href={contestProblemHref(contest.id, targetProblemId, courseId)}>
            <Target />攻克下一题
          </AppLink>
        )
        : (
          <div className="muted t-sm mt-16">{effectiveAccess?.reason || '当前不可查看赛题'}</div>
        )}
      {canJoinVirtual
        ? (
          <Button
            className="btn-ghost btn-block mt-12"
            icon={<History />}
            disabled={busy}
            onClick={() => {
              // 已虚拟过：先确认覆盖，再走口令验证
              if (isVirtual) { setVirtualConfirmOpen(true); return; }
              if (contest.visibility === 'password' || contest.passwordRequired) setPwdOpen(true);
              else void joinVirtual();
            }}
          >
            {isVirtual ? '重新虚拟参赛' : '虚拟参赛'}
          </Button>
        )
        : null}

      <Modal
        title="重新虚拟参赛"
        open={virtualConfirmOpen}
        onClose={() => { if (!busy) setVirtualConfirmOpen(false); }}
        footer={(
          <>
            <Button className="btn-ghost btn-sm" disabled={busy} onClick={() => setVirtualConfirmOpen(false)}>取消</Button>
            <Button className="btn-primary btn-sm" disabled={busy} onClick={() => {
              setVirtualConfirmOpen(false);
              if (contest.visibility === 'password' || contest.passwordRequired) setPwdOpen(true);
              else void joinVirtual();
            }}>重新开始</Button>
          </>
        )}
      >
        <p className="mb-8">将重新开始虚拟参赛，总时长 <b>{virtualDurationMin} 分钟</b>；期间离开页面计时不暂停。</p>
        <p className="muted">重新开始将覆盖上一次虚拟成绩（历史提交保留），确定吗？</p>
      </Modal>

      <Modal
        title="输入比赛口令"
        open={pwdOpen}
        onClose={() => { if (!busy) { setPwdOpen(false); setPassword(''); } }}
        footer={(
          <>
            <Button className="btn-ghost btn-sm" disabled={busy} onClick={() => { setPwdOpen(false); setPassword(''); }}>取消</Button>
            <Button className="btn-primary btn-sm" disabled={busy || !password.trim()} onClick={() => void joinVirtual(password.trim())}>{busy ? '提交中' : '开始虚拟赛'}</Button>
          </>
        )}
      >
        <p className="muted mb-12">发起虚拟参赛前需要验证比赛口令。</p>
        <input className="input" type="password" value={password} placeholder="请输入比赛口令" onChange={(e) => setPassword(e.target.value)} />
      </Modal>
    </Card>
  );
}
