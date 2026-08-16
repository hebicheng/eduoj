package com.eduoj.contest.dto;

import com.eduoj.contest.entity.ContestEntity;
import lombok.Builder;
import lombok.Data;

import java.time.OffsetDateTime;

@Data
@Builder
public class ContestListItemView {

    private String id;
    private String slug;
    private String title;
    private String tagline;
    private ContestView.DifficultyHint difficultyHint;
    private String format;
    private String visibility;
    private Boolean passwordRequired;
    private String status;
    private String startAt;
    private String endAt;
    private Integer participants;
    private Integer problemCount;
    private Boolean allowVirtual;
    private Boolean rated;
    private Boolean examMode;
    private Boolean frozen;
    /** 置顶到列表 Hero（管理端手动设置） */
    private Boolean pinned;
    /** 是否已完成 Rating 终榜结算（结算后不展示终榜确认入口） */
    private Boolean ratingSettled;
    /** 当前用户是否已收藏 */
    private Boolean favorited;
    /** 创建者信息（管理端列表展示作者；由调用方批量填充 creatorName） */
    private String creatorId;
    private String creatorName;
    private ContestView.AccessFlags access;
    private String createdAt;
    private String updatedAt;

    public static ContestListItemView from(ContestEntity entity,
                                           ContestView.AccessFlags access,
                                           int problemCount) {
        boolean passwordContest = "password".equals(entity.getVisibility());
        boolean hasPassword = entity.getPassword() != null && !entity.getPassword().isBlank();
        return ContestListItemView.builder()
                .id(entity.getId())
                .slug(entity.getSlug())
                .title(entity.getTitle())
                // description（完整 Markdown 介绍）列表卡片不展示，详情走 getContest，此处不下发避免列表体量空转
                .tagline(entity.getTagline())
                .difficultyHint(entity.getDifficultyLevel() == null
                        ? null
                        : new ContestView.DifficultyHint(entity.getDifficultyLevel(), entity.getDifficultyText()))
                .format(entity.getFormat())
                .visibility(entity.getVisibility())
                .passwordRequired(passwordContest && hasPassword)
                .status(ContestView.deriveStatus(entity))
                .startAt(toIso(entity.getStartAt()))
                .endAt(toIso(entity.getEndAt()))
                .participants(entity.getParticipants() == null ? 0 : entity.getParticipants())
                .problemCount(problemCount)
                .allowVirtual(entity.getAllowVirtual() == null || entity.getAllowVirtual())
                .rated(Boolean.TRUE.equals(entity.getRated()))
                .examMode(Boolean.TRUE.equals(entity.getExamMode()))
                .frozen(ContestView.resolveFrozen(entity))
                .pinned(Boolean.TRUE.equals(entity.getPinned()))
                .ratingSettled(entity.getCompetitiveConfig() != null
                        && Boolean.TRUE.equals(entity.getCompetitiveConfig().get("ratingSettled")))
                .creatorId(entity.getCreatorId() == null ? null : String.valueOf(entity.getCreatorId()))
                .access(access)
                .createdAt(toIso(entity.getCreatedAt()))
                .updatedAt(toIso(entity.getUpdatedAt()))
                .build();
    }

    private static String toIso(OffsetDateTime value) {
        return value == null ? null : value.toString();
    }
}
