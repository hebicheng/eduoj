package com.eduoj.course.dto;

import java.time.OffsetDateTime;

/** 课程视图（对齐前端 Course 类型） */
public record CourseView(
        String id,
        String name,
        String description,
        String joinCode,
        String visibility,
        String status,
        String ownerId,
        String ownerName,
        String myRole,           // owner | teacher | student | null（未加入）
        long memberCount,
        OffsetDateTime createdAt) {
}
