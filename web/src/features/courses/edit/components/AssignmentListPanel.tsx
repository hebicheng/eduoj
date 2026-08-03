import { Archive, FilePlus2, Plus, Send } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../../../shared/api';
import { navigate } from '../../../../shared/lib/router';
import { Badge, Button, Card, ConfirmDialog, EmptyState } from '../../../../shared/ui';
import type { Assignment } from '../../../../shared/types';
import type { ToastFn } from '../types';

const STATUS_META: Record<string, { label: string; tone: string }> = {
  draft: { label: '草稿', tone: 'gray' },
  published: { label: '进行中', tone: 'ac' },
  closed: { label: '已关闭', tone: 'gray' },
  graded: { label: '已发布成绩', tone: 'ac' },
};

const TYPE_META: Record<'homework' | 'exam', { label: string; tone: string }> = {
  homework: { label: '作业', tone: 'gray' },
  exam: { label: '考试', tone: 'wa' },
};

/** 课程编辑页「作业考试」Tab：过滤后的列表 + 新建跳转 + 发布/关闭/归档 */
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
    <div className="flex col gap-12">
      <Card>
        {assignments.length ? (
          <table className="table">
            <thead><tr>{type === 'all' ? <th>类型</th> : null}<th>名称</th><th>时间窗</th><th>题数</th><th>状态</th><th /></tr></thead>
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
                    <td className="num">{a.problemCount}</td>
                    <td><Badge tone={STATUS_META[a.status]?.tone ?? 'gray'}>{STATUS_META[a.status]?.label ?? a.status}</Badge></td>
                    <td>
                      {canManage ? (
                        <div className="row-actions">
                          <a className="btn btn-sm btn-ghost" href={`/teacher/courses/${courseId}/assignments/${a.id}/edit`}>管理</a>
                          {a.status === 'draft' ? (
                            <Button className="btn-sm btn-ghost" icon={<Send />}
                              onClick={() => setConfirm({ title: `发布${meta.label}`, detail: `发布后学生即可看到并参与。`, action: async () => { await api.publishAssignment(a.id); toast('success', `${meta.label}已发布`); reload(); } })}>发布</Button>
                          ) : null}
                          {a.status === 'published' ? (
                            <Button className="btn-sm btn-ghost" icon={<Archive />}
                              onClick={() => setConfirm({ title: `关闭${meta.label}`, detail: '关闭后学生无法继续提交（逾期提交将一并禁止）。', action: async () => { await api.closeAssignment(a.id); toast('success', `${meta.label}已关闭`); reload(); } })}>关闭</Button>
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
            <span>{canManage ? `创建第一个${type === 'all' ? '作业或考试' : TYPE_META[type].label}，配置题目后发布给学生。` : '等待教师发布。'}</span>
            {canManage ? <Button className="btn-primary btn-sm" icon={<Plus />} onClick={() => openNew(type === 'all' ? 'homework' : type)}>新建{TYPE_META[type === 'all' ? 'homework' : type].label}</Button> : null}
          </div>
        )}
      </Card>
      {confirm ? (
        <ConfirmDialog open title={confirm.title} detail={confirm.detail} onCancel={() => setConfirm(null)}
          onConfirm={async () => { try { await confirm.action(); } finally { setConfirm(null); } }} />
      ) : null}
    </div>
  );
}

function fmt(iso?: string) {
  if (!iso) return '-';
  return iso.slice(0, 16).replace('T', ' ');
}
