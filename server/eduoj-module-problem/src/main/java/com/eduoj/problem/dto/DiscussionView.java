package com.eduoj.problem.dto;

import com.eduoj.problem.entity.DiscussionEntity;
import lombok.Builder;
import lombok.Data;

/** 讨论视图(V16, FR-P0222)。authorName/avatar 依赖用户表联查,此处暂用占位由 service 填充 */
@Data
@Builder
public class DiscussionView {
    private String id;
    private Integer problemId;
    private String authorId;
    private String authorName;
    private String authorAvatarText;
    private String authorAvatarUrl;
    private String title;
    private String contentMarkdown;
    private int upvoteCount;
    private boolean myUpvoted;
    private int replyCount;
    /** 'active' | 'adopted' */
    private String status;
    private String createdAt;

    /** 从 entity 组装(联查已带 authorName/avatarText);myUpvoted/replyCount 由 service 后置填充 */
    public static DiscussionView from(DiscussionEntity e) {
        return DiscussionView.builder()
                .id(e.getId())
                .problemId(e.getProblemId())
                .authorId(e.getAuthorId() == null ? null : String.valueOf(e.getAuthorId()))
                .authorName(e.getAuthorName() != null ? e.getAuthorName() : "EduOJ")
                .authorAvatarText(e.getAuthorAvatarText() != null ? e.getAuthorAvatarText() : "E")
                .authorAvatarUrl(e.getAuthorAvatarUrl())
                .title(e.getTitle())
                .contentMarkdown(e.getContentMarkdown())
                .upvoteCount(e.getUpvoteCount() == null ? 0 : e.getUpvoteCount())
                .status(e.getStatus() != null ? e.getStatus() : "active")
                .createdAt(e.getCreatedAt() == null ? null : e.getCreatedAt().toString())
                .build();
    }
}
