package com.eduoj.course.dto;

import java.time.OffsetDateTime;

/** 作业/考试视图 */
public record AssignmentView(
        String id,
        String courseId,
        String type,             // homework | exam
        String title,
        String description,
        String status,           // draft | published | closed | graded
        Boolean hidden,          // 对学生隐藏（管理端配置；学生端不返回隐藏作业）
        String startsAt,
        String endsAt,
        String activityId,
        int problemCount,
        Boolean allowLate,
        Integer maxSubmissions,
        Boolean frozen,            // 当前是否已手动封榜（编辑页"当前封榜"开关回显）
        Boolean freezeHideOwnResult) { // 封榜强度：隐藏选手封榜后的判题结果
}
