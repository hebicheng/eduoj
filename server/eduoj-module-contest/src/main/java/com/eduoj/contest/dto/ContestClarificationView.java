package com.eduoj.contest.dto;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class ContestClarificationView {
    private String id;
    private String contestId;
    private String authorId;
    private String authorName;
    private String authorAvatar;
    private String authorAvatarUrl;
    private String problemLabel;
    private String title;
    private String contentMd;
    private String replyMd;
    private String replyAuthorId;
    private String replyAuthorName;
    private String replyAuthorAvatarUrl;
    private String repliedAt;
    private String status;
    private boolean hidden;
    private String createdAt;
    private String updatedAt;
}
