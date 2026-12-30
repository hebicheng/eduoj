import { AppLink } from '../../../../shared/ui/AppLink';
import { Users } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../../../shared/api';
import { profileHref } from '../../../../shared/lib/router';
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState } from '../../../../shared/ui';
import type { CourseMember } from '../../../../shared/types';
import type { ToastFn } from '../types';

/** 课程编辑页「成员」Tab：列表 + 移除（需确认） */
export function MemberListPanel({ courseId, members, canManage, toast, reload }: {
  courseId: string;
  members: CourseMember[];
  canManage: boolean;
  toast: ToastFn;
  reload: () => void;
}) {
  const [confirm, setConfirm] = useState<{ title: string; detail: string; action: () => void } | null>(null);

  return (
    <Card>
      <CardHeader title={`成员列表（${members.length}）`} icon={<Users style={{ color: 'var(--brand)' }} />} />
      <div className="scroll-x"><table className="table problem-table">
        <thead><tr><th>姓名</th><th>角色</th><th>加入时间</th><th className="num">操作</th></tr></thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.userId}>
              <td>
                {profileHref(m.userId) ? (
                  <AppLink className="member-name" href={profileHref(m.userId)!}>{m.realName || m.username || m.userId}</AppLink>
                ) : <span>{m.realName || m.username || m.userId}</span>}
              </td>
              <td><Badge tone={m.role === 'owner' ? 'ac' : m.role === 'teacher' ? 'wa' : 'gray'}>
                {m.role === 'owner' ? '授课教师' : m.role === 'teacher' ? '助教' : '学生'}
              </Badge></td>
              <td className="muted">{m.joinedAt?.slice(0, 10)}</td>
              <td>
                {canManage && m.role !== 'owner' ? (
                  <div className="row-actions">
                    <Button className="btn-sm btn-ghost" icon={<Users />}
                      onClick={() => setConfirm({
                        title: '移除成员',
                        detail: `确定将「${m.realName || m.username || m.userId}」移出课程？该学生将无法再访问本课程作业与考试。`,
                        action: async () => { await api.removeCourseMember(courseId, m.userId); toast('success', '已移除'); reload(); },
                      })}>移除</Button>
                  </div>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {members.length === 0 ? <EmptyState title="还没有成员" detail="学生凭加课码加入后可在此管理。" icon={<Users />} /> : null}
      {confirm ? (
        <ConfirmDialog open title={confirm.title} detail={confirm.detail} onCancel={() => setConfirm(null)}
          onConfirm={async () => { await confirm.action(); setConfirm(null); }} />
      ) : null}
    </Card>
  );
}
