package com.eduoj.problem.dto;

import com.eduoj.problem.entity.CommentEntity;
import lombok.Builder;
import lombok.Data;

/** 评论视图(V16): 题解/讨论共用 */
@Data
@Builder
public class CommentView {
    private String id;
    private String parentId;
    private String authorId;
    private String authorName;
    private String authorAvatarText;
    private String authorAvatarUrl;
    private String contentMarkdown;
    private String createdAt;

    /** 从 entity 组装(联查已带 authorName/avatarText/avatarUrl) */
    public static CommentView from(CommentEntity e) {
        return CommentView.builder()
                .id(e.getId())
                .parentId(e.getParentId())
                .authorId(e.getAuthorId() == null ? null : String.valueOf(e.getAuthorId()))
                .authorName(e.getAuthorName() != null ? e.getAuthorName() : "EduOJ")
                .authorAvatarText(e.getAuthorAvatarText() != null ? e.getAuthorAvatarText() : "E")
                .authorAvatarUrl(e.getAuthorAvatarUrl())
                .contentMarkdown(e.getContentMarkdown())
                .createdAt(e.getCreatedAt() == null ? null : e.getCreatedAt().toString())
                .build();
    }
}
