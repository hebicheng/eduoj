package com.eduoj.common.api;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;
import java.util.Map;

/**
 * 统一响应包络(docs/00-接口总约定.md §2)。
 * 成功:{ data, meta } / 分页:{ data, page, meta } / 失败走 {@link com.eduoj.common.error.ApiException} → error 包络。
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ApiResponse<T>(@JsonInclude(JsonInclude.Include.ALWAYS) T data, PageInfo page, Map<String, Object> meta) {

    public static <T> ApiResponse<T> ok(T data) {
        return new ApiResponse<>(data, null, null);
    }

    public static <T> ApiResponse<T> ok(T data, Map<String, Object> meta) {
        return new ApiResponse<>(data, null, meta);
    }

    public static <T> ApiResponse<List<T>> page(List<T> items, PageInfo page) {
        return new ApiResponse<>(items, page, null);
    }

    public static <T> ApiResponse<List<T>> page(List<T> items, PageInfo page, Map<String, Object> meta) {
        return new ApiResponse<>(items, page, meta);
    }

    /** 布尔型操作结果:{ "data": true } */
    public static ApiResponse<Boolean> okTrue() {
        return new ApiResponse<>(Boolean.TRUE, null, null);
    }

    /** 分页信息(§5:pageNo 从 1,pageSize 默认 20 上限 100) */
    public record PageInfo(long pageNo, long pageSize, long total) {}
}
