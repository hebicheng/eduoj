package com.eduoj.course.dto;

import lombok.Builder;
import lombok.Data;

/** 课程公告视图（对齐前端 CourseAnnouncement 类型） */
@Data
@Builder
public class CourseAnnouncementView {
    private String id;
    private String courseId;
    private String authorId;
    private String authorName;
    private String authorAvatar;
    private String title;
    private String contentMd;
    private boolean pinned;
    private boolean hidden;
    private String createdAt;
    private String updatedAt;
}
