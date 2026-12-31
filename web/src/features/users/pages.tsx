import { actionError } from '../../shared/api/http';
import { useListRequest } from '../../shared/hooks/useListRequest';
import { ListPlaceholder } from '../../shared/components/ListPlaceholder';
import { AppLink } from '../../shared/ui/AppLink';
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  KeyRound,
  Layers,
  Shield,
  ShieldCheck,
  Pencil,
  Upload,
  UserPlus,
  UserRound,
  Save,
  Users,
  GraduationCap,
  UserCheck,
  SearchX,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../shared/api';
import { profileHref } from '../../shared/lib/router';
import { displayName } from '../../shared/lib/userIdentity';
import { FilterSelect } from '../../shared/components/FilterSelect';
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, Modal, Pagination, SearchBox } from '../../shared/ui';
import type { Role, User, UserImportItem } from '../../shared/types';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

/** CSV 批量导入结果 */
interface ImportResult {
  success: Array<{ username: string; realName?: string }>;
  failures: Array<{ line: number; name?: string; reason: string }>;
}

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
const STATUS_DOT: Record<string, string> = { active: 'on', pending: 'off', inactive: 'off', disabled: 'ban', locked: 'ban' };
const STATUS_LABEL: Record<string, string> = { active: '活跃', pending: '待审核', inactive: '未激活', disabled: '已封禁', locked: '已锁定' };

const ROLE_OPTIONS: Array<{ value: Role; label: string }> = [
  { value: 'user', label: '学生' },
  { value: 'teacher', label: '教师' },
  { value: 'admin', label: '管理员' },
  { value: 'super', label: '超级管理员' },
];

/**
 * 角色多选（有序 chips，符合项目 segmented 风格）：
 * - 主角色 = 第一个勾选（仅用于展示/登录落地页，权限取并集）；
 * - 勾超管 → 折叠为仅超管，且教师/管理员/学生均不可再选（超管独立，其余必禁用）；
 * - 勾任一管理角色 → 自动取消学生（学生是公共基础，冗余）。
 */
