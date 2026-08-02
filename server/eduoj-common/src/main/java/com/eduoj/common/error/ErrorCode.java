package com.eduoj.common.error;

/**
 * 错误码目录(docs/00-接口总约定.md §3)。
 * 通用码 + 业务码;新增业务码必须同步登记到接口总约定 §3.2 的表格。
 */
public enum ErrorCode {

    // ── 通用码(§3.1)──
    VALIDATION_FAILED(400),
    UNAUTHORIZED(401),
    TWO_FACTOR_REQUIRED(401),
    FORBIDDEN(403),
    NOT_FOUND(404),
    CONFLICT(409),
    LOCKED(423),
    RATE_LIMITED(429),
    INTERNAL_ERROR(500),
    NOT_IMPLEMENTED(501),

    // ── 业务码(§3.2,按模块前缀)──
    PROBLEM_NOT_PUBLISHABLE(400),
    PROBLEM_HAS_REFERENCES(409),
    SUBMIT_LANGUAGE_NOT_ALLOWED(400),
    SUBMIT_RATE_LIMITED(429),
    SUBMIT_AUTO_BANNED(423),
    CONTEST_NOT_REGISTERED(403),
    CONTEST_PASSWORD_WRONG(403),
    CONTEST_REGISTRATION_NOT_REQUIRED(409),
    HOMEWORK_SUBMISSION_LIMIT(423),
    HOMEWORK_CLOSED(409),
    EXAM_SESSION_REQUIRED(403),
    EXAM_HANDED_IN(409),
    DISCUSSION_DISABLED(403),
    CONFIRMATION_REQUIRED(400);

    private final int httpStatus;

    ErrorCode(int httpStatus) {
        this.httpStatus = httpStatus;
    }

    public int httpStatus() {
        return httpStatus;
    }
}
