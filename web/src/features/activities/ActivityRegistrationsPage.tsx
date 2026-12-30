import { AppLink } from '../../shared/ui/AppLink';
import { ArrowLeft, ChevronDown, ClipboardList, Download, SearchX, Users, CheckCircle2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, api, isNotFoundError } from '../../shared/api';
import { Badge, Button, Card, EmptyState, Modal, Pagination, SearchBox, useSearchKeywordState } from '../../shared/ui';
import { ResourceNotFound } from '../../shared/components/ResourceNotFound';
import type { ActivityFormField, ActivityRegistration, ActivityRegStatus, User } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const STATUS_TABS: Array<{ key: string; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待审核' },
  { key: 'approved', label: '已通过' },
  { key: 'rejected', label: '已驳回' },
  { key: 'cancelled', label: '已取消' },
];

const REG_STATUS_META: Record<ActivityRegStatus, { tone: string; label: string }> = {
  pending: { tone: 'pending', label: '待审核' },
  approved: { tone: 'ac', label: '已通过' },
  rejected: { tone: 'wa', label: '已驳回' },
  cancelled: { tone: 'gray', label: '已取消' },
};

export function ActivityRegistrationsPage({ activityId, user, toast }: { activityId: string; user: User | null; toast: ToastFn }) {
  const [items, setItems] = useState<ActivityRegistration[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const { inputValue: keywordInput, commitKeyword, setInputValue: setKeywordInput } = useSearchKeywordState();
  const [keyword, setKeyword] = useState('');
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [detail, setDetail] = useState<ActivityRegistration | null>(null);
  const [rejectTarget, setRejectTarget] = useState<ActivityRegistration | null>(null);
  const [activityTitle, setActivityTitle] = useState<string | null>(null);
  const [activityForm, setActivityForm] = useState<ActivityFormField[]>([]);
  const [activityTeamForm, setActivityTeamForm] = useState<ActivityFormField[]>([]);

  useEffect(() => {
    api.getActivityAdmin(activityId)
      .then((a) => {
        setActivityTitle(a.title ?? null);
        setActivityForm(Array.isArray(a.formSchema) ? a.formSchema : []);
        setActivityTeamForm(Array.isArray(a.teamFormSchema) ? a.teamFormSchema : []);
      })
      .catch((e) => {
        if (e instanceof ApiError && isNotFoundError(e)) setNotFound(true);
        else { setActivityTitle(null); setActivityForm([]); setActivityTeamForm([]); }
      });
  }, [activityId]);

  useEffect(() => {
    setLoading(true);
    api.listActivityRegistrations(activityId, {
      status: status === 'all' ? undefined : status,
      keyword: keyword || undefined,
      pageNo: page,
      pageSize,
    })
      .then((res) => { setItems(res.items ?? []); setTotal(res.total ?? 0); setCounts(res.counts ?? {}); })
      .catch((e) => {
        if (e instanceof ApiError && isNotFoundError(e)) setNotFound(true);
        else toast('error', e instanceof ApiError ? e.message : '加载失败');
      })
      .finally(() => setLoading(false));
  }, [activityId, status, keyword, page]);

  useEffect(() => { setPage(1); }, [status, keyword]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  async function review(rid: string, st: 'approved' | 'rejected') {
    try {
      await api.reviewActivityRegistration(rid, st);
      toast('success', st === 'approved' ? '已通过' : '已驳回');
      setDetail(null);
      setRejectTarget(null);
      setLoading(true);
      api.listActivityRegistrations(activityId, { status: status === 'all' ? undefined : status, keyword: keyword || undefined, pageNo: page, pageSize })
        .then((res) => { setItems(res.items ?? []); setTotal(res.total ?? 0); setCounts(res.counts ?? {}); })
        .catch(() => {})
        .finally(() => setLoading(false));
    } catch (e) { toast('error', e instanceof ApiError ? e.message : '操作失败'); }
  }

  function exportCsv() {
    if (!items.length) { toast('info', '当前没有可导出的报名'); return; }
    const header = ['状态', '队伍/姓名', '用户ID', '人数', '提交时间', '报名信息', '队员'];
    const rows = items.map((r) => [
      REG_STATUS_META[r.status]?.label ?? r.status,
      primaryName(r),
      String(r.userId),
      String(r.memberCount),
      r.createdAt ?? '',
      Object.entries(r.formData ?? {}).map(([k, v]) => `${k}=${v ?? ''}`).join('；'),
      (r.members ?? []).map((m) => m.name).join('、'),
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `activity-${activityId}-registrations.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (notFound) {
    return <ResourceNotFound title="活动不存在" detail="该活动可能已被删除，无法查看其报名记录。" backHref="/super/activities" backLabel="返回活动列表" />;
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>报名记录</h2>
          <p>{activityTitle ? `活动：${activityTitle} · ` : ''}共 {total} 条报名{status !== 'all' ? ` · ${STATUS_TABS.find((t) => t.key === status)?.label}` : ''}</p>
        </div>
        <div className="sp" />
        <AppLink className="btn btn-ghost" href={`/super/activities/${activityId}/edit`}><ArrowLeft size={16} /> 返回编辑</AppLink>
        <Button className="btn-ghost" icon={<Download size={13} />} onClick={exportCsv}>导出 CSV</Button>
      </div>

      <div className="sec-h mb-16">
        <div className="segmented tab-hscroll">
          {STATUS_TABS.map((t) => (
            <button key={t.key} className={status === t.key ? 'active' : ''} onClick={() => setStatus(t.key)}>
              {t.label}{counts[t.key] != null ? ` ${counts[t.key]}` : ''}
            </button>
          ))}
        </div>
        <div className="sp" />
        <SearchBox value={keywordInput} onChange={setKeywordInput} onSearch={(kw) => { commitKeyword(kw); setKeyword(kw); setPage(1); }} live placeholder="搜索队伍名 / 信息…" />
      </div>

      <Card className="list-card">
        <div className="table-scroll-x">
        <table className="table">
          <thead>
            <tr>
              <th>报名</th>
              <th>人数</th>
              <th>状态</th>
              <th>提交时间</th>
              <th className="row-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5}><div className="py-24 center muted t-sm">加载中…</div></td></tr>
            ) : items.length === 0 ? (
              <tr><td colSpan={5}><div className="py-24"><EmptyState title={keyword ? '没有符合条件的报名' : '暂无报名记录'} detail={keyword ? '调整筛选条件或清空搜索。' : '还没有人报名该活动。'} icon={keyword ? <SearchX /> : <ClipboardList />} /></div></td></tr>
            ) : items.map((r) => (
              <tr key={r.id}>
                <td>
                  <div className="min-w-0">
                    <b className="title">{primaryName(r)}</b>
                    <div className="muted t-xs">用户 #{r.userId}{r.teamName ? ' · 组队' : ' · 个人'}</div>
                  </div>
                </td>
                <td className="mono t-sm">{r.memberCount}</td>
                <td><span className={`badge ${REG_STATUS_META[r.status]?.tone ?? 'gray'}`}>{REG_STATUS_META[r.status]?.label ?? r.status}</span></td>
                <td className="mono t-sm">{r.createdAt ? new Date(r.createdAt).toLocaleString('zh-CN', { hour12: false }) : '—'}</td>
                <td className="row-actions">
                  <Button className="btn-sm btn-ghost" icon={<ChevronDown size={13} />} onClick={() => setDetail(r)}>详情</Button>
                  {r.status === 'pending' || r.status === 'rejected' ? (
                    <Button className="btn-sm btn-soft" icon={<CheckCircle2 size={13} />} onClick={() => void review(r.id, 'approved')}>通过</Button>
                  ) : null}
                  {r.status === 'pending' || r.status === 'approved' ? (
                    <Button className="btn-sm btn-ghost danger" icon={<XCircle size={13} />} onClick={() => setRejectTarget(r)}>驳回</Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Card>

      <Pagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onChange={setPage} className="mt-24" />

      <Modal title="报名详情" open={!!detail} onClose={() => setDetail(null)} wide>
        {detail ? <RegistrationDetail reg={detail} formSchema={activityForm} teamFormSchema={activityTeamForm} /> : null}
      </Modal>

      <Modal title="驳回报名" open={!!rejectTarget} onClose={() => setRejectTarget(null)}
        footer={(
          <>
            <Button className="btn-ghost" onClick={() => setRejectTarget(null)}>取消</Button>
            <Button className="btn-danger" onClick={() => rejectTarget && review(rejectTarget.id, 'rejected')}>确认驳回</Button>
          </>
        )}>
        <p className="muted-2">确认驳回「{rejectTarget ? primaryName(rejectTarget) : ''}」的报名？驳回后该名额释放。</p>
      </Modal>
    </div>
  );
}

function primaryName(r: ActivityRegistration): string {
  if (r.teamName?.trim()) return r.teamName;
  const name = r.formData?.name;
  if (name != null && String(name).trim()) return String(name);
  return `报名人 #${r.userId}`;
}

function csvCell(v: string): string {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function fmtVal(v: unknown): string {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(fmtVal).join('、');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function RegistrationDetail({ reg, formSchema, teamFormSchema }: { reg: ActivityRegistration; formSchema: ActivityFormField[]; teamFormSchema: ActivityFormField[] }) {
  // 兼容历史数据:早期记录把整份字段包在了顶层 "formData" 键里,这里展开还原
  const rawForm = reg.formData ?? {};
  const formObj: Record<string, unknown> =
    rawForm.formData && typeof rawForm.formData === 'object' && !Array.isArray(rawForm.formData)
      ? (rawForm.formData as Record<string, unknown>)
      : rawForm;
  const formData = formObj;
  const entries = Object.entries(formData).filter(([k]) => k !== 'name' && k !== 'formData');
  const labelOf = (k: string) => formSchema.find((f) => f.key === k)?.label ?? k;
  const teamLabelOf = (k: string) => teamFormSchema.find((f) => f.key === k)?.label ?? k;
  const teamEntries = Object.entries(reg.teamFormData ?? {});
  const extraKeys = Array.from(new Set((reg.members ?? []).flatMap((m) => Object.keys(m.extra ?? {}))));
  const name = primaryName(reg);
  const initial = (name || '?').replace(/[#\s]/g, '').slice(0, 1).toUpperCase() || '?';
  // 报名信息:组队模式展示整队字段(teamFormData),个人模式展示本人字段(formData),二选一避免重复
  const infoEntries = teamEntries.length ? teamEntries : entries;
  const infoLabelOf = (k: string) => (teamEntries.length ? teamLabelOf(k) : labelOf(k));
  return (
    <div className="reg-detail">
      <div className="rd-head">
        <div className="rd-avatar">{initial}</div>
        <div className="rd-head-main">
          <div className="rd-head-name">{name}</div>
          <div className="muted t-xs">用户 #{reg.userId} · 共 {reg.memberCount} 人</div>
        </div>
        <span className={`badge ${REG_STATUS_META[reg.status]?.tone ?? 'gray'}`}>{REG_STATUS_META[reg.status]?.label ?? reg.status}</span>
      </div>

      {infoEntries.length ? (
        <div className="rd-section">
          <div className="rd-section-title"><ClipboardList size={13} /> 报名信息</div>
          <div className="kv-grid">
            {infoEntries.map(([k, v]) => (
              <div className="kv" key={k}><span className="k">{infoLabelOf(k)}</span><span className="v">{fmtVal(v)}</span></div>
            ))}
          </div>
        </div>
      ) : null}

      {reg.members?.length ? (
        <div className="rd-section">
          <div className="rd-section-title"><Users size={13} /> 队员（{reg.members?.length ?? 0}）</div>
          <div className="table-scroll-x">
            <table className="table compact">
              <thead><tr><th>#</th><th>姓名</th>{extraKeys.map((k) => <th key={k}>{labelOf(k)}</th>)}</tr></thead>
              <tbody>
                {reg.members.map((m, i) => (
                  <tr key={i}>
                    <td className="mono t-sm">{i + 1}</td>
                    <td>{m.name || '—'}</td>
                    {extraKeys.map((k) => <td key={k}>{String((m.extra ?? {})[k] ?? '') || '—'}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