function RoleMultiSelect({ value, onChange }: { value: Role[]; onChange: (roles: Role[]) => void }) {
  const hasStaff = value.some((v) => v !== 'user');
  const superSelected = value.includes('super');
  const toggle = (r: Role) => {
    if (r === 'super') {
      onChange(superSelected ? ['user'] : ['super']);
      return;
    }
    if (superSelected) return; // 已选超管：教师/管理员/学生均不可选
    if (r === 'user') {
      if (hasStaff) return;
      onChange(value.includes('user') ? [] : ['user']);
      return;
    }
    const next = value.includes(r)
      ? value.filter((v) => v !== r)
      : [...value.filter((v) => v !== 'user'), r];
    onChange(next.length ? next : ['user']);
  };
  return (
    <div className="segmented role-multi-select">
      {ROLE_OPTIONS.map((opt) => {
        const active = value.includes(opt.value);
        const disabled = opt.value !== 'super' && (superSelected || (opt.value === 'user' && hasStaff));
        return (
          <button
            key={opt.value}
            type="button"
            className={active ? 'active' : ''}
            disabled={disabled}
            onClick={() => toggle(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

const pad2 = (n: number) => String(n).padStart(2, '0');
/** 时间戳转浏览器本地时区显示（后端返回 UTC ISO，不能原样截取） */
const fmtDate = (iso?: string) => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};
const fmtDateTime = (iso?: string) => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

/** 表头列名 → 内部字段名（大小写别名兼容，旧「学号/工号」等写法） */
const IMPORT_COL_ALIAS: Record<string, string> = {
  用户名: 'username', username: 'username',
  密码: 'password', password: 'password',
  邮箱: 'email', email: 'email',
  学号: 'studentNo', studentNo: 'studentNo', '学号/工号': 'studentNo',
  姓名: 'realName', realName: 'realName',
  班级: 'className', className: 'className', 所属班级: 'className', 所属院系: 'className',
};

/**
 * 解析 CSV 为导入条目。
 * 首行必须为表头，按表头列名定位各列（缺「用户名/密码」必填列直接报错，避免删列后错位解析）；
 * 用户名、密码必填，其余选填。无表头直接报错。
 */
function parseImportCsv(text: string): UserImportItem[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  const items: UserImportItem[] = [];
  if (lines.length === 0) return items;

  // 首行必须为表头（任一列名命中别名即视为表头，否则直接报错）
  const firstCols = lines[0].split(/[,，\t]/).map((c) => c.trim());
  if (!firstCols.some((c) => IMPORT_COL_ALIAS[c])) {
    throw new Error('首行必须是表头，请使用「下载导入模板」的格式（用户名,密码,邮箱,学号,姓名,班级）');
  }
  const colIndex: Record<string, number> = {};
  firstCols.forEach((c, i) => {
    const key = IMPORT_COL_ALIAS[c];
    if (key && colIndex[key] === undefined) colIndex[key] = i;
  });
  if (colIndex.username === undefined) throw new Error('模板缺少「用户名」列，用户名必填');
  if (colIndex.password === undefined) throw new Error('模板缺少「密码」列，密码必填');

  for (let i = 1; i < lines.length; i++) {
    const lineNo = i + 1;
    const cols = lines[i].split(/[,，\t]/).map((c) => c.trim());
    const get = (key: string) => cols[colIndex[key]];
    const username = get('username');
    const password = get('password');
    if (!username) {
      throw new Error(`第 ${lineNo} 行缺少用户名，用户名不允许留空`);
    }
    if (!password) {
      throw new Error(`第 ${lineNo} 行「${username}」缺少初始密码，密码不允许留空`);
    }
    const email = get('email');
    const studentNo = get('studentNo');
    const realName = get('realName');
    const className = get('className');
    items.push({
      username,
      password,
      email: email || undefined,
      studentNo: studentNo || undefined,
      realName: realName || username,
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
  const [statusFilter, setStatusFilter] = useState('all');
  const [roleCounts, setRoleCounts] = useState<Record<string, number>>({});
  const [stats, setStats] = useState({ todayNew: 0, pending: 0 });
  const request = useListRequest();

  const [editing, setEditing] = useState<User | null>(null);
  // 编辑弹窗内是否有未保存修改；关闭时需确认
  const [editingDirty, setEditingDirty] = useState(false);
  const [editLeaveOpen, setEditLeaveOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importItems, setImportItems] = useState<UserImportItem[]>([]);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [resetResult, setResetResult] = useState<{ username: string; password: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = (p: number, r: string, s: string, k: string) => {
    request.run(() => api.listUsers({
        keyword: k || undefined,
        role: r === 'all' ? undefined : r,
        status: s === 'all' ? undefined : s,
        pageNo: p,
        pageSize,
    }), (res) => {
      setUsers(res.items);
      setTotal(res.total);
      setRoleCounts(res.roleCounts ?? {});
      setStats(res.stats ?? { todayNew: 0, pending: 0 });
    });
  };

  useEffect(() => { load(page, roleTab, statusFilter, keyword); }, [roleTab, statusFilter, keyword, page, user.id]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  // 增删改后刷新：回到第 1 页并重新加载
  const refreshAfterMutation = () => {
    if (page === 1) load(1, roleTab, statusFilter, keyword);
    else setPage(1);
  };

  const createOne = async (values: { username: string; realName: string; studentNo?: string; email?: string; roles: Role[]; className?: string; password?: string }) => {
    try {
      await api.createUser({
        username: values.username,
        realName: values.realName,
        studentNo: values.studentNo || undefined,
        email: values.email || undefined,
        roles: values.roles,
        className: values.className || undefined,
        password: values.password,
      });
      toast('success', '账号已创建');
      setAddOpen(false);
      refreshAfterMutation();
    } catch (e) {
      // 透传后端精准错误（用户名已存在 / 邮箱已被使用 / 学号已存在 等）
      toast('error', e instanceof Error ? e.message : '创建失败');
    }
  };

  const pickFile = (file?: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const items = parseImportCsv(String(reader.result ?? ''));
        setImportItems(items);
        setImportFileName(file.name);
        if (items.length === 0) toast('error', '未解析到有效行，请检查模板格式');
      } catch (err) {
        setImportItems([]);
        setImportFileName('');
        toast('error', err instanceof Error ? err.message : 'CSV 解析失败');
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const doImport = async () => {
    if (importItems.length === 0) return;
    try {
      const res = await api.importUsers({ users: importItems });
      setImportResult(res);
      refreshAfterMutation();
      if (res.failures.length === 0) {
        toast('success', `成功导入 ${res.success.length} 名用户`);
      } else {
        toast('info', `导入完成：成功 ${res.success.length}，失败 ${res.failures.length}（见明细）`);
      }
    } catch (error) {
      toast('error', actionError(error, '导入失败，请检查数据格式'));
    }
  };

  const [exporting, setExporting] = useState(false);
  const [partial, setPartial] = useState<{ items: User[]; total: number } | null>(null);
  const saveCsv = ({ items, total }: { items: User[]; total: number }) => {
    const truncated = items.length < total;
    downloadCsv(
      'eduoj-users-' + new Date().toISOString().slice(0, 10) + (truncated ? '-partial' : '') + '.csv',
      ['用户名', '姓名', '角色', '邮箱', '班级', '院系', '状态'],
      items.map(u => [u.username, u.realName, (u.roles?.length ? u.roles : [u.role]).map(r => ROLE_LABEL[r] ?? r).join('、'),
        u.email, u.className, u.department, STATUS_LABEL[u.status] ?? u.status]),
    );
    toast(truncated ? 'info' : 'success', '已导出' + (truncated ? '前 ' : ' ') + items.length + ' / 共 ' + total + ' 条');
    setPartial(null);
  };
  const exportCsv = async () => {
    setExporting(true);
    try {
      const res = await api.listUsers({
        keyword: keyword || undefined, role: roleTab === 'all' ? undefined : roleTab,
        status: statusFilter === 'all' ? undefined : statusFilter, pageNo: 1, pageSize: 500,
      });
      if (!Number.isSafeInteger(res.total) || res.total < res.items.length || (res.total && !res.items.length)) {
        throw new Error('导出数量不一致');
      }
      if (!res.total) toast('info', '当前筛选范围没有可导出的用户');
      else if (res.items.length < res.total) setPartial(res);
      else saveCsv(res);
    } catch (error) {
      toast('error', actionError(error, '导出失败，请刷新列表后重试'));
    } finally {
      setExporting(false);
    }
  };

  const activeCount = roleCounts[roleTab] ?? 0;

  return (
    <div className="users-page">
      {/* ── 页头：标题 + 统计 + 操作（对齐管理端题库页） ── */}
      <div className="page-head">
        <div className="copy">
          <h2>用户管理</h2>
          <p>共 {roleCounts.all?.toLocaleString() ?? '-'} 名用户 · 今日新增 {stats.todayNew} · 待审核 {stats.pending}</p>
        </div>
        <div className="head-actions">
          <Button className="btn-ghost btn-sm" icon={<FileSpreadsheet />} onClick={() => setImportOpen(true)}>批量导入</Button>
          <Button className="btn-ghost btn-sm" icon={<Download />} disabled={exporting} onClick={exportCsv}>导出{total > 500 ? '（前 500 / 共 ' + total + ' 条）' : ''}</Button>
          <Button className="btn-primary btn-sm" icon={<UserPlus />} onClick={() => setAddOpen(true)}>添加用户</Button>
        </div>
      </div>

      {/* ── KPI 卡片（对齐管理端 metric-grid） ── */}
      <div className="metric-grid">
        <Metric icon={<Users />} label="总用户" value={roleCounts.all ?? 0} />
        <Metric icon={<GraduationCap />} label="教师" value={roleCounts.teacher ?? 0} />
        <Metric icon={<Shield />} label="管理员" value={roleCounts.admin ?? 0} />
        <Metric icon={<UserCheck />} label="今日新增" value={stats.todayNew} />
      </div>

      {/* ── 筛选行：角色 Tabs（左） + 状态下拉 + 搜索（右） ── */}
      <div className="toolbar problem-manage-toolbar user-toolbar">
        <div className="tabs problem-manage-tabs tab-wrap">
          {ROLE_TABS.map((tab) => (
            <button key={tab.key} className={roleTab === tab.key ? 'active' : ''}
              onClick={() => { setRoleTab(tab.key); setPage(1); }}>
              {tab.label}
              <span className="cnt">{roleCounts[tab.key] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="toolbar-right">
          <FilterSelect icon={<Layers />} label="状态" value={statusFilter} onChange={(v) => { setStatusFilter(v); setPage(1); }} options={[
            { value: 'all', label: '全部状态' },
            { value: 'active', label: '活跃' },
            { value: 'pending', label: '待审核' },
            { value: 'disabled', label: '已封禁' },
          ]} />
          <SearchBox
            value={input}
            onChange={setInput}
            onSearch={(kw) => { setKeyword(kw.trim()); setPage(1); }}
            live
            placeholder="搜索用户名、姓名、学号、邮箱"
          />
        </div>
      </div>

      {/* ── 用户表格（8 列，固定宽度不换行） ── */}
      <Card>
        <CardHeader title="用户列表" icon={<Users style={{ color: 'var(--brand)' }} />} />
        <div className="scroll-x"><table className="table user-table problem-table">
          <thead><tr>
            <th style={{ width: 190 }}>用户</th>
            <th style={{ width: 120 }}>学号</th>
            <th style={{ width: 170 }}>邮箱</th>
            <th style={{ width: 100 }}>角色</th>
            <th style={{ width: 140 }}>所属</th>
            <th style={{ width: 92 }}>状态</th>
            <th style={{ width: 112 }} className="num">注册时间</th>
            <th style={{ width: 140 }} className="num">上次登录时间</th>
            <th style={{ width: 84 }} className="num">操作</th>
          </tr></thead>
          <tbody>
            {request.failed || users.length === 0 ? (
              request.failed || request.loading ? (
                <tr><td colSpan={9}><ListPlaceholder request={request} layout="table" /></td></tr>
              ) : (
                <tr><td colSpan={9}><div style={{ padding: '8px 0' }}><EmptyState title={statusFilter !== 'all' || keyword ? '没有匹配的用户' : '暂无用户'} detail={statusFilter !== 'all' || keyword ? '调整筛选条件或清空搜索。' : '系统还没有注册用户。'} icon={statusFilter !== 'all' || keyword ? <SearchX /> : <Users />} /></div></td></tr>
              )
            ) : users.map((target) => (
              <tr key={target.id}>
                <td>
                  <div className="user-cell">
                    {target.avatarUrl ? (
                      <span className="avatar sm img"><img src={target.avatarUrl} alt="" /></span>
                    ) : (
                      <span className="avatar sm" style={{ background: AVATAR_BG[target.role] ?? AVATAR_BG.user }}>
                        {(target.realName || target.username).slice(0, 1)}
                      </span>
                    )}
                    <span className="meta">
                      {profileHref(target.id) ? (
                        <AppLink className="user-list-name" href={profileHref(target.id)!}>{displayName(target)}</AppLink>
                      ) : <b>{displayName(target)}</b>}
                      {profileHref(target.id) ? (
                        <AppLink className="user-list-username" href={profileHref(target.id)!}>{target.username}</AppLink>
                      ) : <small>{target.username}</small>}
                    </span>
                  </div>
                </td>
                <td><span className="muted t-sm">{target.studentNo || '-'}</span></td>
                <td><span className="muted t-sm" style={{ maxWidth: 160, display: 'inline-block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'bottom' }}>{target.email || '-'}</span></td>
                <td>
                  <div className="flex gap-4" style={{ flexWrap: 'wrap', rowGap: 4 }}>
                    {(target.roles?.length ? target.roles : [target.role]).map((r) => (
                      <Badge key={r} tone={ROLE_TONE[r] ?? 'gray'}>{ROLE_ICON[r]}{ROLE_LABEL[r] ?? r}</Badge>
                    ))}
                  </div>
                </td>
                <td style={{ maxWidth: 140 }}><span className="td-ellipsis">{target.className || target.department || '-'}</span></td>
                <td><span className={`status-dot ${STATUS_DOT[target.status] ?? 'off'}`} /><span className="t-sm">{STATUS_LABEL[target.status] ?? target.status}</span></td>
                <td className="num muted tabnum">{fmtDate(target.registeredAt)}</td>
                <td className="num muted tabnum">{fmtDateTime(target.lastLoginAt)}</td>
                <td>
                  <div className="row-actions">
                    <Button className="btn-icon btn-sm btn-ghost" icon={<Pencil />} title="编辑"
                      onClick={() => { setEditing(target); setResetResult(null); }} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </Card>

      {/* ── 分页（对齐题库页分页样式） ── */}
      <Pagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onChange={setPage} />

      {/* ── 编辑抽屉 ── */}
      {partial && <ConfirmDialog open title="仅导出部分用户"
        detail={'当前筛选范围只导出前 ' + partial.items.length + ' / 共 ' + partial.total + ' 条。可取消并缩小筛选范围。'}
        confirmText="导出这部分" onCancel={() => setPartial(null)} onConfirm={() => saveCsv(partial)} />}
      <Modal title="编辑用户" open={!!editing}
        onClose={() => {
          if (editingDirty) { setEditLeaveOpen(true); return; }
          setEditing(null);
        }}>
        {editing ? (
          <EditForm key={editing.id} target={editing} currentUserId={user.id} toast={toast}
            onDirtyChange={setEditingDirty}
            onChanged={(updated) => { setEditingDirty(false); setEditing(updated); refreshAfterMutation(); }}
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
      <ConfirmDialog
        open={editLeaveOpen}
        title="有未保存的修改"
        detail="关闭后，本次编辑的资料与角色修改将丢失。"
        confirmText="放弃修改并关闭"
        danger
        onCancel={() => setEditLeaveOpen(false)}
        onConfirm={() => { setEditLeaveOpen(false); setEditingDirty(false); setEditing(null); }}
      />

      {/* ── 添加用户 ── */}
      <Modal title="添加用户" open={addOpen} onClose={() => setAddOpen(false)}>
        <QuickAddForm onSubmit={createOne} submitLabel="创建账号" />
      </Modal>

      {/* ── 批量导入 ── */}
      <Modal title="批量导入用户" open={importOpen}
        onClose={() => { setImportOpen(false); setImportItems([]); setImportFileName(''); setImportResult(null); }}>
        {importResult ? (
          <div className="flex col gap-12">
            <div className="import-preview" style={{ padding: '12px 14px' }}>
              <div className="t-sm fw6" style={{ marginBottom: 4 }}>
                成功 {importResult.success.length} 人
                {importResult.failures.length > 0 ? <span className="muted" style={{ fontWeight: 400 }}> · 失败 {importResult.failures.length} 人（未入库）</span> : null}
              </div>
              {importResult.failures.length > 0 ? (
                <>
                  <div className="t-xs muted" style={{ marginBottom: 8 }}>失败明细（修正后重新导入即可，不影响已成功的行）：</div>
                  <table>
                    <thead><tr><th style={{ width: 48 }}>行</th><th>姓名</th><th>原因</th></tr></thead>
                    <tbody>
                      {importResult.failures.map((f, i) => (
                        <tr key={i}>
                          <td className="num muted">{f.line}</td>
                          <td>{f.name || '-'}</td>
                          <td style={{ color: 'var(--wa)' }}>{f.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              ) : null}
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
          <small>模板：用户名 · 密码 · 邮箱 · 学号 · 姓名 · 班级（用户名、密码必填，其余选填）</small>
        </div>
        <input ref={fileRef} type="file" accept=".csv,text/csv" style={{ display: 'none' }}
          onChange={(e) => pickFile(e.target.files?.[0])} />
        <Button className="btn-ghost btn-sm mt-8" icon={<Download />}
          onClick={() => downloadCsv('eduoj-import-template.csv', ['用户名', '密码', '邮箱', '学号', '姓名', '班级'], [['zhangsan', '初始密码', 'stu@edu.cn', '2026010001', '张三', '计算机2601']])}>
          下载导入模板
        </Button>
        {importItems.length > 0 ? (
          <>
            <div className="import-preview">
              <table><thead><tr><th>用户名</th><th>密码</th><th>邮箱</th><th>学号</th><th>姓名</th><th>班级</th></tr></thead>
                <tbody>{importItems.map((item, i) => (
                  <tr key={i}><td>{item.username}</td><td>已设置</td><td>{item.email || '-'}</td><td>{item.studentNo || '-'}</td>
                    <td>{item.realName || item.username || '-'}</td><td>{item.className || '-'}</td>
                  </tr>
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
  onSubmit: (values: { username: string; realName: string; studentNo?: string; email?: string; roles: Role[]; className?: string; password?: string }) => void;
  submitLabel: string;
}) {
  const [username, setUsername] = useState('');
  const [realName, setRealName] = useState('');
  const [studentNo, setStudentNo] = useState('');
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<Role[]>(['user']);
  const [className, setClassName] = useState('');
  const [password, setPassword] = useState('');

  return (
    <form className="edit-form add-user-form" onSubmit={(e) => {
      e.preventDefault();
      if (!username.trim() || !realName.trim()) return;
      onSubmit({
        username: username.trim(),
        realName: realName.trim(),
        studentNo: studentNo.trim() || undefined,
        email: email.trim() || undefined,
        roles,
        className: className.trim() || undefined,
        password: password || undefined,
      });
    }}>
      <div className="form-2col">
        <div className="form-field"><label htmlFor="new-user-0">用户名 *</label><input id="new-user-0" className="input" placeholder="登录用户名，唯一" value={username} onChange={(e) => setUsername(e.target.value)} required /></div>
        <div className="form-field"><label htmlFor="new-user-1">邮箱</label><input id="new-user-1" className="input" type="email" placeholder="选填" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
      </div>
      <div className="form-2col">
        <div className="form-field"><label htmlFor="new-user-2">姓名 *</label><input id="new-user-2" className="input" placeholder="真实姓名" value={realName} onChange={(e) => setRealName(e.target.value)} required /></div>
        <div className="form-field"><label htmlFor="new-user-3">学号/工号</label><input id="new-user-3" className="input" placeholder="选填" value={studentNo} onChange={(e) => setStudentNo(e.target.value)} /></div>
      </div>
      <div className="form-2col">
        <div className="form-field"><label htmlFor="new-user-4">初始密码 *</label><input id="new-user-4" className="input" type="password" autoComplete="new-password" placeholder="必填" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
        <div className="form-field">
          <label htmlFor="new-user-5">所属班级/院系</label><input id="new-user-5" className="input" placeholder="选填，如 计算机2301" value={className} onChange={(e) => setClassName(e.target.value)} />
        </div>
      </div>
      <div className="form-field">
        <label>角色</label>
        <RoleMultiSelect value={roles} onChange={setRoles} />
        <label>主角色
          <select className="input" value={roles[0]} onChange={e => {
            const main = e.target.value as Role;
            setRoles([main, ...roles.filter(r => r !== main)]);
          }}>
            {roles.map(role => <option key={role} value={role}>{ROLE_LABEL[role]}</option>)}
          </select>
        </label>
      </div>
      <Button className="btn-primary btn-block" icon={<UserPlus />}>{submitLabel}</Button>
    </form>
  );
}

/** 编辑表单（资料 + 角色 + 禁用 + 重置密码） */
function EditForm({ target, currentUserId, toast, onChanged, onResetPassword, onDirtyChange }: {
  target: User; currentUserId: string; toast: ToastFn;
  onChanged: (updated: User) => void; onResetPassword: () => Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [realName, setRealName] = useState(target.realName);
  const [studentNo, setStudentNo] = useState(target.studentNo ?? '');
  const [email, setEmail] = useState(target.email ?? '');
  const [className, setClassName] = useState(target.className ?? '');
  const [department, setDepartment] = useState(target.department ?? '');
  const [roles, setRoles] = useState<Role[]>(() =>
    target.roles?.length ? [...target.roles] : [target.role],
  );
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmDisable, setConfirmDisable] = useState(false);

  // 超管账号与当前登录账号不可在前端禁用（后端同样有保护）
  const isSuper = (target.roles ?? []).includes('super');
  const isSelf = target.id === currentUserId;
  const canToggleDisable = !isSuper && !isSelf;
  // 字段级 dirty：资料或角色任一变化即视为有修改
  const profileChanged = realName !== target.realName || studentNo !== (target.studentNo ?? '') || email !== (target.email ?? '') || className !== (target.className ?? '') || department !== (target.department ?? '');
  const initialRoles = target.roles?.length ? [...target.roles] : [target.role];
  const roleChanged = roles.length !== initialRoles.length || roles.some((r, i) => r !== initialRoles[i]);
  const dirty = profileChanged || roleChanged;

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const save = async () => {
    if (!dirty) return;
    setSaving(true);
    try {
      if (profileChanged) {
        onChanged(await api.updateUser(target.id, { realName, studentNo: studentNo.trim() || undefined, email, className, department }));
      }
      if (roleChanged) {
        onChanged(await api.assignRole(target.id, roles));
      }
      toast('success', '已保存');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  // 状态操作：active→禁用；disabled→启用；inactive/pending→激活（管理员代激活）
  const statusAction = target.status === 'disabled' ? 'enable'
    : target.status === 'inactive' || target.status === 'pending' ? 'activate'
    : 'disable';
  const runStatusAction = async () => {
    try {
      if (statusAction === 'activate') {
        const updated = await api.activateUser(target.id);
        toast('success', '账号已激活');
        setConfirmDisable(false);
        onChanged(updated);
        return;
      }
      const disabled = statusAction === 'disable';
      const updated = await api.disableUser(target.id, disabled);
      toast('success', disabled ? '账号已禁用' : '账号已启用');
      setConfirmDisable(false);
      onChanged(updated);
    } catch (error) {
      toast('error', actionError(error, '操作失败'));
    }
  };

  const statusLabel = STATUS_LABEL[target.status] ?? target.status;

  return (
    <div className="edit-form">
      {/* 目标用户信息条（紧凑） */}
      <div className="flex items-center gap-10">
        {target.avatarUrl ? (
          <span className="avatar sm img"><img src={target.avatarUrl} alt="" /></span>
        ) : (
          <span className="avatar sm" style={{ background: AVATAR_BG[target.role] ?? AVATAR_BG.user }}>
            {(target.realName || target.username).slice(0, 1)}
          </span>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="flex items-center gap-8">
            <b className="t-sm">{displayName(target)}</b>
            <Badge tone={ROLE_TONE[target.role] ?? 'gray'}>{ROLE_LABEL[target.role] ?? target.role}</Badge>
          </div>
          <div className="muted t-xs" style={{ marginTop: 3 }}>
            {target.username} · <span className={`status-dot ${STATUS_DOT[target.status] ?? 'off'}`} />{statusLabel}
          </div>
        </div>
      </div>

      {/* 表单（项目 form-field 风格，2 列排布） */}
      <div className="form-2col">
        <div className="form-field"><label>姓名</label><input className="input" value={realName} onChange={(e) => setRealName(e.target.value)} /></div>
        <div className="form-field"><label>学号</label><input className="input" value={studentNo} onChange={(e) => setStudentNo(e.target.value)} /></div>
      </div>
      <div className="form-2col">
        <div className="form-field"><label>邮箱</label><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div className="form-field"><label>班级</label><input className="input" value={className} onChange={(e) => setClassName(e.target.value)} /></div>
      </div>
      <div className="form-field">
        <label>院系</label><input className="input" value={department} onChange={(e) => setDepartment(e.target.value)} />
      </div>
      <div className="form-field">
        <label>角色</label>
        {isSelf ? (
          <div className="flex gap-6" style={{ flexWrap: 'wrap' }}>
            {roles.map((r) => <Badge key={r} tone={ROLE_TONE[r] ?? 'gray'}>{ROLE_ICON[r]}{ROLE_LABEL[r] ?? r}</Badge>)}
          </div>
        ) : (
          <RoleMultiSelect value={roles} onChange={setRoles} />
        )}
        {!isSelf ? <p className="muted t-xs" style={{ marginTop: 6 }}>主角色：{ROLE_LABEL[roles[0]] ?? '学生'}（可多选，第一个为主；勾超管自动收起其他，管理角色会去掉学生）</p> : null}
      </div>

      {/* 操作（edit-form gap 16 分隔；底部留足间距不贴边） */}
      <div className="flex gap-6" style={{ paddingBottom: 10 }}>
        <Button className="btn-primary btn-sm" icon={<Save />} disabled={saving || !dirty} onClick={save}>保存修改</Button>
        <Button className="btn-ghost btn-sm" icon={<KeyRound />} onClick={() => setConfirmReset(true)}>重置密码</Button>
        {canToggleDisable ? (
          <Button className="btn-ghost btn-sm"
            icon={statusAction === 'activate' ? <UserCheck /> : statusAction === 'enable' ? <ShieldCheck /> : <Users />}
            onClick={() => setConfirmDisable(true)}>
            {statusAction === 'activate' ? '激活账号' : statusAction === 'enable' ? '启用账号' : '禁用账号'}
          </Button>
        ) : null}
      </div>

      <ConfirmDialog
        open={confirmReset}
        title="重置密码"
        detail={`将把「${displayName(target)}」的密码重置为随机值，重置后旧密码立即失效。新密码仅显示一次。`}
        confirmText="确认重置"
        onCancel={() => setConfirmReset(false)}
        onConfirm={async () => { setConfirmReset(false); await onResetPassword(); }}
      />
      <ConfirmDialog
        open={confirmDisable}
        title={statusAction === 'activate' ? '激活账号' : statusAction === 'enable' ? '启用账号' : '禁用账号'}
        detail={statusAction === 'activate'
          ? `将激活「${displayName(target)}」的账号，激活后可直接登录。`
          : statusAction === 'enable'
            ? `启用后「${displayName(target)}」可正常登录。`
            : `禁用后「${displayName(target)}」将无法登录，历史提交与成绩保留。`}
        danger={statusAction === 'disable'}
        confirmText={statusAction === 'activate' ? '确认激活' : statusAction === 'enable' ? '确认启用' : '确认禁用'}
        onCancel={() => setConfirmDisable(false)}
        onConfirm={runStatusAction}
      />
    </div>
  );
}
