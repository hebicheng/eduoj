package com.eduoj.infra.notification.dto;

import java.util.List;

/** 通知分页结果 */
public record NotificationPageResult(
        List<NotificationView> items,
        long pageNo,
        long pageSize,
        long total,
        long unreadCount) {
}
