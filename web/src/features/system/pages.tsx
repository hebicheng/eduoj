import { useListRequest } from '../../shared/hooks/useListRequest';
import { RequestFailure } from '../../shared/components/RequestFailure';
import { Skeleton } from '../../shared/ui/Skeleton';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Eraser,
  Globe,
  ImagePlus,
  Loader2,
  Mail,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ScrollText,
  Server,
  Settings2,
  ShieldAlert,
  Trash2,
  UserCog,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, type UnusedTestcase } from '../../shared/api';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  MarkdownToolbarEditor,
  Modal,
  Pagination,
  Switch,
  TagInput,
} from '../../shared/ui';
import { SelectMenu } from '../../shared/components/SelectMenu';
import { useUpload } from '../../shared/ui/useUpload';
import { useLeaveGuard } from '../../shared/hooks/useLeaveGuard';
import type {
  AccountConfig,
  AuditRecord,
  JudgeConfig,
  JudgeNode,
  JudgeNodesData,
  MailConfig,
  SecurityConfig,
  SiteConfig,
  SystemConfigGroup,
  User,
} from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  return new Date(value).toLocaleString('zh-CN', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

const ACTION_LABEL: Record<string, string> = {
  'system.config.update': '系统配置',
  'system.queue.clear': '清空评测队列',
  'system.rating.reset': '重置 Rating',
  'system.mail.test': '邮件测试',
  'system.judge.test': '评测机测试',
};

/** 设置分区（侧栏导航 + 锚点 id，模块级供 useEffect/render 共用） */
const SECTIONS = [
  { id: 'site', label: '站点设置', icon: Globe },
  { id: 'account', label: '账号与注册', icon: UserCog },
  { id: 'mail', label: '邮件通知', icon: Mail },
  { id: 'judge', label: '评测机状态', icon: Server },
  { id: 'security', label: '安全策略', icon: ShieldAlert },
  { id: 'database', label: '数据库', icon: Database },
  { id: 'integrations', label: '第三方集成', icon: Plug },
  { id: 'audit', label: '审计日志', icon: ScrollText },
];

/** 设置行：左 label+说明，右控件（对齐设计稿 setting-row） */
function Row({ label, desc, children }: { label: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div className="lbl">
        <b>{label}</b>
        {desc ? <small>{desc}</small> : null}
      </div>
      <div className="ctrl">{children}</div>
    </div>
  );
}

/** 开关状态标签：开=绿「已启用」、关=灰「已关闭」（复用项目 badge 体系） */
function SwitchText({ on, onText, offText }: { on: boolean; onText?: string; offText?: string }) {
  return <span className={`badge ${on ? 'ac' : 'gray'}`}>{on ? (onText ?? '已启用') : (offText ?? '已关闭')}</span>;
}

/** 站点 logo / favicon 上传（复用 COS 上传，biz=site-assets） */
function AssetUpload({ label, url, onUploaded, onClear, toast }: {
  label: string; url: string; onUploaded: (u: string) => void; onClear: () => void; toast: ToastFn;
}) {
  const { uploading, upload } = useUpload('site-assets', (msg) => toast('error', msg));
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="asset-upload">
      <div className="asset-preview">
        {url ? <img src={url} alt={label} /> : <span className="asset-placeholder"><ImagePlus size={16} /></span>}
      </div>
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          const u = await upload(f);
          if (u) onUploaded(u);
        }} />
      <div className="asset-acts">
        <Button className="btn-ghost btn-sm" icon={<ImagePlus />} disabled={uploading}
          onClick={() => inputRef.current?.click()}>{uploading ? '上传中' : '上传'}</Button>
        {url ? <Button className="btn-ghost btn-sm" icon={<X />} onClick={onClear}>移除</Button> : null}
      </div>
    </div>
  );
}

