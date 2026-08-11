package com.eduoj.course.dto;

import java.time.OffsetDateTime;

/** 课程视图（对齐前端 Course 类型） */
public record CourseView(
        String id,
        String name,
        String brief,          // 课程简介（卡片/侧边信息展示）
        String description,    // 课程详情（弹窗/详情查看）
        String joinCode,
        String visibility,
        String status,
        String coverUrl,       // 课程封面图 URL（无封面为 null）
        Boolean hidden,        // 对学生隐藏（管理端配置；学生端不返回隐藏课）
        String ownerId,
        String ownerName,
        String myRole,           // owner | teacher | student | null（未加入）
        long memberCount,
        OffsetDateTime createdAt,
        Boolean favorited) {     // 当前用户是否已收藏
}
