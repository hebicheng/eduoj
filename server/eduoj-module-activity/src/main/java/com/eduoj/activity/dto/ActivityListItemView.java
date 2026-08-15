package com.eduoj.activity.dto;

import com.eduoj.activity.entity.ActivityEntity;
import lombok.Builder;
import lombok.Data;

import java.time.OffsetDateTime;

@Data
@Builder
public class ActivityListItemView {
    private String id;
    private String slug;
    private String title;
    private String tagline;
    private String coverKey;
    private String category;
    private String visibility;
    private String registrationMode;
    /** 原始状态:draft | published | closed(管理端用) */
    private String status;
    /** 用户端派生阶段:open | upcoming | ended */
    private String phase;
    private String startAt;
    private String endAt;
    private String eventStartAt;
    private String eventEndAt;
    private String location;
    private Integer capacity;
    private Integer registrationCount;
    private Integer bannerWeight;
    private Boolean bannerEnabled;
    private String createdAt;
    /** 创建者 id(管理端归属展示) */
    private Long createdBy;
    /** 创建者姓名(管理端归属展示;realName/handle/username 兜底) */
    private String createdByName;

    public static ActivityListItemView from(ActivityEntity e, int registrationCount, String phase) {
        return from(e, registrationCount, phase, null);
    }

    public static ActivityListItemView from(ActivityEntity e, int registrationCount, String phase, String createdByName) {
        return ActivityListItemView.builder()
                .id(e.getId())
                .slug(e.getSlug())
                .title(e.getTitle())
                .tagline(e.getTagline())
                .coverKey(e.getCoverKey())
                .category(e.getCategory())
                .visibility(e.getVisibility())
                .registrationMode(e.getRegistrationMode())
                .status(e.getStatus())
                .phase(phase)
                .startAt(ActivityView.toIso(e.getStartAt()))
                .endAt(ActivityView.toIso(e.getEndAt()))
                .eventStartAt(ActivityView.toIso(e.getEventStartAt()))
                .eventEndAt(ActivityView.toIso(e.getEventEndAt()))
                .location(e.getLocation())
                .capacity(e.getCapacity())
                .registrationCount(registrationCount)
                .bannerWeight(e.getBannerWeight())
                .bannerEnabled(Boolean.TRUE.equals(e.getBannerEnabled()))
                .createdAt(ActivityView.toIso(e.getCreatedAt()))
                .createdBy(e.getCreatedBy())
                .createdByName(createdByName)
                .build();
    }

    /** 用户端阶段:基于 published + 报名时间窗派生 */
    public static String derivePhase(ActivityEntity e, OffsetDateTime now) {
        if (!"published".equals(e.getStatus())) {
            return "ended";
        }
        if (e.getStartAt() != null && now.isBefore(e.getStartAt())) return "upcoming";
        if (e.getEndAt() != null && !now.isBefore(e.getEndAt())) return "ended";
        return "open";
    }
}
