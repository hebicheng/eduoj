import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  KeyRound,
  Layers,
  Search,
  Shield,
  ShieldCheck,
  SquarePen,
  Upload,
  UserCog,
  UserPlus,
  UserRound,
  Users,
  GraduationCap,
  UserCheck,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../shared/api';
import { FilterSelect } from '../../shared/components/FilterSelect';
import { SelectMenu } from '../../shared/components/SelectMenu';
import { Badge, Button, Card, ConfirmDialog, Modal } from '../../shared/ui';
import type { Role, User, UserImportItem } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

const ROLE_TABS: Array<{ key: string; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'super', label: '超管' },
  { key: 'admin', label: '管理员' },
  { key: 'teacher', label: '教师' },
  { key: 'user', label: '学生' },
];

const ROLE_LABEL: Record<string, string> = { super: '超级管理员', admin: '管理员', teacher: '教师', user: '学生' };
const ROLE_TONE: Record<string, string> = { super: 'super', admin: 'admin', teacher: 'teacher', user: 'student' };
const ROLE_ICON: Record<string, React.ReactNode> = {
  super: <ShieldCheck />, admin: <Shield />, teacher: <GraduationCap />, user: <UserRound />,
};
const AVATAR_BG: Record<string, string> = {
  super: 'linear-gradient(135deg,#f6c744,#e8920c)',
  admin: 'linear-gradient(135deg,#5a5fe0,#4b4fd6)',
  teacher: 'linear-gradient(135deg,#34a3f5,#2f6feb)',
  user: 'linear-gradient(135deg,#8b95a3,#5a6472)',
};
const STATUS_DOT: Record<string, string> = { active: 'on', pending: 'off', disabled: 'ban', locked: 'ban' };
const STATUS_LABEL: Record<string, string> = { active: '活跃', pending: '未激活', disabled: '已封禁', locked: '已锁定' };

const fmtDate = (iso?: string) => (iso ? iso.slice(0, 10) : '-');

/** 解析 CSV 为导入条目（列：学号,姓名,角色,邮箱,班级,密码；跳过表头/空行） */
function parseImportCsv(text: string): UserImportItem[] {
  const roleMap: Record<string, Role> = {
    学生: 'user', 教师: 'teacher', 管理员: 'admin', 超管: 'super', 超级管理员: 'super',
    user: 'user', teacher: 'teacher', admin: 'admin', super: 'super',
  };
  const items: UserImportItem[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const cols = line.split(/[,，\t]/).map((c) => c.trim());
    if (cols[0] === '学号' || cols[0] === '姓名' || cols[0] === 'studentNo') continue;
    const [studentNo, realName, role, email, className, password] = cols;
    if (!realName) continue;
    items.push({
      realName,
      studentNo: studentNo || undefined,
      role: role ? roleMap[role] : undefined,
      email: email || undefined,
      className: className || undefined,
      password: password || undefined,
    });
  }
  return items;
}

