package com.eduoj.course.dto;

/** 课程封面池条目（GET /api/courses/covers；POST 上传返回同结构） */
public record CourseCoverView(
        String url,
        long uploaderId,
        String createdAt) {
}
