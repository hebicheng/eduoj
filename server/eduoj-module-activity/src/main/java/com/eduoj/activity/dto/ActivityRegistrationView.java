package com.eduoj.activity.dto;

import com.eduoj.activity.entity.ActivityRegistrationEntity;
import com.eduoj.activity.entity.ActivityRegistrationMemberEntity;
import lombok.Builder;
import lombok.Data;

import java.util.Collections;
import java.util.List;
import java.util.Map;

@Data
@Builder
public class ActivityRegistrationView {
    private String id;
    private String activityId;
    private Long userId;
    private String teamName;
    private String status;
    /** 主报名人提交答案(个人模式含姓名等;组队模式含队长信息) */
    private Map<String, Object> formData;
    /** 队伍信息答案(组队模式整队填一次) */
    private Map<String, Object> teamFormData;
    private Integer memberCount;
    private List<MemberView> members;
    private String createdAt;

    public static ActivityRegistrationView from(ActivityRegistrationEntity e, List<ActivityRegistrationMemberEntity> memberEntities) {
        List<MemberView> members = memberEntities == null ? Collections.emptyList()
                : memberEntities.stream().map(MemberView::from).toList();
        return ActivityRegistrationView.builder()
                .id(e.getId())
                .activityId(e.getActivityId())
                .userId(e.getUserId())
                .teamName(e.getTeamName())
                .status(e.getStatus())
                .formData(e.getFormData() == null ? Collections.emptyMap() : e.getFormData())
                .teamFormData(e.getTeamFormData() == null ? Collections.emptyMap() : e.getTeamFormData())
                .memberCount(e.getMemberCount())
                .members(members)
                .createdAt(ActivityView.toIso(e.getCreatedAt()))
                .build();
    }

    @Data
    @Builder
    public static class MemberView {
        private String id;
        private Integer idx;
        private String name;
        private String studentNo;
        private String phone;
        private String school;
        private String email;
        private Map<String, Object> extra;

        public static MemberView from(ActivityRegistrationMemberEntity m) {
            return MemberView.builder()
                    .id(m.getId())
                    .idx(m.getIdx())
                    .name(m.getName())
                    .studentNo(m.getStudentNo())
                    .phone(m.getPhone())
                    .school(m.getSchool())
                    .email(m.getEmail())
                    .extra(m.getExtra() == null ? Collections.emptyMap() : m.getExtra())
                    .build();
        }
    }
}
