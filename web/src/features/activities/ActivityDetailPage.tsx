import { Skeleton } from '../../shared/ui/Skeleton';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  LogIn,
  MapPin,
  Users,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, api, isNotFoundError } from '../../shared/api';
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, RichText, Select } from '../../shared/ui';
import { ResourceNotFound } from '../../shared/components/ResourceNotFound';
import { navigate } from '../../shared/lib/router';
import type { Activity, ActivityFormField, ActivityRegStatus, User } from '../../shared/types';
import {
  activityModeMeta,
  activityPhaseMeta,
  activityVisibilityMeta,
  ActivityThumb,
  formatActivityPeriod,
} from './activityCells';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const REG_STATUS_META: Record<ActivityRegStatus, { tone: string; label: string }> = {
  pending: { tone: 'pending', label: '待审核' },
  approved: { tone: 'ac', label: '已通过' },
  rejected: { tone: 'wa', label: '已驳回' },
  cancelled: { tone: 'gray', label: '已取消' },
};

export function ActivityDetailPage({ activityId, user, toast }: { activityId: string; user: User | null; toast: ToastFn }) {
  const [activity, setActivity] = useState<Activity | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    setLoading(true);
    setNotFound(false);
    api.getActivity(activityId)
      .then(setActivity)
      .catch((e) => {
        // 资源不存在(404)或未发布(403 FORBIDDEN)统一走 ResourceNotFound，与项目其他详情页一致
        if (isNotFoundError(e) || (e instanceof ApiError && e.status === 403)) {
          setNotFound(true);
        } else {
          toast('error', e instanceof ApiError ? e.message : '加载失败，请稍后重试');
        }
      })
      .finally(() => setLoading(false));
  }, [activityId, attempt]);

  if (loading) {
    return <Skeleton layout="detail" />;
  }
  if (!activity && !notFound) return <EmptyState title="活动加载失败" tone="warn"
    action={<Button onClick={() => setAttempt(n => n + 1)}>重试</Button>} />;
  if (notFound || !activity) {
    return (
      <ResourceNotFound
        title="活动不存在或未发布"
        detail="该活动可能已被删除，或尚未发布。请检查链接是否正确。"
        backHref="/activities"
        backLabel="返回活动列表"
      />
    );
  }

  return (
    <div>
      <div className="act-detail-hero">
        <ActivityThumb activity={activity} className="act-detail-cover" />
        <div className="act-detail-head">
          <div className="flex items-center gap-8 wrap mb-8">
            <span className={`badge ${activityPhaseMeta(activity.phase).tone}`}>{activityPhaseMeta(activity.phase).label}</span>
            <span className={`badge ghost`}><Users />{activityModeMeta(activity.registrationMode).label}</span>
            <span className={`badge ghost`}><Lock />{activityVisibilityMeta(activity.visibility).label}</span>
            {activity.category ? <span className="badge ghost">{activity.category}</span> : null}
          </div>
          <h2>{activity.title}</h2>
          {activity.tagline ? <p className="act-tagline">{activity.tagline}</p> : null}
          <div className="act-meta-row">
            <span className="m"><CalendarDays />报名 {formatActivityPeriod(activity.startAt, activity.endAt)}</span>
            {activity.eventStartAt ? <span className="m"><Clock />活动 {formatActivityPeriod(activity.eventStartAt, activity.eventEndAt ?? activity.eventStartAt)}</span> : null}
            {activity.location ? <span className="m"><MapPin />{activity.location}</span> : null}
            {activity.organizer ? <span className="m"><Users />主办：{activity.organizer}</span> : null}
            <span className="m">
              <Users />报名 {activity.registrationCount ?? 0}{activity.capacity != null ? `/${activity.capacity}` : '（不限）'}
            </span>
          </div>
        </div>
      </div>

      <div className="dash act-detail-grid">
        <Card className="card-pad">
          <div className="lbl mb-12">活动介绍</div>
          {activity.description?.trim() ? (
            <RichText text={activity.description} />
          ) : (
            <p className="muted-2">主办方暂未填写活动介绍。</p>
          )}
        </Card>

        <RegistrationPanel activity={activity} user={user} toast={toast} onChanged={() => {
          api.getActivity(activityId).then(setActivity).catch(() => {});
        }} />
      </div>
    </div>
  );
}

