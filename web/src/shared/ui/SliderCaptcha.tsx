import { appBase } from '../lib/basePath';
import { BASE_URL } from '../api/http';
import { useEffect, useRef, useState } from 'react';
import { ShieldCheck, ChevronRight, Check } from 'lucide-react';

/**
 * 滑动验证码（AJ-Captcha / com.xingyuv:captcha-plus）React 封装。
 *
 * 架构说明（为何不直接用库的 pop 模式）：
 *   官方 verify.js 的 pop 模式把 .mask 弹框注入到"触发器"DOM 内部，且触发器 onclick（开弹框）
 *   与弹框内关闭/刷新按钮的事件互相冒泡冲突，实测会出现"点开秒消失 / 关闭反而切图"等诡异行为。
 *   因此这里改为：验证条 .cap-trigger 与弹框 .cap-mask/.cap-modal 全部由本组件用 React 自绘，
 *   库只在弹框内以 mode:'fixed'（仅负责"拉拼图 + 拖拽 + 轨迹校验"）实例化一次，
 *   彻底规避官方 pop/mask 的事件冲突与 CSS 串味。
 *
 * 交互：
 *   1) 初始只显示"点击完成安全验证"的验证条（带盾牌图标呼吸 + 两道水波聚拢扩散动效）
 *   2) 点击验证条 → 打开自绘弹框，库随弹框可见懒加载并拉取拼图
 *   3) 拖完滑块 → 库校验轨迹 → 弹框内滑块变绿打勾 → 600ms 后本组件关闭弹框
 *   4) success 时置 verified 态：验证条变品牌色 + "验证成功"对勾；verified 后点击不再弹框
 *   5) onSuccess(captchaVerification) → 调用方随登录/注册请求发后端做二次校验（防重用）
 *
 * 官方前端库（view/html 的 jquery + crypto-js + ase + verify）已 vendored 到 /public/captcha。
 */

// 官方库依赖顺序：jquery 必须最先（verify.js 的 IIFE 依赖全局 jQuery），ase 依赖 crypto-js
const SCRIPTS = [
  appBase + '/captcha/js/jquery.min.js',
  appBase + '/captcha/js/crypto-js.js',
  appBase + '/captcha/js/ase.js',
  appBase + '/captcha/js/verify.js',
] as const;
// 先加载官方结构样式，再用主题样式覆盖（覆盖缺失 iconfont 与默认丑样式）
const CSS_HREFS = [appBase + '/captcha/css/verify.css', appBase + '/captcha/css/captcha-theme.css'];

