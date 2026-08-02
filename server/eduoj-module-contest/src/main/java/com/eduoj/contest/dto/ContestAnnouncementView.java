package com.eduoj.contest.dto;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class ContestAnnouncementView {
    private String id;
    private String contestId;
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