function RegistrationPanel({ activity, user, toast, onChanged }: { activity: Activity; user: User | null; toast: ToastFn; onChanged: () => void }) {
  const isTeam = activity.registrationMode === 'team';
  const myStatus = activity.myRegistrationStatus ?? null;
  const [formData, setFormData] = useState<Record<string, unknown>>({});
  const [teamFormData, setTeamFormData] = useState<Record<string, unknown>>({});
  const [password, setPassword] = useState('');
  const [members, setMembers] = useState<Array<Record<string, unknown>>>(() =>
    isTeam ? initMembers(activity.teamMin) : [],
  );
  const [submitting, setSubmitting] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);

  const phase = activity.phase;
  const open = phase === 'open';

  // 未登录：渲染登录门,不展示报名表单(报名需登录)
  if (!user) {
    return (
      <Card className="card-pad">
        <div className="lbl mb-12">报名</div>
        <EmptyState
          icon={<Lock />}
          title="登录后即可报名"
          detail="该活动报名需要登录账号，登录后填写信息并提交。"
        />
        <Button className="btn-primary btn-block btn-lg mt-16" icon={<LogIn />} onClick={() => navigate('/login', { replace: true })}>前往登录</Button>
      </Card>
    );
  }

  const canCancel = myStatus === 'pending' || myStatus === 'approved';

  const formFields = useMemo<ActivityFormField[]>(() => (Array.isArray(activity.formSchema) ? activity.formSchema : []), [activity.formSchema]);
  const teamFormFields = useMemo<ActivityFormField[]>(() => (Array.isArray(activity.teamFormSchema) ? activity.teamFormSchema : []), [activity.teamFormSchema]);

  // 口令可见性且未报名：必须填口令
  const needPassword = activity.visibility === 'password' && !myStatus;

  function updateMember(idx: number, key: string, value: unknown) {
    setMembers((list) => list.map((m, i) => (i === idx ? { ...m, [key]: value } : m)));
  }

  function addMember() {
    const max = activity.teamMax ?? Infinity;
    setMembers((list) => (list.length >= max ? list : [...list, {}]));
  }

  function removeMember(idx: number) {
    const min = activity.teamMin ?? 1;
    setMembers((list) => (list.length <= min ? list : list.filter((_, i) => i !== idx)));
  }

  async function submit() {
    // 校验自定义字段（个人模式填本人；组队模式下这些字段逐人填在队员卡片，由下方队员循环校验，此处跳过以免误报）
    if (!isTeam) {
      for (const f of formFields) {
        const v = formData[f.key];
        if (f.required && (v == null || String(v).trim() === '')) {
          toast('error', `请填写：${f.label}`);
          return;
        }
      }
    }
    if (needPassword && password.trim() === '') {
      toast('error', '请填写报名口令');
      return;
    }
    if (isTeam) {
      const min = activity.teamMin ?? 1;
      const max = activity.teamMax ?? Infinity;
      if (members.length < min || members.length > max) {
        toast('error', `队伍人数需在 ${min} ~ ${max} 之间`);
        return;
      }
      for (const f of teamFormFields) {
        if (f.required && !String(teamFormData[f.key] ?? '').trim()) {
          toast('error', `请填写队伍信息：${f.label}`);
          return;
        }
      }
      for (const m of members) {
        for (const f of formFields) {
          if (f.required && !String(m[f.key] ?? '').trim()) {
            toast('error', `请为每位队员填写：${f.label}`);
            return;
          }
        }
      }
    }
    setSubmitting(true);
    try {
      const payload: { teamName?: string; password?: string; formData?: Record<string, unknown>; teamFormData?: Record<string, unknown>; members?: Array<Record<string, unknown>> } = {
        formData,
      };
      if (needPassword) payload.password = password;
      if (isTeam) {
        payload.teamFormData = teamFormData;
        payload.members = members;
      }
      const reg = await api.registerActivity(activity.id, payload);
      toast('success', reg.status === 'pending' ? '报名已提交，等待审核' : '报名成功');
      onChanged();
    } catch (e) {
      toast('error', e instanceof ApiError ? e.message : '报名失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  }

  async function doCancel() {
    try {
      await api.cancelActivityRegistration(activity.id);
      toast('success', '已取消报名');
      onChanged();
    } catch (e) {
      toast('error', e instanceof ApiError ? e.message : '取消失败');
    } finally {
      setCancelOpen(false);
    }
  }

  // 已报名：展示状态
  if (myStatus) {
    const meta = REG_STATUS_META[myStatus];
    return (
      <Card className="card-pad list-card">
        <div className="lbl mb-12">我的报名</div>
        <div className={`reg-result ${meta.tone}`}>
          <div className="reg-result-icon">
            {myStatus === 'pending' ? <Clock size={26} /> : null}
            {myStatus === 'approved' ? <CheckCircle2 size={26} /> : null}
            {myStatus === 'rejected' || myStatus === 'cancelled' ? <XCircle size={26} /> : null}
          </div>
          <div className="reg-result-title">{meta.label}</div>
          <p className="reg-result-desc muted-2">
            {myStatus === 'pending' ? '报名正在等待主办方审核，可随时取消。' : null}
            {myStatus === 'approved' ? '报名已通过，等待活动开始。' : null}
            {myStatus === 'rejected' ? '报名未通过，可联系主办方了解原因。' : null}
            {myStatus === 'cancelled' ? '你已取消本次报名。' : null}
          </p>
        </div>
        {canCancel ? (
          <Button className="btn-danger btn-block mt-16" onClick={() => setCancelOpen(true)}>取消报名</Button>
        ) : null}
        <ConfirmDialog
          open={cancelOpen}
          title="取消报名"
          detail="取消后名额释放，若想再次参加需重新报名。确定取消吗？"
          confirmText="取消报名"
          danger
          onCancel={() => setCancelOpen(false)}
          onConfirm={doCancel}
        />
      </Card>
    );
  }

  // 未报名
  if (!open) {
    return (
      <Card className="card-pad">
        <div className="lbl mb-12">报名</div>
        <EmptyState
          title={phase === 'upcoming' ? '报名未开始' : '报名已结束'}
          detail={phase === 'upcoming' ? `报名将于 ${formatActivityPeriod(activity.startAt, activity.endAt)} 开放。` : '该活动已不在报名期内。'}
          icon={<Clock />}
        />
      </Card>
    );
  }

  return (
    <Card className="card-pad">
      <div className="lbl mb-12">填写报名{isTeam ? '（组队）' : '（个人）'}</div>

      {needPassword ? (
        <div className="field mb-12">
          <label>报名口令</label>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="请输入活动口令" />
        </div>
      ) : null}

      {isTeam && teamFormFields.length ? (
        <div className="team-info-block">
          <div className="lbl mb-8">队伍信息<span className="muted t-xs">（整队填写一次）</span></div>
          {teamFormFields.map((f) => (
            <FormFieldInput key={f.key} field={f} value={teamFormData[f.key]} onChange={(v) => setTeamFormData((d) => ({ ...d, [f.key]: v }))} />
          ))}
        </div>
      ) : null}

      {!isTeam ? (
        formFields.map((f) => (
          <FormFieldInput key={f.key} field={f} value={formData[f.key]} onChange={(v) => setFormData((d) => ({ ...d, [f.key]: v }))} />
        ))
      ) : null}

      {isTeam ? (
        <div className="team-members-block">
          <div className="flex items-center gap-8 mb-8">
            <span className="lbl">队员信息</span>
            <span className="muted t-xs">
              {members.length} 人{activity.teamMin != null || activity.teamMax != null
                ? `（${activity.teamMin ?? 1}–${activity.teamMax ?? '不限'} 人）` : ''}
            </span>
            <div className="sp" />
            <Button className="btn-sm btn-ghost" disabled={members.length >= (activity.teamMax ?? Infinity)} onClick={addMember}>+ 添加队员</Button>
          </div>
          {members.map((m, i) => (
            <div className="member-card" key={i}>
              <div className="member-card-head">
                <span className="member-idx">{i + 1}</span>
                <span className="member-role">{i === 0 ? '队长（本人）' : `队员 ${i}`}</span>
                {members.length > (activity.teamMin ?? 1) ? (
                  <button type="button" className="btn btn-sm btn-ghost btn-icon danger member-del" aria-label="删除队员" onClick={() => removeMember(i)}>✕</button>
                ) : null}
              </div>
              {formFields.length ? (
                <div className="member-fields">
                  {formFields.map((f) => (
                    <FormFieldInput key={f.key} field={f} value={m[f.key]} onChange={(v) => updateMember(i, f.key, v)} />
                  ))}
                </div>
              ) : (
                <p className="muted-2 t-xs">该活动暂未配置队员信息字段。</p>
              )}
            </div>
          ))}
        </div>
      ) : null}

      <Button className="btn-primary btn-block btn-lg mt-16" disabled={submitting} onClick={() => void submit()}>
        {submitting ? <Loader2 className="spin" /> : (isTeam ? <Users /> : <CheckCircle2 />)}
        {submitting ? '提交中…' : (activity.requireApproval ? '提交报名（待审核）' : '确认报名')}
      </Button>
      <p className="muted-2 mt-8 center">提交即表示你已知悉并同意活动相关安排。</p>
    </Card>
  );
}

function initMembers(min?: number): Array<Record<string, unknown>> {
  const n = Math.max(1, min ?? 1);
  return Array.from({ length: n }, () => ({}));
}

function FormFieldInput({ field, value, onChange }: { field: ActivityFormField; value: unknown; onChange: (v: unknown) => void }) {
  return (
    <div className="field mb-12">
      <label>{field.label}{field.required ? <span className="req">*</span> : null}</label>
      {field.type === 'select' ? (
        <Select
          value={value == null ? '' : String(value)}
          placeholder="请选择"
          options={(field.options ?? []).map((opt) => ({ value: opt, label: opt }))}
          onChange={(v) => onChange(v)}
        />
      ) : (
        <input
          className="input"
          type={field.type === 'number' ? 'number' : field.type === 'tel' ? 'tel' : field.type === 'email' ? 'email' : 'text'}
          value={value == null ? '' : String(value)}
          placeholder={field.placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}
