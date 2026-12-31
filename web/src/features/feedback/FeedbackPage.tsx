import { http, isUnavailable } from '../../shared/api/http';
import { RequestFailure } from '../../shared/components/RequestFailure';
import { Skeleton, SkeletonBar } from '../../shared/ui/Skeleton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { History, ImagePlus, Inbox, MessageSquarePlus, RefreshCw, Send, X } from 'lucide-react';
import { useRemoteData } from '../../shared/hooks/useRemoteData';
import { Badge, Button, Card, CardHeader, EmptyState, Modal, Pagination } from '../../shared/ui';
import type { ApiEnvelope, Toast } from '../../shared/types';
import './feedback.css';

const statuses = { open: '待处理', processing: '处理中', resolved: '已解决' };
type Status = keyof typeof statuses;
type Entry = { id: number; username: string; description: string; status: Status; reply: string; imageCount: number; createdAt: string };
type Props = { manage: boolean; toast: (type: Toast['type'], message: string) => void };
const empty: ApiEnvelope<Entry[]> = { data: [] };
const formats = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

function Picture({ source, index, remove }: { source: File | string; index: number; remove?: () => void }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState<Error | undefined>();
  const [open, setOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = '';
    setError(undefined);
    setUrl('');
    const blob = typeof source === 'string' ? http.image(source, controller.signal) : Promise.resolve(source);
    blob.then(file => {
      if (!controller.signal.aborted) {
        objectUrl = URL.createObjectURL(file);
        setUrl(objectUrl);
      }
    }).catch(cause => { if (!controller.signal.aborted) setError(cause); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [source, retry]);
  const label = '截图 ' + (index + 1);
  const denied = isUnavailable(error);
  const message = denied ? (error.status === 404 ? '已失效' : '无权查看') : '重试';
  return <div className="fb-picture">
    <button type="button" className="fb-thumb" disabled={denied || (!url && !error)} aria-label={error ? message + label : '预览' + label}
      onClick={() => error ? setRetry(retry + 1) : setOpen(true)}>
      {error ? message : url ? <img src={url} alt={label} onError={() => setError(new Error())} /> : <SkeletonBar height="100%" />}
    </button>
    {remove && <button type="button" className="fb-remove" aria-label={'删除' + label} onClick={remove}><X /></button>}
    {open && <Modal open wide title={label} onClose={() => setOpen(false)}><img className="fb-large" src={url} alt={label} /></Modal>}
  </div>;
}

function Compose({ toast, sent }: Pick<Props, 'toast'> & { sent: () => void }) {
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  function add(batch: File[]) {
    if (saving) return;
    if (batch.length + files.length > 6) return toast('error', '最多添加 6 张截图');
    if (batch.some(f => !formats.includes(f.type) || !f.size || f.size > 5 * 1024 * 1024)) {
      return toast('error', '请选择 JPG、PNG、GIF 或 WebP 图片，单张不超过 5 MB');
    }
    setFiles([...files, ...batch]);
  }
  async function submit() {
    if (!description.trim() || saving) return;
    setSaving(true);
    const body = new FormData();
    body.append('description', description.trim());
    files.forEach(file => body.append('images', file));
    try {
      const id = await http.postForm<number>('/api/feedback', body, 90000);
      setDescription('');
      setFiles([]);
      toast('success', '反馈 #' + id + ' 已提交');
      sent();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : '提交失败，请重试');
    } finally { setSaving(false); }
  }
  return <Card>
    <CardHeader icon={<MessageSquarePlus />} title="问题反馈" />
    <form className="card-pad fb-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className="fb-row"><label htmlFor="fb-description">问题描述</label><small>{description.length} / 2000</small></div>
      <textarea id="fb-description" className="textarea" rows={5} required disabled={saving} maxLength={2000}
        placeholder="请描述遇到的问题、操作步骤和预期结果。如与题目有关，请附上题号。"
        value={description} onChange={e => setDescription(e.target.value)}
        onPaste={e => { if (e.clipboardData.files.length) { e.preventDefault(); add(Array.from(e.clipboardData.files)); } }} />
      <div className="fb-row"><b>截图（选填）</b><small>{files.length} / 6</small></div>
      <div className="fb-photos">
        {files.map((file, i) => <Picture key={i + file.name} source={file} index={i}
          remove={saving ? undefined : () => setFiles(files.filter((_, n) => i !== n))} />)}
        <input hidden ref={picker} type="file" multiple accept={formats.join(',')} aria-label="选择截图"
          onChange={e => { add(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        {files.length < 6 && <button className="fb-add" type="button" disabled={saving} onClick={() => picker.current?.click()}><ImagePlus />添加图片</button>}
      </div>
      <small>支持多选或在描述框粘贴截图，单张不超过 5 MB。请遮挡密码等敏感信息。</small>
      <div className="fb-row fb-actions"><small>仅你和超级管理员可查看反馈及截图。</small>
        <Button className="btn-primary" icon={<Send />} type="submit" disabled={saving || !description.trim()}>{saving ? '正在提交…' : '提交反馈'}</Button>
      </div>
    </form>
  </Card>;
}

function RecordRow({ entry, manage, toast, refresh }: Props & { entry: Entry; refresh: () => void }) {
  const [status, setStatus] = useState(entry.status);
  const [reply, setReply] = useState(entry.reply);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [showImages, setShowImages] = useState(false);
  async function save() {
    setSaving(true);
    try {
      await http.patch('/api/feedback/' + entry.id, { status, reply });
      toast('success', '处理结果已保存');
      setEditing(false);
      refresh();
    } catch (e) { toast('error', e instanceof Error ? e.message : '保存失败'); }
    finally { setSaving(false); }
  }
  return <article className="card-pad fb-entry">
    <div className="fb-row">
      <b>#{entry.id} {manage && entry.username}</b>
      <small>{new Date(entry.createdAt).toLocaleString('zh-CN')}</small>
      <Badge tone={entry.status === 'resolved' ? 'green' : entry.status === 'processing' ? 'blue' : 'gray'}>{statuses[entry.status]}</Badge>
    </div>
    <p>{entry.description}</p>
    <div className="fb-row">
      {!!entry.imageCount && <Button className="btn-soft btn-sm" onClick={() => setShowImages(!showImages)} aria-expanded={showImages}>
        {showImages ? '收起截图' : '查看截图（' + entry.imageCount + '）'}
      </Button>}
      {manage && <Button className="btn-sm" onClick={() => setEditing(!editing)} disabled={saving}>{editing ? '收起' : '处理反馈'}</Button>}
    </div>
    {showImages && <div className="fb-photos">{Array.from({ length: entry.imageCount }, (_, i) =>
      <Picture key={i} source={'/api/feedback/' + entry.id + '/images/' + i} index={i} />)}</div>}
    {entry.reply && !editing && <div className="fb-reply"><b>管理员回复</b><p>{entry.reply}</p></div>}
    {manage && editing && <div className="fb-form">
      <textarea className="textarea" rows={3} aria-label="管理员回复" placeholder="回复提交人（选填）" maxLength={2000} disabled={saving} value={reply} onChange={e => setReply(e.target.value)} />
      <div className="fb-row">
        <select className="select" aria-label="处理状态" disabled={saving} value={status} onChange={e => setStatus(e.target.value as Status)}>
          {Object.entries(statuses).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select>
        <Button className="btn-primary" disabled={saving} onClick={save}>保存处理结果</Button>
      </div>
    </div>}
  </article>;
}

export function FeedbackPage({ manage, toast }: Props) {
  const [page, setPage] = useState(1);
  const fetchPage = useCallback(() => http.getEnvelope<Entry[]>('/api/feedback', { page, all: manage }), [page, manage]);
  const { data, loading, failed, error, refresh } = useRemoteData(fetchPage, empty, true);
  const total = data.page?.total ?? 0;
  return <div className="fb-page">
    {!manage && <Compose toast={toast} sent={() => page === 1 ? void refresh() : setPage(1)} />}
    <Card>
      <CardHeader title={manage ? '反馈管理' : '我的反馈'} icon={manage ? <Inbox /> : <History />}
        action={<Button className="btn-ghost btn-sm" icon={<RefreshCw />} disabled={loading} onClick={refresh}>刷新</Button>} />
      {loading && !data.data.length ? <Skeleton rows={3} label="正在加载反馈" />
        : failed ? <RequestFailure resource="反馈" error={error} retry={refresh} retryLabel="重新加载" />
        : data.data.length ? data.data.map(entry => <RecordRow key={entry.id} entry={entry} manage={manage} toast={toast} refresh={refresh} />)
        : <EmptyState title="暂无反馈" detail={manage ? '收到的反馈会显示在这里。' : '提交后可在这里查看处理进度和管理员回复。'} />}
      {total > 10 && <Pagination page={page} totalPages={Math.ceil(total / 10)} total={total} pageSize={10} onChange={setPage} />}
    </Card>
  </div>;
}
