import { AppLink } from '../../shared/ui/AppLink';
import { ArrowLeft, ImagePlus, Loader2, Plus, Trash2, Save } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ApiError, api, isNotFoundError } from '../../shared/api';
import { Button, Card, CardHeader, DateTimePicker, MarkdownToolbarEditor, Select, Switch, TagInput, useUpload } from '../../shared/ui';
import { ResourceNotFound } from '../../shared/components/ResourceNotFound';
import type { Activity, ActivityFormField, ActivityPersistPayload, ActivityRegistrationMode, ActivityVisibility, User } from '../../shared/types';
import { navigate } from '../../shared/lib/router';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const FIELD_TYPES: Array<{ value: ActivityFormField['type']; label: string }> = [
  { value: 'text', label: '文本' },
  { value: 'tel', label: '电话' },
  { value: 'email', label: '邮箱' },
  { value: 'number', label: '数字' },
  { value: 'select', label: '下拉选择' },
];

function newFieldKey() {
  return 'field_' + Math.random().toString(36).slice(2, 8);
}

export function ActivityEditPage({ activityId, user, toast }: { activityId: string; user: User | null; toast: ToastFn }) {
  const isNew = activityId === 'new';
  const [loading, setLoading] = useState(!isNew);
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [tagline, setTagline] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [coverKey, setCoverKey] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<ActivityVisibility>('public');
  const [password, setPassword] = useState('');
  const [registrationMode, setRegistrationMode] = useState<ActivityRegistrationMode>('individual');
  const [teamMin, setTeamMin] = useState('');
  const [teamMax, setTeamMax] = useState('');
  const [capacity, setCapacity] = useState('');
  const [requireApproval, setRequireApproval] = useState(false);
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [eventStartAt, setEventStartAt] = useState('');
  const [eventEndAt, setEventEndAt] = useState('');
  const [location, setLocation] = useState('');
  const [organizer, setOrganizer] = useState('');
  const [bannerEnabled, setBannerEnabled] = useState(false);
  const [bannerWeight, setBannerWeight] = useState('0');
  const [formFields, setFormFields] = useState<ActivityFormField[]>([]);
  const [teamFormFields, setTeamFormFields] = useState<ActivityFormField[]>([]);

  const fileRef = useRef<HTMLInputElement>(null);
  const { uploading, upload } = useUpload('course-cover', (m) => toast('error', m));

  useEffect(() => {
    if (isNew) return;
    setLoading(true);
    api.getActivityAdmin(activityId)
      .then((a: Activity) => {
        setTitle(a.title ?? '');
        setTagline(a.tagline ?? '');
        setDescription(a.description ?? '');
        setCategory(a.category ?? '');
        setCoverKey(a.coverKey ?? null);
        setVisibility(a.visibility ?? 'public');
        setPassword(a.password ?? '');
        setRegistrationMode(a.registrationMode ?? 'individual');
        setTeamMin(a.teamMin != null ? String(a.teamMin) : '');
        setTeamMax(a.teamMax != null ? String(a.teamMax) : '');
        setCapacity(a.capacity != null ? String(a.capacity) : '');
        setRequireApproval(!!a.requireApproval);
        setStartAt(a.startAt ?? '');
        setEndAt(a.endAt ?? '');
        setEventStartAt(a.eventStartAt ?? '');
        setEventEndAt(a.eventEndAt ?? '');
        setLocation(a.location ?? '');
        setOrganizer(a.organizer ?? '');
        setBannerEnabled(!!a.bannerEnabled);
        setBannerWeight(a.bannerWeight != null ? String(a.bannerWeight) : '0');
        setFormFields(Array.isArray(a.formSchema) ? a.formSchema : []);
        setTeamFormFields(Array.isArray(a.teamFormSchema) ? a.teamFormSchema : []);
      })
      .catch((e) => {
        if (e instanceof ApiError && isNotFoundError(e)) setNotFound(true);
        else toast('error', e instanceof ApiError ? e.message : '加载失败');
      })
      .finally(() => setLoading(false));
  }, [activityId]);

  async function onUploadCover() {
    const input = fileRef.current;
    if (!input?.files?.length) return;
    const url = await upload(input.files[0]);
    input.value = '';
    if (url) { setCoverKey(url); toast('success', '封面已上传'); }
  }

  function addField() {
    setFormFields((list) => [...list, { key: newFieldKey(), label: '', type: 'text', required: false }]);
  }
  function updateField(idx: number, patch: Partial<ActivityFormField>) {
    setFormFields((list) => list.map((f, i) => (i === idx ? { ...f, ...patch } : f)));
  }
  function removeField(idx: number) {
    setFormFields((list) => list.filter((_, i) => i !== idx));
  }
  function addTeamField() {
    setTeamFormFields((list) => [...list, { key: newFieldKey(), label: '', type: 'text', required: false }]);
  }
  function updateTeamField(idx: number, patch: Partial<ActivityFormField>) {
    setTeamFormFields((list) => list.map((f, i) => (i === idx ? { ...f, ...patch } : f)));
  }
  function removeTeamField(idx: number) {
    setTeamFormFields((list) => list.filter((_, i) => i !== idx));
  }

  async function save() {
    if (!title.trim()) { toast('error', '请填写活动标题'); return; }
    if (!startAt || !endAt) { toast('error', '请设置报名开始与结束时间'); return; }
    if (visibility === 'password' && !password.trim()) { toast('error', '口令可见性必须设置口令'); return; }
    for (const f of formFields) {
      if (!f.label.trim()) { toast('error', '报名字段的「字段名」不能为空'); return; }
    }
    if (registrationMode === 'team') {
      for (const f of teamFormFields) {
        if (!f.label.trim()) { toast('error', '队伍信息字段的「字段名」不能为空'); return; }
      }
    }

    const payload: ActivityPersistPayload = {
      title: title.trim(),
      tagline: tagline.trim() || undefined,
      description: description || undefined,
      coverKey: coverKey || null,
      category: category.trim() || undefined,
      visibility,
      password: visibility === 'password' ? password : undefined,
      registrationMode,
      teamMin: registrationMode === 'team' && teamMin.trim() ? Number(teamMin) : undefined,
      teamMax: registrationMode === 'team' && teamMax.trim() ? Number(teamMax) : undefined,
      capacity: capacity.trim() === '' ? null : Number(capacity),
      requireApproval,
      formSchema: formFields.map((f) => ({ ...f, label: f.label.trim() })),
      teamFormSchema: registrationMode === 'team' ? teamFormFields.map((f) => ({ ...f, label: f.label.trim() })) : [],
      bannerEnabled,
      bannerWeight: bannerWeight.trim() ? Number(bannerWeight) : 0,
      startAt,
      endAt,
      eventStartAt: eventStartAt || null,
      eventEndAt: eventEndAt || null,
      location: location.trim() || undefined,
      organizer: organizer.trim() || undefined,
    };

    setSaving(true);
    try {
      if (isNew) {
        const created = await api.createActivity(payload);
        toast('success', '活动已创建（草稿）');
        navigate(`/super/activities/${created.id}/edit`);
      } else {
        await api.updateActivity(activityId, payload);
        toast('success', '已保存');
      }
    } catch (e) {
      toast('error', e instanceof ApiError ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="py-40 center muted t-sm"><Loader2 className="spin" /> 加载中…</div>;
  }

  if (notFound) {
    return <ResourceNotFound title="活动不存在" detail="该活动可能已被删除。" backHref="/super/activities" backLabel="返回活动列表" />;
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>{isNew ? '新建活动' : '编辑活动'}</h2>
          <p>配置活动信息与报名表单，保存后为草稿，发布后学生可见并可报名。</p>
        </div>
        <div className="sp" />
        <AppLink className="btn btn-ghost" href="/super/activities"><ArrowLeft size={16} /> 返回列表</AppLink>
        <Button className="btn-primary" icon={<Save size={13} />} disabled={saving} onClick={() => void save()}>
          {saving ? '保存中…' : '保存'}
        </Button>
      </div>

      <div className="dash act-edit-grid">
        <div className="flex col gap-16">
          <Card className="card-pad">
            <CardHeader title="基本信息" />
            <div className="field mt-12">
              <label>活动标题<span className="req">*</span></label>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：ACM 程序设计竞赛校赛" />
            </div>
            <div className="field">
              <label>标语 / 副标题</label>
              <input className="input" value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="一句话简介，展示在列表与横幅" />
            </div>
            <div className="field">
              <label>分类</label>
              <input className="input" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="例如：竞赛 / 讲座 / 招新" />
            </div>
            <div className="field">
              <label>活动介绍</label>
              <MarkdownToolbarEditor value={description} onChange={setDescription} height={180} placeholder="支持 Markdown，介绍活动内容、规则、奖励等" toast={toast} />
            </div>
            <div className="field">
              <label>活动封面（16:9 推荐）</label>
              <div className="cover-picker">
                <div className="cover-preview">
                  {coverKey ? <img src={coverKey} alt="封面" loading="lazy" /> : <span className="cover-empty"><ImagePlus size={22} />16:9 封面</span>}
                </div>
                <div className="cover-actions">
                  <div className="cover-action-row">
                    <Button className="btn-sm btn-primary" disabled={uploading} onClick={() => fileRef.current?.click()}>
                      {uploading ? <Loader2 size={13} className="spin" /> : <ImagePlus size={13} />}{uploading ? '上传中…' : '上传封面'}
                    </Button>
                    {coverKey ? <Button className="btn-sm btn-ghost danger" icon={<Trash2 size={13} />} onClick={() => setCoverKey(null)}>移除</Button> : null}
                  </div>
                  <span className="cover-hint">支持 JPG / PNG / WebP，≤ 5MB</span>
                </div>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={() => void onUploadCover()} />
              </div>
            </div>
          </Card>

          <Card className="card-pad">
            <CardHeader title="时间 & 地点" />
            <div className="field-grid mt-12">
              <div className="field">
                <label>报名开始<span className="req">*</span></label>
                <DateTimePicker value={startAt} onChange={setStartAt} placeholder="报名开始时间" />
              </div>
              <div className="field">
                <label>报名结束<span className="req">*</span></label>
                <DateTimePicker value={endAt} onChange={setEndAt} placeholder="报名结束时间" minDate={startAt ? new Date(startAt) : undefined} />
              </div>
              <div className="field">
                <label>活动开始</label>
                <DateTimePicker value={eventStartAt} onChange={setEventStartAt} placeholder="活动开始（可选）" />
              </div>
              <div className="field">
                <label>活动结束</label>
                <DateTimePicker value={eventEndAt} onChange={setEventEndAt} placeholder="活动结束（可选）" />
              </div>
            </div>
            <div className="field-grid">
              <div className="field">
                <label>地点</label>
                <input className="input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="例如：第一教学楼 301" />
              </div>
              <div className="field">
                <label>主办方</label>
                <input className="input" value={organizer} onChange={(e) => setOrganizer(e.target.value)} placeholder="例如：计算机协会" />
              </div>
            </div>
          </Card>
        </div>

        <div className="flex col gap-16">
          <Card className="card-pad">
            <CardHeader title="报名设置" />
            <div className="field mt-12">
              <label>可见性</label>
              <div className="segmented">
                {(['public', 'password', 'private'] as ActivityVisibility[]).map((v) => (
                  <button key={v} type="button" className={visibility === v ? 'active' : ''} onClick={() => setVisibility(v)}>
                    {v === 'public' ? '公开' : v === 'password' ? '口令' : '私有'}
                  </button>
                ))}
              </div>
            </div>
            {visibility === 'password' ? (
              <div className="field">
                <label>报名口令</label>
                <input className="input" type="text" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="学生报名时需输入此口令" />
              </div>
            ) : null}
            <div className="field">
              <label>报名形式</label>
              <div className="segmented">
                {(['individual', 'team'] as ActivityRegistrationMode[]).map((m) => (
                  <button key={m} type="button" className={registrationMode === m ? 'active' : ''} onClick={() => setRegistrationMode(m)}>
                    {m === 'individual' ? '个人' : '组队'}
                  </button>
                ))}
              </div>
            </div>
            {registrationMode === 'team' ? (
              <div className="field-grid">
                <div className="field">
                  <label>队伍最少人数</label>
                  <input className="input" type="number" min={1} value={teamMin} onChange={(e) => setTeamMin(e.target.value)} placeholder="如 1" />
                </div>
                <div className="field">
                  <label>队伍最多人数</label>
                  <input className="input" type="number" min={1} value={teamMax} onChange={(e) => setTeamMax(e.target.value)} placeholder="如 3" />
                </div>
              </div>
            ) : null}
            <div className="field-grid">
              <div className="field">
                <label>名额上限</label>
                <input className="input" type="number" min={0} value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="留空 = 不限" />
              </div>
              <div className="field">
                <label>横幅权重</label>
                <input className="input" type="number" value={bannerWeight} onChange={(e) => setBannerWeight(e.target.value)} placeholder="数字越大越靠前" />
              </div>
            </div>
            <div className="switch-row">
              <Switch checked={requireApproval} onChange={setRequireApproval} label="需审核" />
              <span className="muted t-sm">开启后报名需主办方审核通过才生效</span>
            </div>
            <div className="switch-row">
              <Switch checked={bannerEnabled} onChange={setBannerEnabled} label="工作台横幅" />
              <span className="muted t-sm">开启后（且已发布、在报名期内）会在学生工作台展示轮播</span>
            </div>
          </Card>

          {registrationMode === 'team' ? (
            <Card className="card-pad">
              <CardHeader title="队伍信息字段" action={<Button className="btn-sm btn-ghost" icon={<Plus size={13} />} onClick={addTeamField}>添加字段</Button>} />
              <p className="muted t-xs mt-8 mb-12">
                以下字段属于<b>整个队伍</b>（如队伍口号、队伍简介），组队报名时<b>整队只需填写一次</b>。可自由添加任意字段，无需改表结构。
              </p>
              {teamFormFields.length === 0 ? (
                <div className="empty-state compact"><p>暂无队伍信息字段。</p></div>
              ) : (
                <div className="form-fields">
                  {teamFormFields.map((f, i) => (
                    <div className="form-field-row" key={f.key}>
                      <div className="ff-head">
                        <span className="ff-idx">#{i + 1}</span>
                        <input className="input" value={f.label} onChange={(e) => updateTeamField(i, { label: e.target.value })} placeholder="字段名，如：队伍口号" />
                        <button type="button" className="btn btn-sm btn-ghost btn-icon danger" aria-label="删除字段" onClick={() => removeTeamField(i)}><Trash2 size={13} /></button>
                      </div>
                      <div className="ff-body">
                        <Select
                          className="ff-type"
                          value={f.type}
                          options={FIELD_TYPES.map((t) => ({ value: t.value, label: t.label }))}
                          onChange={(v) => updateTeamField(i, { type: v as ActivityFormField['type'] })}
                        />
                        {f.type === 'select' ? (
                          <TagInput value={f.options ?? []} onChange={(tags) => updateTeamField(i, { options: tags })} placeholder="输入选项后回车添加" />
                        ) : (
                          <input className="input" value={f.placeholder ?? ''} onChange={(e) => updateTeamField(i, { placeholder: e.target.value })} placeholder="占位提示（可选）" />
                        )}
                        <label className="ff-req">
                          <Switch checked={!!f.required} onChange={(v) => updateTeamField(i, { required: v })} label="必填" />
                          <span className="ff-req-label" onClick={() => updateTeamField(i, { required: !f.required })}>必填</span>
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ) : null}

          <Card className="card-pad">
            <CardHeader title="报名表单字段" action={<Button className="btn-sm btn-ghost" icon={<Plus size={13} />} onClick={addField}>添加字段</Button>} />
            <p className="muted t-xs mt-8 mb-12">
              {registrationMode === 'team'
                ? '以下字段将收集到每位队员（如年级、专业），逐人填写，随报名存入队员附加信息。'
                : '以下字段将收集到报名人本人，可自由添加任意字段，无需改表结构。'}
            </p>
            {formFields.length === 0 ? (
              <div className="empty-state compact"><p>暂无自定义字段，报名仅收集基础信息。</p></div>
            ) : (
              <div className="form-fields">
                {formFields.map((f, i) => (
                  <div className="form-field-row" key={f.key}>
                    <div className="ff-head">
                      <span className="ff-idx">#{i + 1}</span>
                      <input className="input" value={f.label} onChange={(e) => updateField(i, { label: e.target.value })} placeholder="字段名，如：年级" />
                      <button type="button" className="btn btn-sm btn-ghost btn-icon danger" aria-label="删除字段" onClick={() => removeField(i)}><Trash2 size={13} /></button>
                    </div>
                      <div className="ff-body">
                        <Select
                          className="ff-type"
                          value={f.type}
                          options={FIELD_TYPES.map((t) => ({ value: t.value, label: t.label }))}
                          onChange={(v) => updateField(i, { type: v as ActivityFormField['type'] })}
                        />
                        {f.type === 'select' ? (
                        <TagInput value={f.options ?? []} onChange={(tags) => updateField(i, { options: tags })} placeholder="输入选项后回车添加" />
                      ) : (
                        <input className="input" value={f.placeholder ?? ''} onChange={(e) => updateField(i, { placeholder: e.target.value })} placeholder="占位提示（可选）" />
                      )}
                      <label className="ff-req">
                        <Switch checked={!!f.required} onChange={(v) => updateField(i, { required: v })} label="必填" />
                        <span className="ff-req-label" onClick={() => updateField(i, { required: !f.required })}>必填</span>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
