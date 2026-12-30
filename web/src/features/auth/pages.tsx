import { AppLink } from '../../shared/ui/AppLink';
import { ArrowLeft, Braces, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, Lock, Mail, ShieldAlert, User, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../shared/api';
import { Button, SliderCaptcha } from '../../shared/ui';
import { navigate } from '../../shared/lib/router';
import { splitBrand } from '../../shared/lib/siteBrand';
import { useSiteInfo } from '../../shared/lib/useSiteInfo';
import { passwordMatches, passwordStrengthHint, usePasswordStrength } from '../../shared/lib/passwordPolicy';

type ToastFn = (type: 'success' | 'error' | 'info', message: string) => void;

function AuthShell({ children }: { children: React.ReactNode }) {
  const siteInfo = useSiteInfo();
  const brandParts = splitBrand(siteInfo?.siteName?.trim() || 'EduOJ');
  return (
    <div className="login-page">
      <div className="login-card">
        <section className="login-intro">
          <AppLink
            className="brand"
            href="/"
            onClick={(e) => { e.preventDefault(); navigate('/'); }}
          >
            <span className="mark">{siteInfo?.logoUrl ? <img src={siteInfo.logoUrl} alt="logo" /> : <Braces />}</span>
            {siteInfo === undefined ? <span className="brand-skeleton" aria-hidden /> : (
              <span className="name">{brandParts.accent ? <><span>{brandParts.prefix}</span><span>{brandParts.accent}</span></> : brandParts.prefix}</span>
            )}
          </AppLink>
          <h1>{siteInfo?.subtitle?.trim() || '在线评测与教学一体化平台'}</h1>
          <p>从公开刷题、课程作业、比赛训练到教学统计，统一账号和统一权限边界。</p>
        </section>
        <section className="login-form">{children}</section>
      </div>
    </div>
  );
}

/** 忘记密码：提交账号 → 系统向绑定邮箱发送重置链接。接口返回 sent 表示是否真正发出（防枚举，失败不区分原因） */
export function ForgotPasswordPage({ toast }: { toast: ToastFn }) {
  const [account, setAccount] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async () => {
    if (!account.trim()) { toast('error', '请输入账号或邮箱'); return; }
    setBusy(true);
    try {
      const res = await api.forgotPassword(account.trim());
      if (res.sent) { setSent(true); return; }
      toast('error', '暂时无法发送重置邮件，请联系管理员协助');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : '发送失败，请稍后再试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      <h2>找回密码</h2>
      {sent ? (
        <div className="auth-result">
          <CheckCircle2 size={40} style={{ color: 'var(--ac)' }} />
          <b>邮件已发送</b>
          <p className="muted">如果该账号已绑定邮箱，重置链接已发送至邮箱，30 分钟内有效。请查收邮件完成重置。</p>
          <Button className="btn-ghost btn-lg btn-block" icon={<ArrowLeft />} onClick={() => navigate('/login', { replace: true })}>返回登录</Button>
        </div>
      ) : (
        <>
          <p className="muted">输入注册的账号或邮箱，我们将向绑定邮箱发送重置密码链接。</p>
          <div className="field">
            <label>账号 / 邮箱</label>
            <div className="input-suffix">
              <input className="input" value={account} onChange={(e) => setAccount(e.target.value)}
                placeholder="用户名 / 邮箱" autoFocus onKeyDown={(e) => e.key === 'Enter' && submit()} />
              <span className="input-suffix-icon"><Mail size={16} /></span>
            </div>
          </div>
          <Button className="btn-primary btn-lg btn-block" disabled={busy} icon={busy ? <Loader2 className="spin" /> : <KeyRound />}
            onClick={submit}>{busy ? '发送中' : '发送重置邮件'}</Button>
          <div className="flex items-center gap-10 mt-12">
            <Lock size={14} style={{ color: 'var(--ink-3)' }} />
            <span className="muted t-sm">记得密码了？</span>
            <AppLink className="t-sm" href="/login" style={{ color: 'var(--brand-ink)' }}><ArrowLeft size={14} /> 返回登录</AppLink>
          </div>
        </>
      )}
    </AuthShell>
  );
}

/** 重置密码：一次性 token 来自邮件链接，成功后旧会话全部失效 */
export function ResetPasswordPage({ token, toast }: { token: string; toast: ToastFn }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const strength = usePasswordStrength();

  if (!token) {
    return (
      <AuthShell>
        <h2>重置密码</h2>
        <div className="auth-result">
          <ShieldAlert size={40} style={{ color: 'var(--wa)' }} />
          <b>链接无效</b>
          <p className="muted">重置链接缺失或已失效，请重新发起找回密码。</p>
          <Button className="btn-ghost btn-lg btn-block" icon={<ArrowLeft />} onClick={() => navigate('/login', { replace: true })}>返回登录</Button>
        </div>
      </AuthShell>
    );
  }

  const submit = async () => {
    if (!passwordMatches(strength, password)) { toast('error', '密码强度不足：' + passwordStrengthHint(strength)); return; }
    if (password !== confirm) { toast('error', '两次输入的密码不一致'); return; }
    setBusy(true);
    try {
      await api.resetPassword(token, password);
      setDone(true);
      toast('success', '密码已重置，请使用新密码登录');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : '重置失败，请稍后再试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      <h2>设置新密码</h2>
      {done ? (
        <div className="auth-result">
          <CheckCircle2 size={40} style={{ color: 'var(--ac)' }} />
          <b>密码已重置</b>
          <p className="muted">你的旧会话已全部失效，请使用新密码重新登录。</p>
          <Button className="btn-primary btn-lg btn-block" onClick={() => navigate('/login', { replace: true })}>前往登录</Button>
        </div>
      ) : (
        <>
          <p className="muted" style={{ marginBottom: 18 }}>设置一个新密码（{passwordStrengthHint(strength)}）。</p>
          <div className="field">
            <label>新密码</label>
            <div className="input-suffix">
              <input className="input" type={passwordVisible ? 'text' : 'password'} autoComplete="new-password" value={password}
                onChange={(e) => setPassword(e.target.value)} placeholder="请输入新密码" autoFocus />
              <button className="input-suffix-btn" type="button" aria-label={passwordVisible ? '隐藏密码' : '显示密码'} onClick={() => setPasswordVisible(!passwordVisible)}>
                {passwordVisible ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
          <div className="field">
            <label>确认新密码</label>
            <div className="input-suffix">
              <input className="input" type={confirmVisible ? 'text' : 'password'} autoComplete="new-password" value={confirm}
                onChange={(e) => setConfirm(e.target.value)} placeholder="再次输入新密码"
                onKeyDown={(e) => e.key === 'Enter' && submit()} />
              <button className="input-suffix-btn" type="button" aria-label={confirmVisible ? '隐藏密码' : '显示密码'} onClick={() => setConfirmVisible(!confirmVisible)}>
                {confirmVisible ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
          <Button className="btn-primary btn-lg btn-block" disabled={busy} icon={busy ? <Loader2 className="spin" /> : <KeyRound />}
            onClick={submit}>{busy ? '提交中' : '重置密码'}</Button>
          <div className="flex items-center gap-10 mt-12">
            <Lock size={14} style={{ color: 'var(--ink-3)' }} />
            <AppLink className="t-sm" href="/login" style={{ color: 'var(--brand-ink)' }}><ArrowLeft size={14} /> 返回登录</AppLink>
          </div>
        </>
      )}
    </AuthShell>
  );
}

/** 注册：开放注册需平台开启（开关 + 域名白名单 + 密码强度由服务端校验）。注册成功提示按接口返回的 activation 区分 */
export function RegisterPage({ openRegister, toast }: { openRegister: boolean; toast: ToastFn }) {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const strength = usePasswordStrength();
  const [captchaVerification, setCaptchaVerification] = useState('');
  const [captchaReset, setCaptchaReset] = useState(0);

  // 平台未开放注册：即使直接访问 /register 也提示（后端 register 同样强制校验）
  if (!openRegister) {
    return (
      <AuthShell>
        <h2>注册账号</h2>
        <div className="auth-result">
          <ShieldAlert size={40} style={{ color: 'var(--wa)' }} />
          <b>暂未开放注册</b>
          <p className="muted">平台当前未开放自助注册，如需开通账号请联系管理员。</p>
          <Button className="btn-ghost btn-lg btn-block" icon={<ArrowLeft />} onClick={() => navigate('/login', { replace: true })}>返回登录</Button>
        </div>
      </AuthShell>
    );
  }

  const submit = async () => {
    if (!username.trim() || !email.trim() || !password) { toast('error', '请完整填写注册信息'); return; }
    if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username.trim())) { toast('error', '用户名需 3-32 位字母、数字、下划线、点或短横线'); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) { toast('error', '邮箱格式不正确'); return; }
    if (!passwordMatches(strength, password)) { toast('error', '密码强度不足：' + passwordStrengthHint(strength)); return; }
    if (password !== confirm) { toast('error', '两次输入的密码不一致'); return; }
    if (!captchaVerification) { toast('error', '请先完成滑动验证'); return; }
    setBusy(true);
    try {
      const res = await api.register({ username: username.trim(), email: email.trim(), password, captchaVerification });
      const msg = res.activation === 'email' ? '注册成功，请查收激活邮件完成验证'
        : res.activation === 'manual' ? '注册成功，账号激活后方可登录，请联系管理员'
        : '注册成功';
      toast('success', msg);
      navigate('/login', { replace: true });
    } catch (e) {
      // 注册失败（含验证码过期/已用）刷新滑块，作废上一次结果
      setCaptchaReset((n) => n + 1);
      setCaptchaVerification('');
      toast('error', e instanceof Error ? e.message : '注册失败，请稍后再试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      <h2>注册账号</h2>
      <div className="field">
        <label>用户名</label>
        <div className="input-suffix">
          <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="3-32 位字母、数字、下划线" autoFocus />
          <span className="input-suffix-icon"><User size={16} /></span>
        </div>
      </div>
      <div className="field">
        <label>邮箱</label>
        <div className="input-suffix">
          <input className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="请输入学校邮箱（需在注册白名单内）" />
          <span className="input-suffix-icon"><Mail size={16} /></span>
        </div>
      </div>
      <div className="field">
        <label>密码</label>
        <div className="input-suffix">
          <input className="input" type={passwordVisible ? 'text' : 'password'} autoComplete="new-password" value={password}
            onChange={(e) => setPassword(e.target.value)} placeholder={passwordStrengthHint(strength)} />
          <button className="input-suffix-btn" type="button" aria-label={passwordVisible ? '隐藏密码' : '显示密码'} onClick={() => setPasswordVisible(!passwordVisible)}>
            {passwordVisible ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      </div>
      <div className="field">
        <label>确认密码</label>
        <div className="input-suffix">
          <input className="input" type={confirmVisible ? 'text' : 'password'} autoComplete="new-password" value={confirm}
            onChange={(e) => setConfirm(e.target.value)} placeholder="再次输入密码" onKeyDown={(e) => e.key === 'Enter' && submit()} />
          <button className="input-suffix-btn" type="button" aria-label={confirmVisible ? '隐藏密码' : '显示密码'} onClick={() => setConfirmVisible(!confirmVisible)}>
            {confirmVisible ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      </div>
      <SliderCaptcha onSuccess={setCaptchaVerification} resetKey={captchaReset} />
      <Button className="btn-primary btn-lg btn-block" disabled={busy} icon={busy ? <Loader2 className="spin" /> : <UserPlus />}
        onClick={submit}>{busy ? '注册中' : '注册'}</Button>
      <div className="flex items-center gap-10 mt-12">
        <Lock size={14} style={{ color: 'var(--ink-3)' }} />
        <span className="muted t-sm">已有账号？</span>
        <AppLink className="t-sm" href="/login" style={{ color: 'var(--brand-ink)' }}>返回登录</AppLink>
      </div>
    </AuthShell>
  );
}

/** 邮箱激活：一次性 token 来自激活邮件，激活后账号可登录 */
export function ActivatePage({ token, toast }: { token: string; toast: ToastFn }) {
  const [status, setStatus] = useState<'loading' | 'ok' | 'fail'>('loading');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token) { setStatus('fail'); setMessage('激活链接无效，请从邮件中打开完整链接'); return; }
    let cancelled = false;
    api.activate(token)
      .then(() => { if (!cancelled) { setStatus('ok'); toast('success', '账号已激活，请登录'); } })
      .catch((e) => { if (!cancelled) { setStatus('fail'); setMessage(e instanceof Error ? e.message : '激活失败，链接可能已过期'); } });
    return () => { cancelled = true; };
    // toast 引用不稳定，从依赖中移除以避免重复调用激活接口
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  return (
    <AuthShell>
      <h2>邮箱激活</h2>
      <div className="auth-result">
        {status === 'loading' ? (
          <><Loader2 size={40} className="spin" style={{ color: 'var(--brand)' }} /><b>正在激活…</b></>
        ) : status === 'ok' ? (
          <><CheckCircle2 size={40} style={{ color: 'var(--ac)' }} /><b>激活成功</b>
            <p className="muted">你的账号已激活，现在可以登录了。</p>
            <Button className="btn-primary btn-lg btn-block" onClick={() => navigate('/login', { replace: true })}>前往登录</Button></>
        ) : (
          <><ShieldAlert size={40} style={{ color: 'var(--wa)' }} /><b>激活失败</b>
            <p className="muted">{message}</p>
            <Button className="btn-ghost btn-lg btn-block" icon={<ArrowLeft />} onClick={() => navigate('/login', { replace: true })}>返回登录</Button></>
        )}
      </div>
    </AuthShell>
  );
}

/** 改邮箱确认：一次性 token 来自确认邮件，成功后新邮箱生效 */
export function VerifyEmailPage({ token, toast }: { token: string; toast: ToastFn }) {
  const [status, setStatus] = useState<'loading' | 'ok' | 'fail'>('loading');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token) { setStatus('fail'); setMessage('验证链接无效，请从邮件中打开完整链接'); return; }
    let cancelled = false;
    api.confirmEmailChange(token)
      .then(() => { if (!cancelled) { setStatus('ok'); toast('success', '新邮箱已验证，已生效'); } })
      .catch((e) => { if (!cancelled) { setStatus('fail'); setMessage(e instanceof Error ? e.message : '验证失败，链接可能已过期'); } });
    return () => { cancelled = true; };
    // toast 引用不稳定，从依赖中移除以避免重复调用确认接口
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  return (
    <AuthShell>
      <h2>验证新邮箱</h2>
      <div className="auth-result">
        {status === 'loading' ? (
          <><Loader2 size={40} className="spin" style={{ color: 'var(--brand)' }} /><b>正在验证…</b></>
        ) : status === 'ok' ? (
          <><CheckCircle2 size={40} style={{ color: 'var(--ac)' }} /><b>新邮箱验证成功</b>
            <p className="muted">你的绑定邮箱已更新为新地址，即刻生效。</p>
            <Button className="btn-primary btn-lg btn-block" onClick={() => navigate('/login', { replace: true })}>前往登录</Button></>
        ) : (
          <><ShieldAlert size={40} style={{ color: 'var(--wa)' }} /><b>验证失败</b>
            <p className="muted">{message}</p>
            <Button className="btn-ghost btn-lg btn-block" icon={<ArrowLeft />} onClick={() => navigate('/login', { replace: true })}>返回登录</Button></>
        )}
      </div>
    </AuthShell>
  );
}
