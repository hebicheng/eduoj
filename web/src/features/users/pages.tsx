import {
  BarChart3,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  GraduationCap,
  Info,
  KeyRound,
  MoreHorizontal,
  ScrollText,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  SquarePen,
  Trophy,
  Upload,
  UserCog,
  UserPlus,
  UserRound,
  Users,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../shared/api';
import { Badge, Button, Card, Modal } from '../../shared/ui';
import type { Role, User, UserImportItem } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** 角色 Tab（对齐原型 admin-users.html；无助教，助教为课程域角色） */
const ROLE_TABS: Array<{ key: string; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'super', label: '超级管理员' },
  { key: 'admin', label: '管理员' },
  { key: 'teacher', label: '教师' },
  { key: 'user', label: '学生' },
];

const STATUS_TABS: Array<{ key: string; label: string }> = [
  { key: 'all', label: '全部状态' },
  { key: 'active', label: '活跃' },
  { key: 'pending', label: '待审核' },
  { key: 'disabled', label: '已封禁' },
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
const fmtLastLogin = (iso?: string) => {
  if (!iso) return '从未登录';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const now = new Date();
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (sameDay(d, now)) return `今天 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return `昨天 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return fmtDate(iso);
};

/** 解析 CSV 为导入条目（列：学号,姓名,角色,邮箱,班级；跳过表头/空行） */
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
    const [studentNo, realName, role, email, className] = cols;
    if (!realName) continue;
    items.push({
      realName,
      studentNo: studentNo || undefined,
      role: role ? roleMap[role] : undefined,
      email: email || undefined,
      className: className || undefined,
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
  const [statusTab, setStatusTab] = useState('all');
  const [roleCounts, setRoleCounts] = useState<Record<string, number>>({});
  const [stats, setStats] = useState({ todayNew: 0, pending: 0 });
  const [loading, setLoading] = useState(false);

  const [editing, setEditing] = useState<User | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importItems, setImportItems] = useState<UserImportItem[]>([]);
  const [importFileName, setImportFileName] = useState('');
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

  useEffect(() => { load(1, roleTab, statusTab, keyword); }, [roleTab, statusTab, keyword, page, user.id]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const createOne = async (values: { realName: string; studentNo?: string; email?: string; role: Role; className?: string }) => {
    try {
      await api.createUser({
        username: values.studentNo || `u${Date.now()}`,
        realName: values.realName,
        studentNo: values.studentNo || undefined,
        email: values.email || undefined,
        role: values.role,
        className: values.className || undefined,
      });
      toast('success', '账号已创建');
      setAddOpen(false);
      load(1, roleTab, statusTab, keyword);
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
      toast('success', `成功导入 ${created.length} 名用户`);
      setImportOpen(false); setImportItems([]); setImportFileName('');
      load(1, roleTab, statusTab, keyword);
    } catch {
      toast('error', '导入失败，请检查数据格式');
    }
  };

  const exportCsv = () => {
    downloadCsv(
      `eduoj-users-${new Date().toISOString().slice(0, 10)}.csv`,
      ['用户名', '姓名', '角色', '邮箱', '班级', '院系', '状态'],
      users.map((u) => [u.username, u.realName, ROLE_LABEL[u.role] ?? u.role, u.email, u.className, u.department, STATUS_LABEL[u.status] ?? u.status]),
    );
  };

  return (
    <div>
      <div className="page-head">
        <div className="copy">
          <h2>用户管理</h2>
          <div className="users-kpi">
            <span className="muted">共 <b>{roleCounts.all?.toLocaleString() ?? '-'}</b> 名用户</span>
            <span className="muted">今日新增 <b>{stats.todayNew}</b></span>
            <span className="muted">待审核 <b>{stats.pending}</b></span>
          </div>
        </div>
        <div className="sp" />
        <Button className="btn-ghost btn-sm" icon={<FileSpreadsheet />} onClick={() => setImportOpen(true)}>批量导入</Button>
        <Button className="btn-ghost btn-sm" icon={<Download />} onClick={exportCsv}>导出</Button>
        <Button className="btn-primary btn-sm" icon={<UserPlus />} onClick={() => setAddOpen(true)}>添加用户</Button>
      </div>

      <div className="users-layout">
        {/* ── 左栏：列表 ── */}
        <div>
          <div className="role-tabs">
            {ROLE_TABS.map((tab) => (
              <button key={tab.key} className={`role-tab ${roleTab === tab.key ? 'active' : ''}`}
                onClick={() => { setRoleTab(tab.key); setPage(1); }}>
                {tab.label} <span className="cnt">{roleCounts[tab.key] ?? 0}</span>
              </button>
            ))}
          </div>

          <div className="toolbar" style={{ marginBottom: 12 }}>
            <div className="searchbox" style={{ flex: '1 1 240px' }}>
              <Search />
              <input placeholder="搜索学号、姓名、邮箱" value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { setKeyword(input.trim()); setPage(1); } }} />
            </div>
            <div className="sp" />
            {STATUS_TABS.map((tab) => (
              <button key={tab.key} className={`filter-pill ${statusTab === tab.key ? 'active' : ''}`}
                onClick={() => { setStatusTab(tab.key); setPage(1); }}>{tab.label}</button>
            ))}
          </div>

          <Card>
            <table className="table">
              <thead><tr>
                <th style={{ width: 210 }}>用户</th>
                <th>角色</th>
                <th>所属</th>
                <th>状态</th>
                <th className="num">注册时间</th>
                <th className="num">最后登录</th>
                <th style={{ width: 92 }}>操作</th>
              </tr></thead>
              <tbody>
                {users.length === 0 ? (
                  <tr><td colSpan={7}><span className="muted t-sm" style={{ display: 'block', padding: '18px 0', textAlign: 'center' }}>{loading ? '加载中…' : '没有匹配的用户'}</span></td></tr>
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
                    <td className="muted-2">{target.className || target.department || '-'}</td>
                    <td><span className={`status-dot ${STATUS_DOT[target.status] ?? 'off'}`} /><span className="t-sm">{STATUS_LABEL[target.status] ?? target.status}</span></td>
                    <td className="num muted tabnum">{fmtDate(target.registeredAt)}</td>
                    <td className="num muted tabnum">{fmtLastLogin(target.lastLoginAt)}</td>
                    <td>
                      <div className="row-actions">
                        <Button className="btn-icon btn-sm btn-ghost" icon={<SquarePen />} title="编辑"
                          onClick={() => { setEditing(target); setResetResult(null); }} />
                        <Button className="btn-icon btn-sm btn-ghost" icon={<MoreHorizontal />} title="更多" />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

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
        </div>

        {/* ── 右栏：权限概览 / 快速添加 / 批量导入 ── */}
        <div className="flex col gap-16">
          <div className="card card-pad role-card">
            <div className="sec-h">角色权限概览</div>
            <div className="head">
              <Badge tone={ROLE_TONE[roleTab === 'all' ? 'admin' : roleTab]}>
                {ROLE_ICON[roleTab === 'all' ? 'admin' : roleTab]}{ROLE_LABEL[roleTab === 'all' ? 'admin' : roleTab]}
              </Badge>
              <span className="muted t-sm">{roleTab === 'all' ? roleCounts.all ?? 0 : roleCounts[roleTab] ?? 0} 人</span>
            </div>
            <p className="t-sm muted-2 mb-12">可管理题目、比赛、课程与用户，查看全局学情。不可修改系统配置、不可任命其他管理员。</p>
            <div className="perm-matrix">
              <div className="perm-line"><span className="p"><BookOpen />全局题目管理</span><span className="switch on" /></div>
              <div className="perm-line"><span className="p"><Trophy />创建/管理比赛</span><span className="switch on" /></div>
              <div className="perm-line"><span className="p"><Users />管理教师与学生</span><span className="switch on" /></div>
              <div className="perm-line"><span className="p"><GraduationCap />课程管理</span><span className="switch on" /></div>
              <div className="perm-line"><span className="p"><BarChart3 />全局学情查看</span><span className="switch on" /></div>
              <div className="perm-line"><span className="p"><Settings />系统配置</span><span className="switch" /></div>
              <div className="perm-line"><span className="p"><UserCog />任命管理员</span><span className="switch" /></div>
              <div className="perm-line"><span className="p"><ScrollText />审计日志</span><span className="switch" /></div>
            </div>
            <p className="t-xs muted mt-12"><Info style={{ width: 12, height: 12 }} /> 仅超级管理员可修改角色权限</p>
          </div>

          <div className="card card-pad">
            <div className="sec-h">快速添加</div>
            <QuickAddForm onSubmit={createOne} submitLabel="创建账号" />
          </div>

          <div className="card card-pad">
            <div className="sec-h">批量导入</div>
            <div className="import-zone" onClick={() => fileRef.current?.click()}>
              <Upload />
              <b>点击或拖拽上传 CSV</b>
              <small>模板：学号 · 姓名 · 角色 · 邮箱 · 班级</small>
            </div>
            <Button className="btn-ghost btn-sm btn-block mt-8" icon={<Download />}
              onClick={() => downloadCsv('eduoj-import-template.csv', ['学号', '姓名', '角色', '邮箱', '班级'], [['2026010001', '示例学生', '学生', 'stu@edu.cn', '计算机2601']])}>
              下载导入模板
            </Button>
          </div>
        </div>
      </div>

      {/* ── 编辑抽屉 ── */}
      <Modal title="编辑用户" open={!!editing} onClose={() => setEditing(null)}>
        {editing ? (
          <EditForm key={editing.id} target={editing} toast={toast}
            onChanged={(updated) => { setEditing(updated); load(page, roleTab, statusTab, keyword); }}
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
      <Modal title="添加用户" open={addOpen} onClose={() => setAddOpen(false)}>
        <QuickAddForm onSubmit={createOne} submitLabel="创建账号并发送激活邮件" />
      </Modal>

      {/* ── 批量导入 ── */}
      <Modal title="批量导入用户" open={importOpen}
        onClose={() => { setImportOpen(false); setImportItems([]); setImportFileName(''); }}>
        <div className="import-zone" onClick={() => fileRef.current?.click()}>
          <Upload />
          <b>点击选择 CSV 文件</b>
          <small>模板：学号 · 姓名 · 角色 · 邮箱 · 班级（角色可填 学生/教师/管理员/超管）</small>
        </div>
        <input ref={fileRef} type="file" accept=".csv,text/csv" style={{ display: 'none' }}
          onChange={(e) => pickFile(e.target.files?.[0])} />
        {importItems.length > 0 ? (
          <>
            <div className="import-preview">
              <table><thead><tr><th>姓名</th><th>学号</th><th>角色</th><th>邮箱</th><th>班级</th></tr></thead>
                <tbody>{importItems.map((item, i) => (
                  <tr key={i}><td>{item.realName}</td><td>{item.studentNo || '-'}</td>
                    <td>{item.role ? ROLE_LABEL[item.role] : '学生'}</td>
                    <td>{item.email || '-'}</td><td>{item.className || '-'}</td></tr>
                ))}</tbody></table>
            </div>
            <div className="flex justify-between mt-12" style={{ alignItems: 'center' }}>
              <span className="muted t-sm">{importFileName}</span>
              <Button className="btn-primary btn-sm" icon={<Upload />} onClick={doImport}>导入 {importItems.length} 人</Button>
            </div>
          </>
        ) : null}
      </Modal>
    </div>
  );
}

/** 快速添加表单（右栏卡片内嵌 + 添加用户 Modal 复用；自带提交按钮） */
function QuickAddForm({ onSubmit, submitLabel }: {
  onSubmit: (values: { realName: string; studentNo?: string; email?: string; role: Role; className?: string }) => void;
  submitLabel: string;
}) {
  const [realName, setRealName] = useState('');
  const [studentNo, setStudentNo] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('user');
  const [className, setClassName] = useState('');

  return (
    <form className="add-form" onSubmit={(e) => {
      e.preventDefault();
      if (!realName.trim()) return;
      onSubmit({
        realName: realName.trim(),
        studentNo: studentNo.trim() || undefined,
        email: email.trim() || undefined,
        role,
        className: className.trim() || undefined,
      });
    }}>
      <div className="grid2">
        <div className="field" style={{ margin: 0 }}><label>姓名</label><input className="input" placeholder="真实姓名" value={realName} onChange={(e) => setRealName(e.target.value)} required /></div>
        <div className="field" style={{ margin: 0 }}><label>学号/工号</label><input className="input" placeholder="唯一标识" value={studentNo} onChange={(e) => setStudentNo(e.target.value)} /></div>
      </div>
      <div className="field" style={{ margin: 0 }}><label>邮箱</label><input className="input" type="email" placeholder="campus.edu.cn" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
      <div className="field" style={{ margin: 0 }}><label>角色</label>
        <select className="select" value={role} onChange={(e) => setRole(e.target.value as Role)}>
          <option value="user">学生</option>
          <option value="teacher">教师</option>
          <option value="admin">管理员</option>
          <option value="super">超级管理员</option>
        </select>
      </div>
      <div className="field" style={{ margin: 0 }}><label>所属班级/院系</label><input className="input" placeholder="如 计算机2301" value={className} onChange={(e) => setClassName(e.target.value)} /></div>
      <Button className="btn-primary btn-block" icon={<UserPlus />}>{submitLabel}</Button>
    </form>
  );
}

/** 编辑表单（资料 + 角色 + 禁用 + 重置密码） */
function EditForm({ target, toast, onChanged, onResetPassword }: {
  target: User; toast: ToastFn;
  onChanged: (updated: User) => void; onResetPassword: () => Promise<void>;
}) {
  const [realName, setRealName] = useState(target.realName);
  const [email, setEmail] = useState(target.email ?? '');
  const [className, setClassName] = useState(target.className ?? '');
  const [department, setDepartment] = useState(target.department ?? '');
  const [role, setRole] = useState<Role>(target.role);
  const [saving, setSaving] = useState(false);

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
      onChanged(updated);
    } catch {
      toast('error', '操作失败');
    }
  };

  return (
    <div className="flex col gap-12">
      <div className="user-cell">
        <span className="avatar" style={{ background: AVATAR_BG[target.role] ?? AVATAR_BG.user }}>
          {(target.realName || target.username).slice(0, 1)}
        </span>
        <span className="meta"><b>{target.realName}</b><small>{target.studentNo || target.username}</small></span>
      </div>
      <div className="grid2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div className="field" style={{ margin: 0 }}><label>姓名</label><input className="input" value={realName} onChange={(e) => setRealName(e.target.value)} /></div>
        <div className="field" style={{ margin: 0 }}><label>角色</label>
          <select className="select" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="user">学生</option>
            <option value="teacher">教师</option>
            <option value="admin">管理员</option>
            <option value="super">超级管理员</option>
          </select>
        </div>
      </div>
      <div className="field" style={{ margin: 0 }}><label>邮箱</label><input className="input" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
      <div className="grid2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div className="field" style={{ margin: 0 }}><label>班级</label><input className="input" value={className} onChange={(e) => setClassName(e.target.value)} /></div>
        <div className="field" style={{ margin: 0 }}><label>院系</label><input className="input" value={department} onChange={(e) => setDepartment(e.target.value)} /></div>
      </div>
      <div className="flex gap-6" style={{ paddingTop: 8, borderTop: '1px solid var(--line)' }}>
        <Button className="btn-primary btn-sm" icon={<UserCog />} disabled={saving} onClick={save}>保存修改</Button>
        <Button className="btn-ghost btn-sm" icon={<KeyRound />} onClick={onResetPassword}>重置密码</Button>
        <Button className="btn-ghost btn-sm" icon={target.status === 'disabled' ? <ShieldCheck /> : <Users />}
          onClick={toggleDisable}>
          {target.status === 'disabled' ? '启用账号' : '禁用账号'}
        </Button>
      </div>
    </div>
  );
}
