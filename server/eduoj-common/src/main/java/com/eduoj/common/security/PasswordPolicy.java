package com.eduoj.common.security;

/**
 * 密码强度策略（06 §3 安全策略）：注册/改密/重置时校验。
 * medium：≥8 位，含字母与数字；strong：≥12 位，含大小写字母、数字与符号。
 */
public final class PasswordPolicy {

    private PasswordPolicy() {}

    /** medium / strong；未知值按 medium 保守处理 */
    public static boolean matches(String strength, String password) {
        if (password == null) return false;
        if ("strong".equalsIgnoreCase(strength)) {
            return password.length() >= 12
                    && password.matches(".*[a-z].*")
                    && password.matches(".*[A-Z].*")
                    && password.matches(".*\\d.*")
                    && password.matches(".*[^A-Za-z0-9].*");
        }
        return password.length() >= 8
                && password.matches(".*[A-Za-z].*")
                && password.matches(".*\\d.*");
    }

    public static String describe(String strength) {
        return "strong".equalsIgnoreCase(strength)
                ? "至少 12 位，需包含大小写字母、数字与符号"
                : "至少 8 位，需包含字母与数字";
    }
}
