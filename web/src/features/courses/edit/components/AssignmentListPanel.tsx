import { AppLink } from '../../../../shared/ui/AppLink';
import { Archive, Calendar, CheckCircle2, ClipboardList, FileText, GraduationCap, Plus, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../../../shared/api';
import { navigate } from '../../../../shared/lib/router';
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, Pagination } from '../../../../shared/ui';
import type { Assignment } from '../../../../shared/types';
import { assignmentStatusMeta } from '../../components/courseManageCells';
import type { ToastFn } from '../types';

const TYPE_META: Record<'homework' | 'exam', { label: string; tone: string }> = {
  homework: { label: '作业', tone: 'gray' },
  exam: { label: '考试', tone: 'wa' },
};

/** 课程编辑页「作业考试」Tab：过滤后的列表 + 常驻新建入口 + 发布/关闭/归档 */
export function AssignmentListPanel({ courseId, type, assignments, total, page, pageSize, onPageChange, canManage, toast, reload }: {
  courseId: string;
  type: 'all' | 'homework' | 'exam';
  assignments: Assignment[];
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  canManage: boolean;
  toast: ToastFn;
  reload: () => void;
}) {
  const [confirm, setConfirm] = useState<{ title: string; detail: string; action: () => void } | null>(null);
  const [newOpen, setNewOpen] = useState(false);

  const openNew = (newType: 'homework' | 'exam') => {
    navigate(`/teacher/courses/${courseId}/assignments/new?type=${newType}`);
  };

  return (
    <>
    <Card className="assign-list-card">
      <CardHeader
        title={type === 'all' ? '作业与考试' : `${TYPE_META[type].label}列表`}
        icon={<ClipboardList style={{ color: 'var(--brand)' }} />}
        action={(
          <div className="assign-hd-action">
            <span className="muted t-sm">共 {total} 项</span>
            {canManage ? (
              <div className="new-assign-wrap">
                <Button className="btn-sm btn-primary" icon={<Plus />} onClick={() => setNewOpen(o => !o)}>新建</Button>
                {newOpen ? (
                  <>
                    <div className="dropdown-backdrop" onClick={() => setNewOpen(false)} />
                    <div className="new-assign-menu" role="menu">
                      <button type="button" className="menu-item" onClick={() => { setNewOpen(false); openNew('homework'); }}>新建作业</button>
                      <button type="button" className="menu-item" onClick={() => { setNewOpen(false); openNew('exam'); }}>新建考试</button>
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        )}
      />
      {assignments.length ? (
        <div className="card-row-list">
          {assignments.map((a) => {
            const aType = a.type === 'exam' ? 'exam' : 'homework';
            const meta = TYPE_META[aType];
            return (
              <div key={a.id} className="card-row">
                <span className={`assign-row-thumb ${aType === 'exam' ? 'ex' : 'hw'}`}>
                  {aType === 'exam' ? <GraduationCap /> : <ClipboardList />}
                </span>
                <div className="card-row-main">
                  <div className="card-row-title">
                    <AppLink className="title" href={`/teacher/courses/${courseId}/assignments/${a.id}/edit`}>{a.title}</AppLink>
                    {type === 'all' ? <Badge tone={meta.tone}>{meta.label}</Badge> : null}
                  </div>
                  <div className="card-row-meta">
                    <span className="card-meta-item"><Calendar size={13} />{fmt(a.startsAt)} ~ {fmt(a.endsAt)}</span>
                    <span className="card-meta-item"><FileText size={13} />{a.problemCount} 题</span>
                  </div>
                </div>
                <div className="card-row-side">
                  {statusBadge(a)}
                  {canManage ? (
                    <div className="row-actions">
                      {a.status === 'draft' ? (
                        <Button className="btn-sm btn-ghost" icon={<Trash2 />}
                          onClick={() => setConfirm({
                            title: `删除${meta.label}`,
                            detail: `删除「${a.title}」将同时清理其题目配置与提交记录，且不可恢复。仅未发布的${meta.label}可删除。`,
                            action: async () => { await api.deleteAssignment(a.id); toast('success', `${meta.label}已删除`); reload(); },
                          })}>删除</Button>
                      ) : null}
                      {a.status === 'draft' ? (
                        <Button className="btn-sm btn-ghost" icon={<Send />}
                          onClick={() => setConfirm({
                            title: `发布${meta.label}`,
                            detail: `发布后学生即可看到并参与。`,
                            action: async () => { await api.publishAssignment(a.id); toast('success', `${meta.label}已发布`); reload(); },
                          })}>发布</Button>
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
                      <AppLink className="btn btn-sm btn-ghost" href={`/teacher/courses/${courseId}/assignments/${a.id}/edit`}>管理</AppLink>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title={`还没有${type === 'all' ? '作业或考试' : TYPE_META[type].label}`}
          detail={canManage ? `点击右上角「新建${type === 'all' ? '作业或考试' : TYPE_META[type].label}」，配置题目后发布给学生。` : '等待教师发布。'}
          icon={<ClipboardList />}
          action={canManage ? <Button className="btn-primary btn-sm" icon={<Plus />} onClick={() => openNew(type === 'all' ? 'homework' : type)}>新建{TYPE_META[type === 'all' ? 'homework' : type].label}</Button> : undefined}
        />
      )}
      {confirm ? (
        <ConfirmDialog open title={confirm.title} detail={confirm.detail} onCancel={() => setConfirm(null)}
          onConfirm={async () => { await confirm.action(); setConfirm(null); }} />
      ) : null}
    </Card>
    {total > 0 ? (
      <Pagination page={page} totalPages={Math.max(1, Math.ceil(total / pageSize))} total={total} pageSize={pageSize} onChange={onPageChange} />
    ) : null}
    </>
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
