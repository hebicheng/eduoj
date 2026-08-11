package com.eduoj.infra.notification.dto;

import java.time.OffsetDateTime;

/** 通知视图 */
public record NotificationView(
        Long id,
        String type,
        String title,
        String content,
        String link,
        String bizId,
        OffsetDateTime readAt,
        OffsetDateTime createdAt) {

    public static NotificationView from(com.eduoj.infra.notification.entity.NotificationEntity e) {
        return new NotificationView(e.getId(), e.getType(), e.getTitle(), e.getContent(), e.getLink(),
                e.getBizId(), e.getReadAt(), e.getCreatedAt());
    }
}