export function SuperSystemPage({ user, toast }: { user: User; toast: ToastFn }) {
  const [data, setData] = useState<SystemConfigGroup | null>(null);
  const [saved, setSaved] = useState<SystemConfigGroup | null>(null); // 初始/最近保存快照：dirty 由对比得出，改回原值即置灰
  const [auditLogs, setAuditLogs] = useState<AuditRecord[]>([]);
  const [saving, setSaving] = useState(false);
  const [active, setActive] = useState('site');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [noticeDraft, setNoticeDraft] = useState('');
  const [danger, setDanger] = useState<null | 'queue' | 'rating'>(null);
  const nodes = useListRequest(true);
  const [judge, setJudge] = useState<JudgeNodesData | null>(null);
  const history = useListRequest();
  const [historyPage, setHistoryPage] = useState({ list: [] as AuditRecord[], total: 0, pageNo: 1, pageSize: 10 });
  // 样例精简：未使用样例列表与多选
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [unused, setUnused] = useState<UnusedTestcase[] | null>(null);
  const [cleanupSelected, setCleanupSelected] = useState<Set<string>>(new Set());
  const [cleanupLoading, setCleanupLoading] = useState(false);
  const [cleanupRunning, setCleanupRunning] = useState(false);
  const [cleanupError, setCleanupError] = useState<string | null>(null);

  useEffect(() => {
    api.listUnusedTestcases().then(setUnused).catch(() => setUnused(null));
  }, []);

  const openCleanup = async () => {
    setCleanupOpen(true);
    setCleanupLoading(true);
    setCleanupSelected(new Set());
    setCleanupError(null);
    try { setUnused(await api.listUnusedTestcases()); }
    catch (e) {
      setCleanupError((e as Error).message);
      setUnused([]);
    }
    finally { setCleanupLoading(false); }
  };

  const runCleanup = async () => {
    if (!cleanupSelected.size) return;
    setCleanupRunning(true);
    try {
      const res = await api.cleanupTestcases([...cleanupSelected]);
      toast('success', `已清理 ${res.deleted} 个未使用样例${res.skipped.length ? `，跳过 ${res.skipped.length} 个（刚被绑定）` : ''}`);
      setCleanupOpen(false);
      await openCleanup();
    } catch (e) { toast('error', (e as Error).message); }
    finally { setCleanupRunning(false); }
  };
  const [mailTo, setMailTo] = useState(user.email ?? ''); // 测试收件邮箱：默认当前登录管理员邮箱，可改
  const [mailBusy, setMailBusy] = useState(false);

  const [loadError, setLoadError] = useState<Error | null>(null);
  async function load() {
    setLoadError(null);
    try {
      const d = await api.systemData();
      // 旧后端/mock 未返回 judge 组时兜底（docs/02 §4.4 系统默认 realtime），保证评测配置卡可渲染、保存不丢组
      const config = { ...d.config, judge: d.config.judge ?? { judgeReportModeDefault: 'realtime' as const } };
      setData(structuredClone(config));
      setSaved(structuredClone(config)); // 快照初始值，dirty 以它为准
      setAuditLogs(d.auditLogs ?? []);
    } catch (e) {
      setLoadError(e instanceof Error ? e : new Error());
    }
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  // dirty 由「当前值 vs 初始/最近保存快照」对比得出：改回原值即自动置灰（不再"编辑即脏"）
  const dirty = Boolean(data && saved && JSON.stringify(data) !== JSON.stringify(saved));

  // 未保存离开保护：刷新/关闭拦截 + 浏览器后退/站内 navigate 拦截（编辑态 dirty 时）
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);
  useLeaveGuard(dirty);

  // 评测机状态 15s 轮询
  useEffect(() => {
    let timer: number | undefined;
    const poll = () => nodes.run(() => api.judgeNodes(), setJudge);
    poll();
    timer = window.setInterval(poll, 15000);
    return () => window.clearInterval(timer);
  }, []);

  if (loadError) return <RequestFailure resource="系统配置" error={loadError} retry={load} />;
  if (!data) return <Skeleton layout="form" label="正在加载系统配置" />;

  const updateGroup = <G extends keyof SystemConfigGroup>(group: G, patch: Partial<SystemConfigGroup[G]>) => {
    // 只更新数据，不直接置 dirty：是否脏由与 saved 快照对比决定
    setData((prev) => (prev ? { ...prev, [group]: { ...prev[group], ...patch } } : prev));
  };

  const save = async () => {
    if (!data) return;
    setSaving(true);
    try {
      // 规范化站点地址：去首尾空白与末尾斜杠（输入时保留原值以正常键入 '/'，保存时统一清理）
      const normalized: SystemConfigGroup = {
        ...data,
        site: { ...data.site, siteUrl: data.site.siteUrl.trim().replace(/\/+$/, '') },
      };
      await api.saveSystemConfig(normalized);
      setSaved(structuredClone(normalized)); // 保存值作为新快照，按钮立即置灰
      toast('success', '系统配置已保存');
      // 广播站点信息变更：菜单栏/登录页站名、Logo、favicon 立即生效（无需刷新）
      window.dispatchEvent(new CustomEvent('eduoj:site-changed'));
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : '保存失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  const openHistory = () => {
    setHistoryOpen(true);
    loadHistory(1);
  };

  const loadHistory = (pageNo: number) => {
    history.run(() => api.auditLogs({ action: 'system.config.update', pageNo, pageSize: 10 }), res => {
      setHistoryPage({ list: res.list, total: res.total, pageNo, pageSize: 10 });
    });
  };

  const doDanger = async () => {
    if (!danger) return;
    try {
      if (danger === 'queue') {
        const res = await api.clearJudgeQueue();
        toast('success', `评测队列已清空（丢弃 ${res.cleared} 条待判任务）`);
      } else {
        const res = await api.resetRatings();
        toast('success', `全站 Rating 已重置（影响 ${res.affected} 名用户）`);
      }
      setDanger(null);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : '操作失败');
    }
  };

  const mailTest = async () => {
    if (!mailTo.trim()) { toast('error', '请填写测试收件邮箱'); return; }
    setMailBusy(true);
    try {
      const res = await api.testMail(mailTo.trim());
      if (res.ok) toast('success', res.message);
      else toast('error', res.message);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : '测试邮件发送失败');
    } finally {
      setMailBusy(false);
    }
  };

  const judgeTest = async (node: JudgeNode) => {
    try {
      const res = await api.testJudgeNode(node.id);
      if (res.ok) {
        const version = (res.health?.version as string | undefined) ?? '未知';
        toast('success', `连接正常（${res.latencyMs ?? '?'}ms），版本 ${version}`);
      } else {
        toast('error', `连接失败：${res.message ?? '未知原因'}`);
      }
    } catch (e) {
      toast('error', e instanceof Error ? e.message : '测试失败');
    }
  };

  const nodeOnline = judge?.judgeNodes.find((n) => n.healthy);
  const totalRunning = judge?.judgeNodes.reduce((s, n) => s + (n.running ?? 0), 0) ?? 0;
  const totalQueued = judge?.judgeNodes.reduce((s, n) => s + (n.queued ?? 0), 0) ?? 0;

  return (
      <>
      {cleanupOpen ? (
        <Modal title="样例精简 · 未使用的测试样例" open={cleanupOpen} onClose={() => setCleanupOpen(false)}>
          {cleanupLoading ? (
            <Skeleton layout="table" />
          ) : cleanupError ? (
            <p style={{ color: 'var(--wa)' }}>{cleanupError}</p>
          ) : !unused || unused.length === 0 ? (
            <EmptyState title="当前没有未使用的测试样例" detail="所有测试样例都已绑定题目。" />
          ) : (
            <>
              <p className="muted t-sm mb-12">
                共 {unused.length} 个未绑定样例（含题目已删除的孤儿），
                已选 {cleanupSelected.size} 个 · 可释放约{' '}
                {(unused.filter((u) => cleanupSelected.has(u.id)).reduce((acc, u) => acc + u.totalBytes, 0) / 1024 / 1024).toFixed(2)} MB
              </p>
              <div className="scroll-x" style={{ maxHeight: 360, overflowY: 'auto' }}>
                <table className="table">
                  <thead><tr>
                    <th style={{ width: 40 }}></th>
                    <th>样例 ID</th><th style={{ width: 80 }}>测试点</th><th style={{ width: 90 }}>大小</th>
                    <th style={{ width: 150 }}>上传时间</th><th style={{ width: 110 }}>状态</th>
                  </tr></thead>
                  <tbody>
                    {unused.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <input type="checkbox" checked={cleanupSelected.has(u.id)}
                            onChange={(e) => {
                              const next = new Set(cleanupSelected);
                              if (e.target.checked) next.add(u.id); else next.delete(u.id);
                              setCleanupSelected(next);
                            }} />
                        </td>
                        <td className="mono t-sm">{u.id}</td>
                        <td className="tabnum">{u.caseCount}</td>
                        <td className="tabnum t-sm">{(u.totalBytes / 1024).toFixed(1)} KB</td>
                        <td className="t-sm muted">{u.uploadedAt ? new Date(u.uploadedAt).toLocaleString() : '-'}</td>
                        <td className="t-sm">{u.boundProblemId != null
                          ? <span style={{ color: 'var(--wa)' }}>原绑定题目已删除/换绑</span>
                          : <span className="muted">从未绑定</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between mt-16">
                <button className="btn btn-ghost btn-sm"
                  onClick={() => setCleanupSelected(new Set(unused.map((u) => u.id)))}>全选</button>
                <button className="btn btn-primary btn-sm" disabled={!cleanupSelected.size || cleanupRunning}
                  onClick={runCleanup}>
                  {cleanupRunning ? '清理中…' : `清理选中 ${cleanupSelected.size} 项`}
                </button>
              </div>
            </>
          )}
        </Modal>
      ) : null}
      <div>
      <div className="page-head">
        <div className="copy">
          <h2>系统设置</h2>
          <p>平台级配置 · 修改后点击「保存更改」生效 · 所有变更将记录审计日志</p>
        </div>
        <div className="sp" />
        <Button className="btn-primary btn-sm" icon={saving ? <Loader2 className="spin" /> : <Save />}
          disabled={!dirty || saving} onClick={save}>保存更改</Button>
      </div>

      {/* 顶部 tabs 导航（项目统一风格） */}
      <div className="tabs sys-tabs">
        {SECTIONS.map((s) => (
          <button key={s.id} type="button" className={active === s.id ? 'active' : ''}
            onClick={() => setActive(s.id)}>
            <s.icon size={14} />
            {s.label}
          </button>
        ))}
      </div>

      {/* 设置分区（tab 切换显示） */}
      <div className="sys-sections">
        {active === 'site' && (
          <SiteSection data={data.site} update={(p) => updateGroup('site', p)}
            noticeOpen={noticeOpen} setNoticeOpen={setNoticeOpen} noticeDraft={noticeDraft} setNoticeDraft={setNoticeDraft} toast={toast} />
        )}
        {active === 'account' && <AccountSection data={data.account} update={(p) => updateGroup('account', p)} toast={toast} mailEnabled={data.mail.enabled} />}
        {active === 'mail' && (
          <MailSection data={data.mail} update={(p) => updateGroup('mail', p)} toast={toast}
            mailTo={mailTo} setMailTo={setMailTo} mailBusy={mailBusy} onTest={mailTest} />
        )}
        {active === 'judge' && (
          <>
            {nodes.failed ? <RequestFailure resource="评测机状态" error={nodes.error} retry={nodes.retry} /> :
              <JudgeSection judge={judge} onOpenCleanup={openCleanup} onRefresh={nodes.retry}
                onTest={judgeTest} nodeOnline={nodeOnline} totalRunning={totalRunning} totalQueued={totalQueued} />}
            <CleanupSection onOpenCleanup={openCleanup}
              unusedCount={unused == null ? null : unused.length}
              unusedBytes={unused == null ? 0 : unused.reduce((acc, u) => acc + (u.totalBytes || 0), 0)} />
            <JudgeConfigSection data={data.judge} update={(p) => updateGroup('judge', p)} />
          </>
        )}
        {active === 'security' && <SecuritySection data={data.security} update={(p) => updateGroup('security', p)} onDanger={setDanger} />}
        {active === 'database' && <DatabaseSection />}
        {active === 'integrations' && <IntegrationsSection />}
        {active === 'audit' && <AuditSection auditLogs={auditLogs} onOpenHistory={openHistory} />}
      </div>

      {/* 配置历史 */}
      <Modal title="配置历史" open={historyOpen} onClose={() => setHistoryOpen(false)} wide
        footer={(
          <div className="flex items-center justify-between w-full">
            <span className="muted t-sm">仅展示系统配置变更记录</span>
            {!history.failed && historyPage.total > 0 ? (
              <Pagination page={historyPage.pageNo} totalPages={Math.max(1, Math.ceil(historyPage.total / historyPage.pageSize))}
                total={historyPage.total} pageSize={historyPage.pageSize}
                onChange={(p) => loadHistory(p)} />
            ) : null}
          </div>
        )}>
        {history.failed ? <RequestFailure resource="配置历史" error={history.error} retry={history.retry} /> : history.loading ? <Skeleton layout="table" label="加载中" /> : (
          <table className="table">
            <thead><tr><th>时间</th><th>操作者</th><th>配置项</th><th>变更</th></tr></thead>
            <tbody>
              {historyPage.list.length === 0 ? (
                <tr><td colSpan={4}><EmptyState title="暂无配置变更记录" icon={<ScrollText />} /></td></tr>
              ) : historyPage.list.map((log) => (
                <tr key={log.id}>
                  <td className="mono tabnum t-sm">{formatDate(log.createdAt)}</td>
                  <td><Badge tone="brand">{log.actorRole ?? '系统'}</Badge></td>
                  <td className="mono t-sm">{log.objectId ?? '—'}</td>
                  <td className="t-sm">{changeText(log)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Modal>

      {/* 维护公告编辑 */}
      <Modal title="维护公告" open={noticeOpen} onClose={() => setNoticeOpen(false)} wide
        footer={(
          <>
            <Button className="btn-ghost" onClick={() => setNoticeOpen(false)}>取消</Button>
            <Button className="btn-primary" icon={<Save />}
              onClick={() => { updateGroup('site', { maintenanceNotice: noticeDraft }); setNoticeOpen(false); toast('success', '维护公告已更新，记得保存更改'); }}>
              确定
            </Button>
          </>
        )}>
        <p className="muted t-sm mb-12">维护模式下展示给学生的公告，支持 Markdown 格式。</p>
        <MarkdownToolbarEditor value={noticeDraft} onChange={setNoticeDraft} height={220} placeholder="系统升级中，预计 2 小时恢复…" toast={toast} />
      </Modal>

      {/* 危险操作确认 */}
      <ConfirmDialog
        open={danger !== null}
        title={danger === 'queue' ? '清空评测队列' : '重置全站 Rating'}
        danger
        confirmText={danger === 'queue' ? '确认清空' : '确认重置'}
        detail={danger === 'queue'
          ? '将丢弃所有待判任务（已运行中的任务不受影响）。此操作不可逆，确定继续吗？'
          : '所有用户 Rating 将回归初始值 1500，历史比赛记录保留。此操作不可逆，确定继续吗？'}
        onCancel={() => setDanger(null)}
        onConfirm={doDanger}
      />
      </div>
      </>
  );
}

function changeText(log: AuditRecord): string {
  const c = log.detail?.change as { before?: unknown; after?: unknown } | undefined;
  if (!c) return log.objectId ?? '—';
  const brief = (v: unknown) => {
    if (typeof v === 'string' && v.length > 24) return v.slice(0, 24) + '…';
    if (Array.isArray(v)) return `[${v.length} 项]`;
    return String(v ?? '空');
  };
  return `${brief(c.before)} → ${brief(c.after)}`;
}

// ── 站点设置 ──

function SiteSection({ data, update, noticeOpen, setNoticeOpen, noticeDraft, setNoticeDraft, toast }: {
  data: SiteConfig;
  update: (p: Partial<SiteConfig>) => void;
  noticeOpen: boolean; setNoticeOpen: (v: boolean) => void;
  noticeDraft: string; setNoticeDraft: (v: string) => void;
  toast: ToastFn;
}) {
  return (
    <div id="site" className="setting-anchor">
      <Card className="card-pad setting-section">
      <SectionHead icon={<Globe size={16} />} title="站点设置" sub="平台基础信息" />
      <Row label="站点名称" desc="显示在浏览器标签、登录页与邮件中">
        <input className="input" value={data.siteName} onChange={(e) => update({ siteName: e.target.value })} />
      </Row>
      <Row label="站点副标题" desc="品牌标语">
        <input className="input" value={data.subtitle} onChange={(e) => update({ subtitle: e.target.value })} />
      </Row>
      <Row label="站点访问地址" desc="用于生成邮件链接（重置密码 / 激活 / 分享）等对外地址，需以 http(s):// 开头">
        <input className="input" placeholder="https://oj.campus.edu.cn" value={data.siteUrl}
          onChange={(e) => update({ siteUrl: e.target.value })} />
      </Row>
      <Row label="站点 Logo" desc="显示在登录页与邮件中">
        <AssetUpload label="Logo" url={data.logoUrl}
          onUploaded={(u) => { update({ logoUrl: u }); toast('success', 'Logo 已上传，记得保存更改'); }}
          onClear={() => update({ logoUrl: '' })}
          toast={toast} />
      </Row>
      <Row label="网站图标（Favicon）" desc="显示在浏览器标签页，支持 PNG / SVG，保存后即时生效">
        <AssetUpload label="Favicon" url={data.faviconUrl}
          onUploaded={(u) => { update({ faviconUrl: u }); toast('success', 'Favicon 已上传，保存后即时生效'); }}
          onClear={() => update({ faviconUrl: '' })}
          toast={toast} />
      </Row>
      <Row label="维护模式" desc="开启后仅管理员可登录，学生看到维护公告">
        <div className="flex items-center gap-10"><SwitchText on={data.maintenance} /><Switch checked={data.maintenance} onChange={(v) => update({ maintenance: v })} /></div>
      </Row>
      <Row label="维护公告" desc="维护模式下展示给学生，点击用编辑器维护（Markdown）">
        <div className="flex items-center gap-10">
          <span className="t-sm muted notice-summary">{data.maintenanceNotice ? (data.maintenanceNotice.length > 30 ? data.maintenanceNotice.slice(0, 30) + '…' : data.maintenanceNotice) : '未设置'}</span>
          <Button className="btn-ghost btn-sm" icon={<Plus />}
            onClick={() => { setNoticeDraft(data.maintenanceNotice); setNoticeOpen(true); }}>编辑</Button>
        </div>
      </Row>
      <Row label="备案号" desc="ICP 备案号，显示在登录页页脚">
        <input className="input" placeholder="粤ICP备XXXXXXXX号" value={data.icp} onChange={(e) => update({ icp: e.target.value })} />
      </Row>
      <Row label="版权信息" desc="页脚版权声明">
        <input className="input" value={data.copyright} onChange={(e) => update({ copyright: e.target.value })} />
      </Row>
      </Card>
    </div>
  );
}

// ── 账号与注册 ──

function AccountSection({ data, update, toast, mailEnabled }: {
  data: AccountConfig; update: (p: Partial<AccountConfig>) => void; toast: ToastFn; mailEnabled: boolean;
}) {
  return (
    <div id="account" className="setting-anchor">
      <Card className="card-pad setting-section">
      <SectionHead icon={<UserCog size={16} />} title="账号与注册" sub="用户准入策略" />
      <Row label="开放注册" desc="关闭后仅管理员可创建账号（注册端点接入中，开关先落库）">
        <div className="flex items-center gap-10"><SwitchText on={data.openRegister} /><Switch checked={data.openRegister} onChange={(v) => update({ openRegister: v })} /></div>
      </Row>
      <Row label="注册邮箱域名白名单" desc="仅允许这些后缀的邮箱注册。支持精确域名与 *. 前缀子域通配（如 *.campus.edu.cn），留空 = 不限制">
        <div className="w-full">
          <TagInput value={data.registerDomainWhitelist}
            onChange={(tags) => update({ registerDomainWhitelist: tags })} placeholder="输入域名后回车，如 campus.edu.cn" tone="ac" />
        </div>
      </Row>
      <Row label="默认注册角色" desc="开放注册的新用户默认角色">
        <SelectMenu<AccountConfig['defaultRole']>
          value={data.defaultRole}
          options={[
            { value: 'USER', label: '学生' },
            { value: 'TEACHER', label: '教师' },
          ]}
          onChange={(v) => update({ defaultRole: v })}
        />
      </Row>
      <Row label="注册需邮箱激活" desc={mailEnabled ? '开放注册的新用户需通过邮件激活后才能登录' : '邮件服务未开启，激活邮件不会发送；管理员需手动协助用户激活'}>
        <div className="flex items-center gap-10">
          {!mailEnabled && data.requireEmailActivation && <span className="badge wrn tle">邮件未开，需手动激活</span>}
          <SwitchText on={data.requireEmailActivation} />
          <Switch checked={data.requireEmailActivation} onChange={(v) => update({ requireEmailActivation: v })} />
        </div>
      </Row>
      <Row label="单账号最大活跃会话" desc="超出后最早的会话将被踢出；0 表示不限制">
        <div className="flex items-center gap-10">
          <input className="input input-num" type="number" min={0} max={20} value={data.maxSessions}
            onChange={(e) => update({ maxSessions: Math.max(0, Number(e.target.value) || 0) })} />
          <span className="t-sm muted">台设备</span>
        </div>
      </Row>
      <Row label="允许 SSO 登录" desc="校园统一身份认证（CAS / OAuth2），接入开发中">
        <div className="flex items-center gap-10">
          <span className="badge tle">待接入</span>
          <Switch checked={data.ssoEnabled} onChange={() => toast('info', 'SSO 接入开发中，敬请期待')} />
        </div>
      </Row>
      </Card>
    </div>
  );
}

// ── 邮件通知 ──

function MailSection({ data, update, toast, mailTo, setMailTo, mailBusy, onTest }: {
  data: MailConfig;
  update: (p: Partial<MailConfig>) => void;
  toast: ToastFn;
  mailTo: string; setMailTo: (v: string) => void; mailBusy: boolean; onTest: () => void;
}) {
  return (
    <div id="mail" className="setting-anchor">
      <Card className="card-pad setting-section">
      <SectionHead icon={<Mail size={16} />} title="邮件通知" sub="SMTP 发信配置" />
      <Row label="启用邮件服务" desc="关闭后忘记密码 / 激活等邮件将无法发送">
        <div className="flex items-center gap-10"><SwitchText on={data.enabled} /><Switch checked={data.enabled} onChange={(v) => update({ enabled: v })} /></div>
      </Row>
      <Row label="SMTP 服务器" desc="邮件服务器地址，如 smtp.exmail.qq.com">
        <input className="input" placeholder="smtp.exmail.qq.com" value={data.host} onChange={(e) => update({ host: e.target.value })} />
      </Row>
      <Row label="端口" desc="465（SSL/TLS）、587（STARTTLS）、25（明文）">
        <div className="flex items-center gap-10" style={{ flex: 1, minWidth: 0 }}>
          <input className="input input-num" type="number" min={1} max={65535} value={data.port}
            onChange={(e) => update({ port: Number(e.target.value) || 465 })} />
          <SelectMenu<MailConfig['encryption']>
            value={data.encryption}
            options={[
              { value: 'TLS', label: 'SSL / TLS' },
              { value: 'STARTTLS', label: 'STARTTLS' },
              { value: 'NONE', label: '无加密' },
            ]}
            onChange={(v) => update({ encryption: v })}
          />
        </div>
      </Row>
      <Row label="发件邮箱" desc="发送邮件的邮箱地址">
        <input className="input" placeholder="no-reply@campus.edu.cn" value={data.username} onChange={(e) => update({ username: e.target.value })} />
      </Row>
      <Row label="授权码" desc="邮箱的 SMTP 授权码（非登录密码）。已配置时留空表示不修改">
        <input className="input" type="password" autoComplete="new-password"
          placeholder={data.hasPassword ? '已配置，留空保持不变' : '请输入邮箱授权码'}
          value={data.password} onChange={(e) => update({ password: e.target.value })} />
      </Row>
      <Row label="发件人名称" desc="收件人看到的发件人名字，默认使用发件邮箱">
        <input className="input" placeholder="EduOJ 平台" value={data.fromName} onChange={(e) => update({ fromName: e.target.value })} />
      </Row>
      <Row label="连接超时" desc="SMTP 连接与发送超时时间（秒）">
        <div className="flex items-center gap-10">
          <input className="input input-num" type="number" min={1} max={120} value={data.timeoutSeconds}
            onChange={(e) => update({ timeoutSeconds: Math.max(1, Number(e.target.value) || 10) })} />
          <span className="t-sm muted">秒</span>
        </div>
      </Row>
      <Row label="发送测试邮件" desc="用当前配置向指定邮箱发送一封测试邮件（正文含站点地址链接，可一并验证 siteUrl 配置）">
        <div className="flex items-center gap-10 mail-test-row">
          <input className="input" placeholder="收件邮箱" value={mailTo} onChange={(e) => setMailTo(e.target.value)} />
          <Button className="btn-ghost btn-sm" icon={mailBusy ? <Loader2 className="spin" /> : <Mail />}
            disabled={mailBusy} onClick={onTest}>{mailBusy ? '发送中' : '发送测试邮件'}</Button>
        </div>
      </Row>
      </Card>
    </div>
  );
}

// ── 评测机状态 ──

function JudgeSection({ judge, onRefresh, onTest, onOpenCleanup, nodeOnline, totalRunning, totalQueued }: {
  judge: JudgeNodesData | null;
  onRefresh: () => void;
  onTest: (n: JudgeNode) => void;
  onOpenCleanup: () => void;
  nodeOnline: JudgeNode | undefined;
  totalRunning: number;
  totalQueued: number;
}) {
  const metrics = [
    { label: '在线节点', value: nodeOnline ? 1 : 0, color: nodeOnline ? 'var(--ac-ink)' : 'var(--tle-ink)' },
    { label: '运行中任务', value: totalRunning, color: undefined as string | undefined },
    { label: '排队任务', value: totalQueued, color: undefined as string | undefined },
    { label: '待判提交', value: judge?.pendingSubmissions ?? 0, color: undefined as string | undefined },
  ];
  return (
    <div id="judge" className="setting-anchor">
      <Card className="card-pad setting-section">
      <SectionHead icon={<Server size={16} />} title="评测机状态" sub="判题服务健康与负载 · 每 15 秒自动刷新"
        action={<Button className="btn-ghost btn-sm" icon={<RefreshCw />} onClick={onRefresh}>刷新</Button>} />
      {!judge ? (
        <Skeleton layout="table" label="正在获取评测机状态" />
      ) : (
        <>
          <div className="metric-grid mt-12">
            {metrics.map((m) => (
              <div className="metric" key={m.label}>
                <div className="label">{m.label}</div>
                <div className="value" style={m.color ? { color: m.color } : undefined}>{m.value}</div>
              </div>
            ))}
          </div>

          <div className="judge-nodes mt-16">
            {judge.judgeNodes.length === 0 ? (
              <EmptyState title="暂无节点数据" detail="健康轮询尚未写入判题节点。" icon={<Server />} />
            ) : judge.judgeNodes.map((node) => (
              <div className="judge-node" key={node.id}>
                <div className="judge-node-hd">
                  <div className="judge-node-name">
                    <b>{node.name}</b>
                    <Badge tone={node.healthy ? 'ac' : 'tle'}>{node.healthy ? '在线' : '离线'}</Badge>
                    <span className="t-sm muted mono">{node.endpoint}</span>
                  </div>
                  <Button className="btn-ghost btn-sm" icon={<RefreshCw />} onClick={() => onTest(node)}>测试连接</Button>
                </div>
                <div className="judge-node-meta">
                  <span>运行中 <b>{node.running ?? 0}</b></span>
                  <span>排队 <b>{node.queued ?? 0}</b></span>
                  <span>并发上限 <b>{node.concurrency ?? '—'}</b></span>
                  <span>版本 <b>{node.version || '—'}</b></span>
                  <span>运行时长 <b>{fmtUptime(node.uptime)}</b></span>
                  <span>最近心跳 <b>{node.lastHealthyAt ? formatDate(new Date(node.lastHealthyAt).toISOString()) : '—'}</b></span>
                </div>
              </div>
            ))}
          </div>

          <div className="queue-panel mt-16">
            <b className="t-sm">消息队列深度</b>
            <div className="flex gap-10 mt-12">
              <QueueStat label="提交队列" depth={judge.queueStats.submitDepth} />
              <QueueStat label="运行队列" depth={judge.queueStats.runDepth} />
              <QueueStat label="死信队列" depth={judge.queueStats.dlqDepth} warn={judge.queueStats.dlqDepth > 0} />
            </div>
            <p className="t-sm muted mt-12">队列深度为 0 表示无积压；死信队列有积压说明有判题消息处理失败，建议检查判题服务。</p>
          </div>
        </>
      )}
      </Card>
    </div>
  );
}


// ── 样例精简 ──

function CleanupSection({ onOpenCleanup, unusedCount, unusedBytes }: { onOpenCleanup: () => void; unusedCount: number | null; unusedBytes: number }) {
  return (
    <div className="setting-anchor">
      <Card className="card-pad setting-section">
        <SectionHead icon={<Eraser size={16} />} title="样例精简" sub="清理未被任何题目引用的测试样例 · 仅超管" />
        <p className="t-sm muted mt-12">
          以题目侧引用关系为唯一标准：只要没有题目绑定该样例，它就会出现在这里。上传、换绑或删除题目后产生的残留数据都会被扫出。点击下方按钮查看当前所有未被任何题目绑定的测试样例，
          确认后可一键清理并同步删除判题机上的副本。
        </p>
        <Row label="未使用样例" desc={unusedCount == null ? '点击「查看并清理」加载' : `当前 ${unusedCount} 个 · 约 ${(unusedBytes / 1024 / 1024).toFixed(2)} MB`}>
          <button className="btn btn-primary btn-sm" onClick={onOpenCleanup}><Eraser size={14} />查看并清理</button>
        </Row>
      </Card>
    </div>
  );
}

// ── 评测配置（docs/02 §4.4 系统默认层） ──

function JudgeConfigSection({ data, update }: { data: JudgeConfig; update: (p: Partial<JudgeConfig>) => void }) {
  return (
    <div id="judge-config" className="setting-anchor">
      <Card className="card-pad setting-section">
        <SectionHead icon={<Settings2 size={16} />} title="评测配置" sub="系统级判题默认值 · 题目判题返回模式为「跟随」且活动未配置时生效" />
        <Row label="默认判题返回粒度" desc="realtime=每个测试点评完立即推送；batch=全部评完一次性返回完整结果">
          <div className="segmented">
            <button type="button" className={data.judgeReportModeDefault === 'realtime' ? 'active' : ''}
              onClick={() => update({ judgeReportModeDefault: 'realtime' })}>实时逐点</button>
            <button type="button" className={data.judgeReportModeDefault === 'batch' ? 'active' : ''}
              onClick={() => update({ judgeReportModeDefault: 'batch' })}>全部评完一次性</button>
          </div>
        </Row>
      </Card>
    </div>
  );
}

function QueueStat({ label, depth, warn }: { label: string; depth: number; warn?: boolean }) {
  return (
    <div className={`queue-stat ${warn ? 'warn' : ''}`}>
      <span className="t-sm muted">{label}</span>
      <b className="mono">{depth < 0 ? '—' : depth}</b>
    </div>
  );
}

function fmtUptime(seconds?: number): string {
  if (seconds == null || seconds < 0) return '—';
  if (seconds < 60) return `${seconds} 秒`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时`;
  return `${Math.floor(seconds / 86400)} 天`;
}

// ── 安全策略 ──

function SecuritySection({ data, update, onDanger }: {
  data: SecurityConfig;
  update: (p: Partial<SecurityConfig>) => void;
  onDanger: (v: 'queue' | 'rating') => void;
}) {
  return (
    <div id="security" className="setting-anchor">
      <Card className="card-pad setting-section">
      <SectionHead icon={<ShieldAlert size={16} />} title="安全策略" sub="防护与风控" />
      <Row label="提交频率限制" desc="固定窗口限流（每分钟 N 次），超限后进入指数退避冷却">
        <div className="flex items-center gap-10"><SwitchText on={data.submitLimitEnabled} /><Switch checked={data.submitLimitEnabled} onChange={(v) => update({ submitLimitEnabled: v })} /></div>
      </Row>
      <Row label="提交频率阈值" desc="每分钟最大提交次数">
        <div className="flex items-center gap-10">
          <input className="input input-num" type="number" min={1} max={600} value={data.submitLimitPerMinute}
            onChange={(e) => update({ submitLimitPerMinute: Math.max(1, Number(e.target.value) || 30) })} />
          <span className="t-sm muted">次/分钟</span>
        </div>
      </Row>
      <Row label="退避冷却" desc={`超限后等待 base×2ⁿ 秒再放行，上限 ${data.cooldownMaxSeconds} 秒（如 ${data.cooldownBaseSeconds}s → ${data.cooldownBaseSeconds * 2}s → ${data.cooldownBaseSeconds * 4}s…）`}>
        <div className="flex items-center gap-10">
          <input className="input input-num" type="number" min={1} max={120} value={data.cooldownBaseSeconds}
            onChange={(e) => update({ cooldownBaseSeconds: Math.max(1, Number(e.target.value) || 15) })} />
          <span className="t-sm muted">秒起</span>
          <span className="t-sm muted">·</span>
          <input className="input input-num" type="number" min={1} max={3600} value={data.cooldownMaxSeconds}
            onChange={(e) => update({ cooldownMaxSeconds: Math.max(1, Number(e.target.value) || 300) })} />
          <span className="t-sm muted">秒封顶</span>
        </div>
      </Row>
      <Row label="登录失败锁定" desc="连续失败达到阈值后临时锁定账号">
        <div className="flex items-center gap-10"><SwitchText on={data.loginFailLockEnabled} /><Switch checked={data.loginFailLockEnabled} onChange={(v) => update({ loginFailLockEnabled: v })} /></div>
      </Row>
      <Row label="锁定阈值" desc="连续失败次数与锁定分钟数">
        <div className="flex items-center gap-10">
          <input className="input input-num" type="number" min={1} max={50} value={data.loginFailThreshold}
            onChange={(e) => update({ loginFailThreshold: Math.max(1, Number(e.target.value) || 5) })} />
          <span className="t-sm muted">次</span>
          <span className="t-sm muted">·</span>
          <input className="input input-num" type="number" min={1} max={1440} value={data.loginFailLockMinutes}
            onChange={(e) => update({ loginFailLockMinutes: Math.max(1, Number(e.target.value) || 15) })} />
          <span className="t-sm muted">分钟</span>
        </div>
      </Row>
      <Row label="密码最小强度" desc="新用户注册与重置密码时校验">
        <SelectMenu<SecurityConfig['passwordMinStrength']>
          value={data.passwordMinStrength}
          options={[
            { value: 'medium', label: '中', description: '8 位 + 字母数字' },
            { value: 'strong', label: '高', description: '12 位 + 大小写 + 符号' },
          ]}
          onChange={(v) => update({ passwordMinStrength: v })}
        />
      </Row>

      {/* 危险操作区 */}
      <div className="danger-zone mt-16">
        <div className="dz-h"><AlertTriangle size={16} />危险操作区</div>
        <p className="t-sm" style={{ color: 'var(--wa-ink)', marginBottom: 4 }}>以下操作影响重大，需二次确认并记录审计日志。</p>
        <div className="dz-item">
          <div className="t"><b>清空评测队列</b><small>将丢弃所有待判任务，已运行中的任务不受影响</small></div>
          <div className="sp" />
          <Button className="btn-sm btn-ghost" icon={<Trash2 />} style={{ borderColor: 'var(--wa)', color: 'var(--wa-ink)' }}
            onClick={() => onDanger('queue')}>清空</Button>
        </div>
        <div className="dz-item">
          <div className="t"><b>重置全站 Rating</b><small>所有用户 Rating 回归初始值 1500，历史比赛记录保留</small></div>
          <div className="sp" />
          <Button className="btn-sm btn-ghost" icon={<RotateCcw />} style={{ borderColor: 'var(--wa)', color: 'var(--wa-ink)' }}
            onClick={() => onDanger('rating')}>重置</Button>
        </div>
      </div>
      </Card>
    </div>
  );
}

// ── 数据库（本期占位，备份管理由运维负责） ──

function DatabaseSection() {
  return (
    <div id="database" className="setting-anchor">
      <Card className="card-pad setting-section">
      <SectionHead icon={<Database size={16} />} title="数据库" sub="备份与恢复" />
      <div className="db-note">
        <CheckCircle2 size={18} style={{ color: 'var(--ac)' }} />
        <div>
          <b>备份由运维定时任务负责</b>
          <p className="muted t-sm">数据每日自动备份至对象存储并保留 30 天，Web 端备份管理功能规划中。如需立即备份请联系运维。</p>
        </div>
      </div>
      </Card>
    </div>
  );
}

// ── 第三方集成 ──

function IntegrationsSection() {
  return (
    <div id="integrations" className="setting-anchor">
      <Card className="card-pad setting-section">
      <SectionHead icon={<Plug size={16} />} title="第三方集成" sub="外部服务接入" />
      <div className="db-note">
        <Plug size={18} style={{ color: 'var(--ink-3)' }} />
        <div>
          <b>暂无已接入的第三方服务</b>
          <p className="muted t-sm">校园统一身份认证（SSO，CAS / OAuth2）为规划中的集成项，接入后可在「账号与注册」中启用。</p>
        </div>
      </div>
      </Card>
    </div>
  );
}

// ── 审计日志 ──

function AuditSection({ auditLogs, onOpenHistory }: {
  auditLogs: AuditRecord[];
  onOpenHistory: () => void;
}) {
  return (
    <div id="audit" className="setting-anchor">
      <Card className="setting-section">
      <CardHeader title="最近审计日志" icon={<ScrollText style={{ color: 'var(--brand)' }} />}
        action={<Button className="btn-ghost btn-sm" onClick={onOpenHistory}>配置历史</Button>} />
      <table className="table">
        <thead><tr><th>时间</th><th>操作者</th><th>操作</th><th>对象</th></tr></thead>
        <tbody>
          {auditLogs.length === 0 ? (
            <tr><td colSpan={4}><EmptyState title="暂无审计记录" icon={<ScrollText />} /></td></tr>
          ) : auditLogs.map((log) => (
            <tr key={log.id}>
              <td className="mono tabnum t-sm">{formatDate(log.createdAt)}</td>
              <td><Badge tone="brand">{log.actorRole ?? '系统'}</Badge></td>
              <td><Badge tone="ac">{ACTION_LABEL[log.action] ?? log.action}</Badge></td>
              <td className="t-sm">{log.objectId ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </Card>
    </div>
  );
}

function SectionHead({ icon, title, sub, action }: { icon: React.ReactNode; title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="section-head">
      <span className="section-head-ico">{icon}</span>
      <div><b>{title}</b>{sub ? <small>{sub}</small> : null}</div>
      <div className="sp" />
      {action}
    </div>
  );
}