/** 生成 CSV 下载（含 UTF-8 BOM，Excel 可直接打开） */
function downloadCsv(filename: string, header: string[], rows: (string | number | undefined)[][]) {
  const esc = (v: string | number | undefined) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const body = [header.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + body], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

export function SuperUsersPage({ user, toast }: { user: User; toast: ToastFn }) {
  const [users, setUsers] = useState<User[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [input, setInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [roleTab, setRoleTab] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [roleCounts, setRoleCounts] = useState<Record<string, number>>({});
  const [stats, setStats] = useState({ todayNew: 0, pending: 0 });
  const [loading, setLoading] = useState(false);

  const [editing, setEditing] = useState<User | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [createResult, setCreateResult] = useState<UserCreateResult | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importItems, setImportItems] = useState<UserImportItem[]>([]);
  const [importFileName, setImportFileName] = useState('');
  const [importResult, setImportResult] = useState<UserCreateResult[] | null>(null);
  const [resetResult, setResetResult] = useState<{ username: string; password: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async (p: number, r: string, s: string, k: string) => {
    setLoading(true);
    try {
      const res = await api.listUsers({
        keyword: k || undefined,
        role: r === 'all' ? undefined : r,
        status: s === 'all' ? undefined : s,
        pageNo: p,
        pageSize,
      });
      setUsers(res.items);
      setTotal(res.total);
      setRoleCounts(res.roleCounts ?? {});
      setStats(res.stats ?? { todayNew: 0, pending: 0 });
    } catch {
      toast('error', '用户列表加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(1, roleTab, statusFilter, keyword); }, [roleTab, statusFilter, keyword, page, user.id]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const createOne = async (values: { realName: string; studentNo?: string; email?: string; role: Role; className?: string; password?: string }) => {
    try {
      const res = await api.createUser({
        username: values.studentNo || `u${Date.now()}`,
        realName: values.realName,
        studentNo: values.studentNo || undefined,
        email: values.email || undefined,
        role: values.role,
        className: values.className || undefined,
        password: values.password || undefined,
      });
      if (res.password) {
        // 系统随机生成的密码：展示给管理员转告用户
        setCreateResult(res);
      } else {
        toast('success', '账号已创建');
        setAddOpen(false);
      }
      load(1, roleTab, statusFilter, keyword);
    } catch {
      toast('error', '创建失败，用户名可能已存在');
    }
  };

  const pickFile = (file?: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const items = parseImportCsv(String(reader.result ?? ''));
      setImportItems(items);
      setImportFileName(file.name);
      if (items.length === 0) toast('error', '未解析到有效行，请检查模板格式');
    };
    reader.readAsText(file, 'utf-8');
  };

  const doImport = async () => {
    if (importItems.length === 0) return;
    try {
      const created = await api.importUsers({ users: importItems });
      setImportResult(created);
      toast('success', `成功导入 ${created.length} 名用户`);
      load(1, roleTab, statusFilter, keyword);
    } catch {
      toast('error', '导入失败，请检查数据格式');
    }
  };

  const exportCsv = async () => {
    try {
      // 导出当前筛选范围（后端 pageSize 上限 500）
      const res = await api.listUsers({
        keyword: keyword || undefined,
        role: roleTab === 'all' ? undefined : roleTab,
        status: statusFilter === 'all' ? undefined : statusFilter,
        pageNo: 1,
        pageSize: 500,
      });
      downloadCsv(
        `eduoj-users-${new Date().toISOString().slice(0, 10)}.csv`,
        ['用户名', '姓名', '角色', '邮箱', '班级', '院系', '状态'],
        res.items.map((u) => [u.username, u.realName, ROLE_LABEL[u.role] ?? u.role, u.email, u.className, u.department, STATUS_LABEL[u.status] ?? u.status]),
      );
      toast('success', `已导出 ${res.items.length} 条（当前筛选范围）`);
    } catch {
      toast('error', '导出失败');
    }
  };

  const activeCount = roleCounts[roleTab] ?? 0;

  return (
    <div>
      {/* ── 页头：标题 + 统计 + 操作（对齐管理端题库页） ── */}
      <div className="page-head">
        <div className="copy">
          <h2>用户管理</h2>
          <p>共 {roleCounts.all?.toLocaleString() ?? '-'} 名用户 · 今日新增 {stats.todayNew} · 待审核 {stats.pending}</p>
        </div>
        <Button className="btn-ghost btn-sm" icon={<FileSpreadsheet />} onClick={() => setImportOpen(true)}>批量导入</Button>
        <Button className="btn-ghost btn-sm" icon={<Download />} onClick={exportCsv}>导出</Button>
        <Button className="btn-primary btn-sm" icon={<UserPlus />} onClick={() => setAddOpen(true)}>添加用户</Button>
      </div>

      {/* ── KPI 卡片（对齐管理端 metric-grid） ── */}
      <div className="metric-grid">
        <Metric icon={<Users />} label="总用户" value={roleCounts.all ?? 0} />
        <Metric icon={<GraduationCap />} label="教师" value={roleCounts.teacher ?? 0} />
        <Metric icon={<Shield />} label="管理员" value={roleCounts.admin ?? 0} />
        <Metric icon={<UserCheck />} label="今日新增" value={stats.todayNew} />
      </div>

      {/* ── 角色 Tab（对齐管理端 problem-manage-tabs） ── */}
      <div className="toolbar problem-manage-toolbar">
        <div className="tabs problem-manage-tabs">
          {ROLE_TABS.map((tab) => (
            <button key={tab.key} className={roleTab === tab.key ? 'active' : ''}
              onClick={() => { setRoleTab(tab.key); setPage(1); }}>
              {tab.label}
              <span className="cnt">{roleCounts[tab.key] ?? 0}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ── 筛选行：状态 + 搜索 ── */}
      <div className="toolbar problem-manage-toolbar">
        <FilterSelect icon={<Layers />} label="状态" value={statusFilter} onChange={(v) => { setStatusFilter(v); setPage(1); }} options={[
          { value: 'all', label: '全部状态' },
          { value: 'active', label: '活跃' },
          { value: 'pending', label: '待审核' },
          { value: 'disabled', label: '已封禁' },
        ]} />
        <label className="searchbox problem-searchbox">
          <Search />
          <input placeholder="搜索学号、姓名、邮箱" value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { setKeyword(input.trim()); setPage(1); } }} />
        </label>
      </div>

      {/* ── 用户表格（6 列，固定宽度不换行） ── */}
      <Card>
        <table className="table user-table">
          <thead><tr>
            <th style={{ width: 230 }}>用户</th>
            <th style={{ width: 100 }}>角色</th>
            <th style={{ width: 140 }}>所属</th>
            <th style={{ width: 92 }}>状态</th>
            <th style={{ width: 112 }} className="num">注册时间</th>
            <th style={{ width: 84 }}>操作</th>
          </tr></thead>
          <tbody>
            {users.length === 0 ? (
              <tr><td colSpan={6}><span className="muted t-sm" style={{ display: 'block', padding: '18px 0', textAlign: 'center' }}>{loading ? '加载中…' : '没有匹配的用户'}</span></td></tr>
            ) : users.map((target) => (
              <tr key={target.id}>
                <td>
                  <div className="user-cell">
                    <span className="avatar sm" style={{ background: AVATAR_BG[target.role] ?? AVATAR_BG.user }}>
                      {(target.realName || target.username).slice(0, 1)}
                    </span>
                    <span className="meta">
                      <b>{target.realName}</b>
                      <small>{target.studentNo || target.username}</small>
                    </span>
                  </div>
                </td>
                <td><Badge tone={ROLE_TONE[target.role] ?? 'gray'}>{ROLE_ICON[target.role]}{ROLE_LABEL[target.role] ?? target.role}</Badge></td>
                <td style={{ maxWidth: 140 }}><span className="td-ellipsis">{target.className || target.department || '-'}</span></td>
                <td><span className={`status-dot ${STATUS_DOT[target.status] ?? 'off'}`} /><span className="t-sm">{STATUS_LABEL[target.status] ?? target.status}</span></td>
                <td className="num muted tabnum">{fmtDate(target.registeredAt)}</td>
                <td>
                  <div className="row-actions">
                    <Button className="btn-icon btn-sm btn-ghost" icon={<SquarePen />} title="编辑"
                      onClick={() => { setEditing(target); setResetResult(null); }} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {/* ── 分页 ── */}
      <div className="flex items-center justify-between mt-16">
        <span className="muted t-sm">第 {total === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} 条，共 {total.toLocaleString()} 条</span>
        <div className="flex gap-6">
          <Button className="btn btn-sm btn-ghost btn-icon" icon={<ChevronLeft />} disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))} />
          <span className="btn btn-sm btn-primary">{page}</span>
          <Button className="btn btn-sm btn-ghost btn-icon" icon={<ChevronRight />} disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))} />
        </div>
      </div>

      {/* ── 编辑抽屉 ── */}
      <Modal title="编辑用户" open={!!editing} onClose={() => setEditing(null)}>
        {editing ? (
          <EditForm key={editing.id} target={editing} currentUserId={user.id} toast={toast}
            onChanged={(updated) => { setEditing(updated); load(page, roleTab, statusFilter, keyword); }}
            onResetPassword={async () => {
              const res = await api.resetUserPassword(editing.id);
              setResetResult({ username: res.username, password: res.password });
              toast('success', '密码已重置');
            }} />
        ) : null}
        {resetResult ? (
          <div className="import-preview" style={{ marginTop: 14, padding: '10px 12px' }}>
            <div className="t-sm">新密码（仅显示一次，请立即告知用户）：</div>
            <code style={{ fontSize: 15, color: 'var(--brand-ink)' }}>{resetResult.password}</code>
          </div>
        ) : null}
      </Modal>

      {/* ── 添加用户 ── */}
      <Modal title="添加用户" open={addOpen} onClose={() => { setAddOpen(false); setCreateResult(null); }}>
        {createResult ? (
          <div className="flex col gap-12">
            <div className="import-preview" style={{ padding: '14px 16px' }}>
              <div className="t-sm fw6" style={{ marginBottom: 10 }}>账号已创建，初始密码（仅显示一次，请立即告知用户）：</div>
              <div className="flex items-center gap-10" style={{ marginBottom: 10 }}>
                <span className="avatar sm" style={{ background: AVATAR_BG[createResult.user.role] ?? AVATAR_BG.user }}>
                  {(createResult.user.realName || createResult.user.username).slice(0, 1)}
                </span>
                <div>
                  <b className="t-sm">{createResult.user.realName}</b>
                  <div className="muted t-xs">{createResult.user.studentNo || createResult.user.username}</div>
                </div>
              </div>
              <div className="flex items-center gap-8">
                <code style={{ fontSize: 16, color: 'var(--brand-ink)', padding: '7px 12px', background: 'var(--panel-2)', borderRadius: 8 }}>{createResult.password}</code>
                <Button className="btn-ghost btn-sm" icon={<Copy />} onClick={() => { navigator.clipboard?.writeText(createResult.password ?? ''); toast('success', '密码已复制'); }}>
                  复制
                </Button>
              </div>
            </div>
            <Button className="btn-primary btn-block" icon={<Check />} onClick={() => { setAddOpen(false); setCreateResult(null); }}>完成</Button>
          </div>
        ) : (
          <QuickAddForm onSubmit={createOne} submitLabel="创建账号" />
        )}
      </Modal>

      {/* ── 批量导入 ── */}
      <Modal title="批量导入用户" open={importOpen}
        onClose={() => { setImportOpen(false); setImportItems([]); setImportFileName(''); setImportResult(null); }}>
        {importResult ? (
          <div className="flex col gap-12">
            <p className="t-sm muted">导入完成。随机生成的初始密码仅显示一次，请立即转告对应学生/教师。</p>
            <div className="import-preview">
              <table><thead><tr><th>姓名</th><th>用户名</th><th>初始密码</th></tr></thead>
                <tbody>{importResult.map((r, i) => (
                  <tr key={i}>
                    <td>{r.user.realName}</td>
                    <td className="mono">{r.user.username}</td>
                    <td>{r.password ? <code style={{ color: 'var(--brand-ink)' }}>{r.password}</code> : '已设置'}</td>
                  </tr>
                ))}</tbody></table>
            </div>
            <Button className="btn-primary btn-block" icon={<Check />}
              onClick={() => { setImportOpen(false); setImportItems([]); setImportFileName(''); setImportResult(null); }}>
              完成
            </Button>
          </div>
        ) : (
          <>
            <div className="import-zone" onClick={() => fileRef.current?.click()}>
              <Upload />
              <b>点击选择 CSV 文件</b>
              <small>模板：学号 · 姓名 · 角色 · 邮箱 · 班级 · 密码（密码留空则随机生成）</small>
            </div>
            <input ref={fileRef} type="file" accept=".csv,text/csv" style={{ display: 'none' }}
              onChange={(e) => pickFile(e.target.files?.[0])} />
            <Button className="btn-ghost btn-sm mt-8" icon={<Download />}
              onClick={() => downloadCsv('eduoj-import-template.csv', ['学号', '姓名', '角色', '邮箱', '班级', '密码'], [['2026010001', '示例学生', '学生', 'stu@edu.cn', '计算机2601', '']])}>
              下载导入模板
            </Button>
            {importItems.length > 0 ? (
              <>
                <div className="import-preview">
                  <table><thead><tr><th>姓名</th><th>学号</th><th>角色</th><th>邮箱</th><th>班级</th><th>初始密码</th></tr></thead>
                    <tbody>{importItems.map((item, i) => (
                      <tr key={i}><td>{item.realName}</td><td>{item.studentNo || '-'}</td>
                        <td>{item.role ? ROLE_LABEL[item.role] : '学生'}</td>
                        <td>{item.email || '-'}</td><td>{item.className || '-'}</td>
                        <td>{item.password ? '已设置' : '随机'}</td></tr>
                    ))}</tbody></table>
                </div>
                <div className="flex justify-between mt-12" style={{ alignItems: 'center' }}>
                  <span className="muted t-sm">{importFileName}</span>
                  <Button className="btn-primary btn-sm" icon={<Upload />} onClick={doImport}>导入 {importItems.length} 人</Button>
                </div>
              </>
            ) : null}
          </>
        )}
      </Modal>
    </div>
  );
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return <div className="metric"><div className="label">{icon}{label}</div><div className="value">{value.toLocaleString()}</div></div>;
}

/** 快速添加表单（添加用户 Modal 内，项目 form-field 风格） */
function QuickAddForm({ onSubmit, submitLabel }: {
  onSubmit: (values: { realName: string; studentNo?: string; email?: string; role: Role; className?: string; password?: string }) => void;
  submitLabel: string;
}) {
  const [realName, setRealName] = useState('');
  const [studentNo, setStudentNo] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('user');
  const [className, setClassName] = useState('');
  const [password, setPassword] = useState('');

  return (
    <form className="edit-form" onSubmit={(e) => {
      e.preventDefault();
      if (!realName.trim()) return;
      onSubmit({
        realName: realName.trim(),
        studentNo: studentNo.trim() || undefined,
        email: email.trim() || undefined,
        role,
        className: className.trim() || undefined,
        password: password || undefined,
      });
    }}>
      <div className="form-2col">
        <div className="form-field"><label>姓名</label><input className="input" placeholder="真实姓名" value={realName} onChange={(e) => setRealName(e.target.value)} required /></div>
        <div className="form-field"><label>学号/工号</label><input className="input" placeholder="唯一标识" value={studentNo} onChange={(e) => setStudentNo(e.target.value)} /></div>
      </div>
      <div className="form-2col">
        <div className="form-field"><label>邮箱</label><input className="input" type="email" placeholder="campus.edu.cn" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div className="form-field"><label>初始密码</label><input className="input" type="text" placeholder="留空则随机生成" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
      </div>
      <div className="form-2col">
        <div className="form-field">
          <label>角色</label>
          <SelectMenu value={role} onChange={setRole} options={[
            { value: 'user', label: '学生' },
            { value: 'teacher', label: '教师' },
            { value: 'admin', label: '管理员' },
            { value: 'super', label: '超级管理员' },
          ]} />
        </div>
        <div className="form-field"><label>所属班级/院系</label><input className="input" placeholder="如 计算机2301" value={className} onChange={(e) => setClassName(e.target.value)} /></div>
      </div>
      <Button className="btn-primary btn-block" icon={<UserPlus />}>{submitLabel}</Button>
    </form>
  );
}

/** 编辑表单（资料 + 角色 + 禁用 + 重置密码） */
function EditForm({ target, currentUserId, toast, onChanged, onResetPassword }: {
  target: User; currentUserId: string; toast: ToastFn;
  onChanged: (updated: User) => void; onResetPassword: () => Promise<void>;
}) {
  const [realName, setRealName] = useState(target.realName);
  const [email, setEmail] = useState(target.email ?? '');
  const [className, setClassName] = useState(target.className ?? '');
  const [department, setDepartment] = useState(target.department ?? '');
  const [role, setRole] = useState<Role>(target.role);
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmDisable, setConfirmDisable] = useState(false);

  // 超管账号与当前登录账号不可在前端禁用（后端同样有保护）
  const isSuper = target.role === 'super';
  const isSelf = target.id === currentUserId;
  const canToggleDisable = !isSuper && !isSelf;

  const save = async () => {
    setSaving(true);
    try {
      if (realName !== target.realName || email !== (target.email ?? '') || className !== (target.className ?? '') || department !== (target.department ?? '')) {
        onChanged(await api.updateUser(target.id, { realName, email, className, department }));
      }
      if (role !== target.role) {
        onChanged(await api.assignRole(target.id, role));
      }
      toast('success', '已保存');
    } catch {
      toast('error', '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const toggleDisable = async () => {
    try {
      const disabled = target.status !== 'disabled';
      const updated = await api.disableUser(target.id, disabled);
      toast('success', disabled ? '账号已禁用' : '账号已启用');
      setConfirmDisable(false);
      onChanged(updated);
    } catch {
      toast('error', '操作失败');
    }
  };

  const statusLabel = STATUS_LABEL[target.status] ?? target.status;

  return (
    <div className="edit-form">
      {/* 目标用户信息条（紧凑） */}
      <div className="flex items-center gap-10">
        <span className="avatar sm" style={{ background: AVATAR_BG[target.role] ?? AVATAR_BG.user }}>
          {(target.realName || target.username).slice(0, 1)}
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="flex items-center gap-8">
            <b className="t-sm">{target.realName}</b>
            <Badge tone={ROLE_TONE[target.role] ?? 'gray'}>{ROLE_LABEL[target.role] ?? target.role}</Badge>
          </div>
          <div className="muted t-xs" style={{ marginTop: 3 }}>
            {target.studentNo || target.username} · <span className={`status-dot ${STATUS_DOT[target.status] ?? 'off'}`} />{statusLabel}
          </div>
        </div>
      </div>

      {/* 表单（项目 form-field 风格，2 列排布） */}
      <div className="form-2col">
        <div className="form-field"><label>姓名</label><input className="input" value={realName} onChange={(e) => setRealName(e.target.value)} /></div>
        <div className="form-field"><label>班级</label><input className="input" value={className} onChange={(e) => setClassName(e.target.value)} /></div>
      </div>
      <div className="form-2col">
        <div className="form-field"><label>邮箱</label><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div className="form-field"><label>院系</label><input className="input" value={department} onChange={(e) => setDepartment(e.target.value)} /></div>
      </div>
      <div className="form-field">
        <label>角色</label>
        <SelectMenu value={role} onChange={setRole} disabled={isSelf} options={[
          { value: 'user', label: '学生' },
          { value: 'teacher', label: '教师' },
          { value: 'admin', label: '管理员' },
          { value: 'super', label: '超级管理员' },
        ]} />
      </div>

      {/* 操作（edit-form gap 16 分隔；底部留足间距不贴边） */}
      <div className="flex gap-6" style={{ paddingBottom: 10 }}>
        <Button className="btn-primary btn-sm" icon={<UserCog />} disabled={saving} onClick={save}>保存修改</Button>
        <Button className="btn-ghost btn-sm" icon={<KeyRound />} onClick={() => setConfirmReset(true)}>重置密码</Button>
        {canToggleDisable ? (
          <Button className="btn-ghost btn-sm" icon={target.status === 'disabled' ? <ShieldCheck /> : <Users />}
            onClick={() => setConfirmDisable(true)}>
            {target.status === 'disabled' ? '启用账号' : '禁用账号'}
          </Button>
        ) : null}
      </div>

      <ConfirmDialog
        open={confirmReset}
        title="重置密码"
        detail={`将把「${target.realName}」的密码重置为随机值，重置后旧密码立即失效。新密码仅显示一次。`}
        confirmText="确认重置"
        onCancel={() => setConfirmReset(false)}
        onConfirm={async () => { setConfirmReset(false); await onResetPassword(); }}
      />
      <ConfirmDialog
        open={confirmDisable}
        title={target.status === 'disabled' ? '启用账号' : '禁用账号'}
        detail={target.status === 'disabled'
          ? `启用后「${target.realName}」可正常登录。`
          : `禁用后「${target.realName}」将无法登录，历史提交与成绩保留。`}
        danger={target.status !== 'disabled'}
        confirmText={target.status === 'disabled' ? '确认启用' : '确认禁用'}
        onCancel={() => setConfirmDisable(false)}
        onConfirm={toggleDisable}
      />
    </div>
  );
}
