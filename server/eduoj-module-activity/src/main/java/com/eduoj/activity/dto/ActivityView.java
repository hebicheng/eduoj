package com.eduoj.activity.dto;

import com.eduoj.activity.entity.ActivityEntity;
import lombok.Builder;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.Collections;
import java.util.List;
import java.util.Map;

@Data
@Builder
public class ActivityView {
    private String id;
    private String slug;
    private String title;
    private String tagline;
    private String description;
    private String coverKey;
    private String posterKey;
    private String category;
    private String visibility;
    /** 管理端可见:是否已设置口令 */
    private Boolean hasPassword;
    private Boolean passwordRequired;
    /** 编辑回显明文口令(历史哈希口令不回显) */
    private String password;
    private String registrationMode;
    private Integer teamMin;
    private Integer teamMax;
    private Integer capacity;
    private Boolean requireApproval;
    /** 自定义报名表单字段定义(数组;前端映射为 ActivityFormField[]) */
    private List<Map<String, Object>> formSchema;
    /** 队伍信息字段定义(数组;组队模式整队填写一次) */
    private List<Map<String, Object>> teamFormSchema;
    private Boolean bannerEnabled;
    private Integer bannerWeight;
    private String status;
    private String phase;
    private String startAt;
    private String endAt;
    private String eventStartAt;
    private String eventEndAt;
    private String location;
    private String organizer;
    private Long createdBy;
    private Integer registrationCount;
    /** 用户端详情:当前用户报名状态(pending/approved/rejected),未报名为 null */
    private String myRegistrationStatus;
    private String createdAt;
    private String updatedAt;

    public static ActivityView from(ActivityEntity e, int registrationCount, String phase, String myRegistrationStatus, boolean includeSecrets) {
        boolean passwordActivity = "password".equals(e.getVisibility());
        boolean hasPassword = e.getPassword() != null && !e.getPassword().isBlank();
        return ActivityView.builder()
                .id(e.getId())
                .slug(e.getSlug())
                .title(e.getTitle())
                .tagline(e.getTagline())
                .description(e.getDescription())
                .coverKey(e.getCoverKey())
                .posterKey(e.getPosterKey())
                .category(e.getCategory())
                .visibility(e.getVisibility())
                .hasPassword(includeSecrets ? hasPassword : null)
                .passwordRequired(passwordActivity && hasPassword)
                .password(includeSecrets ? echoablePassword(e.getPassword()) : null)
                .registrationMode(e.getRegistrationMode())
                .teamMin(e.getTeamMin())
                .teamMax(e.getTeamMax())
                .capacity(e.getCapacity())
                .requireApproval(Boolean.TRUE.equals(e.getRequireApproval()))
                .formSchema(e.getFormSchema() == null ? Collections.emptyList() : e.getFormSchema())
                .teamFormSchema(e.getTeamFormSchema() == null ? Collections.emptyList() : e.getTeamFormSchema())
                .bannerEnabled(Boolean.TRUE.equals(e.getBannerEnabled()))
                .bannerWeight(e.getBannerWeight())
                .status(e.getStatus())
                .phase(phase)
                .startAt(toIso(e.getStartAt()))
                .endAt(toIso(e.getEndAt()))
                .eventStartAt(toIso(e.getEventStartAt()))
                .eventEndAt(toIso(e.getEventEndAt()))
                .location(e.getLocation())
                .organizer(e.getOrganizer())
                .createdBy(e.getCreatedBy())
                .registrationCount(registrationCount)
                .myRegistrationStatus(myRegistrationStatus)
                .createdAt(toIso(e.getCreatedAt()))
                .updatedAt(toIso(e.getUpdatedAt()))
                .build();
    }

    private static String echoablePassword(String stored) {
        if (stored == null || stored.isBlank()) return null;
        if (stored.startsWith("$") || stored.startsWith("{")) return null;
        return stored;
    }

    public static String toIso(OffsetDateTime value) {
        return value == null ? null : value.toString();
    }
}