function loadLink(href: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const key = 'capcss-' + CSS_HREFS.indexOf(href);
    const existing = document.querySelector<HTMLLinkElement>('[data-captcha-css="' + key + '"]');
    // Chromium 收到 403 后仍可能保留一个空样式表。两份样式均为同源。
    if (existing?.sheet?.cssRules.length) return resolve();
    const el = document.createElement('link');
    el.rel = 'stylesheet';
    el.href = href;
    el.dataset.captchaCss = key;
    el.onload = () => el.sheet?.cssRules.length ? resolve() : reject(new Error('验证码样式为空: ' + href));
    el.onerror = () => reject(new Error('加载滑动验证码样式失败: ' + href));
    // 首屏样式请求失败时原位替换，保持主题覆盖顺序。
    if (existing) existing.replaceWith(el);
    else document.head.appendChild(el);
  });
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-captcha-src="${src}"]`)) return resolve();
    const el = document.createElement('script');
    el.src = src;
    el.dataset.captchaSrc = src;
    el.onload = () => resolve();
    el.onerror = () => {
      el.remove();
      reject(new Error('加载滑动验证码脚本失败: ' + src));
    };
    document.head.appendChild(el);
  });
}

let bundlePromise: Promise<void> | null = null;
function ensureBundle(): Promise<void> {
  if (!bundlePromise) {
    bundlePromise = (async () => {
      for (const href of CSS_HREFS) await loadLink(href);
      for (const src of SCRIPTS) await loadScript(src);
    })().catch(error => {
      bundlePromise = null;
      throw error;
    });
  }
  return bundlePromise;
}

interface SliderCaptchaProps {
  /** 滑块校验通过回调，参数为后端二次校验所需的 captchaVerification 串 */
  onSuccess: (captchaVerification: string) => void;
  /**
   * 变化即强制刷新验证码（如登录/注册失败后调用方自增该值），
   * 作废上一次校验结果并关闭弹框。
   */
  resetKey?: number | string;
  className?: string;
}

export function SliderCaptcha({ onSuccess, resetKey, className }: SliderCaptchaProps) {
  const libRef = useRef<HTMLDivElement>(null);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;
  const verifiedRef = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [verified, setVerified] = useState(false);

  // resetKey 变化时作废已验证状态并关闭弹框
  useEffect(() => {
    verifiedRef.current = false;
    setVerified(false);
    setOpen(false);
  }, [resetKey]);

  // 弹框打开后懒初始化库（此时容器已有真实宽度，resetSize 才能算对尺寸）
  useEffect(() => {
    if (!open) return;
    setFailed(false);
    let cancelled = false;
    const fail = () => { if (!cancelled) setFailed(true); };
    ensureBundle()
      .then(() => {
        if (cancelled || !libRef.current) return;
        const jq = (window as unknown as {
          jQuery?: {
            fn?: { slideVerify?: (o: unknown) => void };
            (sel: HTMLElement): { slideVerify?: (o: unknown) => void };
          };
        }).jQuery;
        if (typeof jq !== 'function' || !jq.fn?.slideVerify) return fail();
        const el = jq(libRef.current);
        if (!el.slideVerify) return fail();
        // 清空旧 DOM，避免重复初始化叠加
        libRef.current.innerHTML = '';
        el.slideVerify({
          baseUrl: BASE_URL + '/api', // verify.js 拼成 /api/captcha/get、/api/captcha/check：与其余后端接口统一挂 /api/ 前缀，
                           // 生产 Nginx 的 location /api/ 反代天然覆盖，无需为验证码单独配代理规则
          mode: 'fixed', // 仅渲染拼图+滑块，弹框由本组件自绘，规避 pop 模式事件冲突
          captchaType: 'blockPuzzle',
          vSpace: 16, // 图片与滑块条之间的视觉间距。**关键**：库把 sub_block 上移量写死为
                      //   -(img_height + vSpace)，out_panel 高度也 = img_height + vSpace，
                      //   所以同一 vSpace 在两侧等量出现、互相抵消，y 轴天然对齐；
                      //   任何额外的 margin-top/padding 都会破坏对齐。间距只能由 vSpace 控制。
          barSize: { width: '310px', height: '40px' }, // 缩小滑动条（不动 blockSize，避免与后端拼图错位）
          beforeCheck: () => !verifiedRef.current,
          onLoadError: fail,
          success: (params: { captchaVerification: string }) => {
            if (cancelled) return;
            verifiedRef.current = true;
            setVerified(true);
            onSuccessRef.current(params.captchaVerification);
            // 展示成功打勾后稍作停留再关闭弹框
            if (closeTimer.current) clearTimeout(closeTimer.current);
            closeTimer.current = setTimeout(() => setOpen(false), 600);
          },
        });
      })
      .catch(fail);
    return () => {
      cancelled = true;
    };
  }, [open, attempt]);

  return (
    <>
      {/* 验证条：自绘卡片式（截图样式）；点击打开弹框，成功后变绿底对勾 */}
      <div
        className={'cap-trigger' + (verified ? ' is-success' : '') + (className ? ' ' + className : '')}
        role="button"
        tabIndex={0}
        onClick={() => {
          if (!verified) setOpen(true);
        }}
        onKeyDown={(e) => {
          if (!verified && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="cap-iconbox" aria-hidden>
          <span className="cap-icon">
            {verified ? <Check size={20} /> : <ShieldCheck size={20} />}
          </span>
        </span>
        <span className="cap-trigger-text">
          <span className="cap-trigger-title">{verified ? '验证成功' : '点击完成安全验证'}</span>
        </span>
        {!verified && (
          <span className="cap-trigger-arrow" aria-hidden>
            <ChevronRight size={18} />
          </span>
        )}
      </div>

      {/* 自绘弹框：遮罩 + 卡片。点遮罩或关闭按钮关闭；卡片内点击不冒泡 */}
      {open && (
        <div className="cap-mask" onClick={() => setOpen(false)}>
          <div className="cap-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cap-modal-head">
              <span className="cap-modal-title">请完成安全验证</span>
              <button
                type="button"
                className="cap-close"
                aria-label="关闭"
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="cap-body">
              {/* 库以 fixed 模式把拼图+滑块渲染进此容器 */}
              {failed && (
                <div role="alert" className="flex col gap-12">
                  <span>验证码加载失败，请检查网络后重试。</span>
                  <button type="button" className="btn btn-primary" onClick={() => setAttempt(n => n + 1)}>重新加载</button>
                </div>
              )}
              <div key={attempt} ref={libRef} className="cap-lib" hidden={failed} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
