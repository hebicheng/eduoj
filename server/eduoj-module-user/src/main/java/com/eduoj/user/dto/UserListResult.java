package com.eduoj.user.dto;

import java.util.List;
import java.util.Map;

/**
 * 用户管理列表响应：分页 + 角色计数 + 页头统计（对齐原型 admin-users.html）。
 */
public record UserListResult(
        List<UserListRow> items,
        long pageNo,
        long pageSize,
        long total,
        Map<String, Long> roleCounts,
        HeaderStats stats) {

    /** 页头统计：今日新增 / 待审核 */
    public record HeaderStats(long todayNew, long pending) {
        public static HeaderStats empty() {
            return new HeaderStats(0, 0);
        }
    }
}
