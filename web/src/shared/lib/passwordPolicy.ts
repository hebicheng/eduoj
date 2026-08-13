import { useEffect, useState } from 'react';
import { api } from '../api';
import type { PasswordStrength } from '../types';

/**
 * 密码强度策略（与后端 PasswordPolicy.java 保持一致）：
 * medium = ≥8 位含字母与数字；strong = ≥12 位含大小写字母、数字与符号。
 * 前端表单据此做与后端一致的本地校验与提示，避免「提示至少 8 位、后端按 strong 拦截」的脱钩。
 */

export type { PasswordStrength };

export function passwordMatches(strength: PasswordStrength | string | undefined, password: string): boolean {
  if (!password) return false;
  // 未知值按 medium 保守处理（与后端 PasswordPolicy 一致）
  if (strength === 'strong') {
    return password.length >= 12
      && /[a-z]/.test(password)
      && /[A-Z]/.test(password)
      && /\d/.test(password)
      && /[^A-Za-z0-9]/.test(password);
  }
  return password.length >= 8 && /[A-Za-z]/.test(password) && /\d/.test(password);
}

export function passwordStrengthHint(strength: PasswordStrength | string | undefined): string {
  return strength === 'strong'
    ? '至少 12 位，需包含大小写字母、数字与符号'
    : '至少 8 位，需包含字母与数字';
}

/** 读取平台密码最小强度（匿名 GET /api/system/public；加载失败按默认 medium 兜底，后端仍会强校验） */
export function usePasswordStrength(): PasswordStrength {
  const [strength, setStrength] = useState<PasswordStrength>('medium');
  useEffect(() => {
    let alive = true;
    api.publicSite()
      .then((site) => {
        if (alive) setStrength(site.passwordMinStrength ?? 'medium');
      })
      .catch(() => { /* 失败按默认 medium，后端兜底校验 */ });
    return () => { alive = false; };
  }, []);
  return strength;
}
