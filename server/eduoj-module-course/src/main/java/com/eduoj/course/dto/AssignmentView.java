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
        String startsAt,
        String endsAt,
        String activityId,
        int problemCount,
        Boolean allowLate,
        Integer maxSubmissions) {
}
