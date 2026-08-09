import { Archive, CheckCircle2, ClipboardList, FilePlus2, Plus, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../../../shared/api';
import { navigate } from '../../../../shared/lib/router';
import { Badge, Button, Card, CardHeader, ConfirmDialog } from '../../../../shared/ui';
import type { Assignment } from '../../../../shared/types';
import { assignmentStatusMeta } from '../../components/courseManageCells';
import type { ToastFn } from '../types';

const TYPE_META: Record<'homework' | 'exam', { label: string; tone: string }> = {
  homework: { label: '作业', tone: 'gray' },
  exam: { label: '考试', tone: 'wa' },
};

/** 课程编辑页「作业考试」Tab：过滤后的列表 + 常驻新建入口 + 发布/关闭/归档 */
export function AssignmentListPanel({ courseId, type, assignments, canManage, toast, reload }: {
  courseId: string;
  type: 'all' | 'homework' | 'exam';
  assignments: Assignment[];
  canManage: boolean;
  toast: ToastFn;
  reload: () => void;
}) {
  const [confirm, setConfirm] = useState<{ title: string; detail: string; action: () => void } | null>(null);

  const openNew = (newType: 'homework' | 'exam') => {
    navigate(`/teacher/courses/${courseId}/assignments/new?type=${newType}`);
  };

  return (
    <Card>
      <CardHeader
        title={type === 'all' ? '作业与考试' : `${TYPE_META[type].label}列表`}
        icon={<ClipboardList style={{ color: 'var(--brand)' }} />}
        action={(
          <>
            <span className="muted t-sm">共 {assignments.length} 项</span>
            {canManage ? (
              <>
                <Button className="btn-sm btn-ghost" icon={<Plus />} onClick={() => openNew('homework')}>新建作业</Button>
                <Button className="btn-sm btn-primary" icon={<Plus />} onClick={() => openNew('exam')}>新建考试</Button>
              </>
            ) : null}
          </>
        )}
      />
      {assignments.length ? (
        <table className="table">
          <thead><tr>{type === 'all' ? <th>类型</th> : null}<th>名称</th><th>时间窗</th><th>题数</th><th>状态</th><th style={{ width: 250 }} /></tr></thead>
          <tbody>
            {assignments.map((a) => {
              const aType = a.type === 'exam' ? 'exam' : 'homework';
              const meta = TYPE_META[aType];
              return (
                <tr key={a.id}>
                  {type === 'all' ? <td><Badge tone={meta.tone}>{meta.label}</Badge></td> : null}
                  <td>
                    <a className="title" href={`/teacher/courses/${courseId}/assignments/${a.id}/edit`}>{a.title}</a>
                    {a.description ? <div className="muted t-xs">{a.description}</div> : null}
                  </td>
                  <td className="muted t-sm">{fmt(a.startsAt)}<br />~ {fmt(a.endsAt)}</td>
                  <td>{a.problemCount}</td>
                  <td>{statusBadge(a)}</td>
                  <td>
                    {canManage ? (
                      <div className="row-actions">
                        <a className="btn btn-sm btn-ghost" href={`/teacher/courses/${courseId}/assignments/${a.id}/edit`}>管理</a>
                        {a.status === 'draft' ? (
                          <Button className="btn-sm btn-ghost" icon={<Send />}
                            onClick={() => setConfirm({
                              title: `发布${meta.label}`,
                              detail: `发布后学生即可看到并参与。`,
                              action: async () => { await api.publishAssignment(a.id); toast('success', `${meta.label}已发布`); reload(); },
                            })}>发布</Button>
                        ) : null}
                        {a.status === 'draft' ? (
                          <Button className="btn-sm btn-ghost" icon={<Trash2 />}
                            onClick={() => setConfirm({
                              title: `删除${meta.label}`,
                              detail: `删除「${a.title}」将同时清理其题目配置与提交记录，且不可恢复。仅未发布的${meta.label}可删除。`,
                              action: async () => { await api.deleteAssignment(a.id); toast('success', `${meta.label}已删除`); reload(); },
                            })}>删除</Button>
                        ) : null}
                        {a.status === 'published' ? (
                          <Button className="btn-sm btn-ghost" icon={<Archive />}
                            onClick={() => setConfirm({
                              title: `关闭${meta.label}`,
                              detail: '关闭后学生无法继续提交（逾期提交将一并禁止）。',
                              action: async () => { await api.closeAssignment(a.id); toast('success', `${meta.label}已关闭`); reload(); },
                            })}>关闭</Button>
                        ) : null}
                        {a.status === 'published' || a.status === 'closed' ? (
                          <Button className="btn-sm btn-ghost" icon={<CheckCircle2 />}
                            onClick={() => setConfirm({
                              title: `发布${meta.label}成绩`,
                              detail: `发布后学生即可查看${meta.label}的 OI 成绩单（含排名）；发布后将停止提交，学生不可再作答。`,
                              action: async () => { await api.gradeAssignment(a.id); toast('success', `${meta.label}成绩已发布`); reload(); },
                            })}>发布成绩</Button>
                        ) : null}
                      </div>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <div className="empty-state" style={{ border: 0 }}>
          <FilePlus2 />
          <b>还没有{type === 'all' ? '作业或考试' : TYPE_META[type].label}</b>
          <span>{canManage ? `点击右上角「新建${type === 'all' ? '作业或考试' : TYPE_META[type].label}」，配置题目后发布给学生。` : '等待教师发布。'}</span>
          {canManage ? <Button className="btn-primary btn-sm" icon={<Plus />} onClick={() => openNew(type === 'all' ? 'homework' : type)}>新建{TYPE_META[type === 'all' ? 'homework' : type].label}</Button> : null}
        </div>
      )}
      {confirm ? (
        <ConfirmDialog open title={confirm.title} detail={confirm.detail} onCancel={() => setConfirm(null)}
          onConfirm={async () => { await confirm.action(); setConfirm(null); }} />
      ) : null}
    </Card>
  );
}

function fmt(iso?: string) {
  if (!iso) return '-';
  return iso.slice(0, 16).replace('T', ' ');
}

/** 作业/考试状态徽标（published 按时间窗显示阶段，与详情页一致） */
function statusBadge(a: Assignment) {
  const meta = assignmentStatusMeta(a.status, { startsAt: a.startsAt, endsAt: a.endsAt });
  return <Badge tone={meta.tone} tip={a.status === 'graded' ? '成绩已发布 · 提交已停止' : undefined}>{meta.label}</Badge>;
}
