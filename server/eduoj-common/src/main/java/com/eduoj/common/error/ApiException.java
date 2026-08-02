package com.eduoj.common.error;

import lombok.Getter;

import java.util.Map;

/**
 * 业务异常:message 为可直接展示给用户的中文(接口总约定 §2)。
 * 由全局异常处理器转为 { error: { code, message, details } } 包络。
 */
@Getter
public class ApiException extends RuntimeException {

    private final ErrorCode code;
    private final Map<String, Object> details;

    public ApiException(ErrorCode code, String message) {
        this(code, message, null);
    }

    public ApiException(ErrorCode code, String message, Map<String, Object> details) {
        super(message);
        this.code = code;
        this.details = details;
    }

    // ── 常用工厂 ──

    public static ApiException notFound(String message) {
        return new ApiException(ErrorCode.NOT_FOUND, message);
    }

    public static ApiException forbidden() {
        return new ApiException(ErrorCode.FORBIDDEN, "无权访问该资源");
    }

    public static ApiException forbidden(String message) {
        return new ApiException(ErrorCode.FORBIDDEN, message);
    }

    public static ApiException unauthorized() {
        return new ApiException(ErrorCode.UNAUTHORIZED, "登录状态已失效，请重新登录");
    }

    public static ApiException conflict(String message) {
        return new ApiException(ErrorCode.CONFLICT, message);
    }
}
