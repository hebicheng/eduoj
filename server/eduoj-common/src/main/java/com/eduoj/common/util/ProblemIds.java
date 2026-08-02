package com.eduoj.common.util;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;

/** 题号解析：兼容 1001 / P1001 / p1001。 */
public final class ProblemIds {
    private ProblemIds() {}

    public static Integer parse(Object raw) {
        if (raw == null) return null;
        String value = String.valueOf(raw).trim();
        if (value.isEmpty()) return null;
        if (value.regionMatches(true, 0, "P", 0, 1)) {
            value = value.substring(1).trim();
        }
        if (value.isEmpty()) return null;
        try {
            return Integer.parseInt(value);
        } catch (NumberFormatException ex) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "题目 ID 格式不正确");
        }
    }

    public static int require(Object raw) {
        Integer id = parse(raw);
        if (id == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "缺少题目 ID");
        }
        return id;
    }

    public static String display(Integer id) {
        return id == null ? null : "P" + id;
    }
}
