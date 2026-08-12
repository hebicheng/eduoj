package com.eduoj.problem.dto;

import com.eduoj.problem.entity.SolutionEntity;
import lombok.Builder;
import lombok.Data;

/** 题解视图(V16, FR-P0221 唯一官方)。authorName/avatar 依赖用户表联查 */
@Data
@Builder
public class SolutionView {
    private String id;
    private Integer problemId;
    private String authorId;
    private String authorName;
    private String authorAvatarText;
    private String authorAvatarUrl;
    private String contentMarkdown;
    private String language;
    private String createdAt;
    private String updatedAt;

    /** 从 entity 组装(联查已带 authorName/avatarText/avatarUrl) */
    public static SolutionView from(SolutionEntity e) {
        return SolutionView.builder()
                .id(e.getId())
                .problemId(e.getProblemId())
                .authorId(e.getAuthorId() == null ? null : String.valueOf(e.getAuthorId()))
                .authorName(e.getAuthorName() != null ? e.getAuthorName() : "EduOJ")
                .authorAvatarText(e.getAuthorAvatarText() != null ? e.getAuthorAvatarText() : "E")
                .authorAvatarUrl(e.getAuthorAvatarUrl())
                .contentMarkdown(e.getContentMarkdown())
                .language(e.getLanguage())
                .createdAt(e.getCreatedAt() == null ? null : e.getCreatedAt().toString())
                .updatedAt(e.getUpdatedAt() == null ? null : e.getUpdatedAt().toString())
                .build();
    }
}
