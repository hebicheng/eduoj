package com.eduoj.contest.practice;

import lombok.Builder;
import lombok.Data;

import java.util.List;
import java.util.Map;

/** 练习详情（docs/23 §6.3）：hero 概览 + 题单 + 我的进度 + 配置。 */
@Data
@Builder
public class PracticeView {

    private String id;
    /** 仅在新建活动题的响应中返回，不依赖题单排序。 */
    private String createdProblemId;
    private String title;
    private String description;
    private String tagline;
    private PracticeListItemView.DifficultyHint difficultyHint;
    private String creatorId;
    private String visibility;
    private Boolean hasPassword;
    private Boolean passwordRequired;
    private String status;
    private String startAt;
    private String endAt;
    private Integer participants;
    private Integer problemCount;
    private List<PracticeProblemItemView> problems;
    private Boolean favorited;
    /** 当前用户是否已参加（official 报名）；未登录/游客为 null */
    private Boolean joined;
    private Boolean showLeaderboard;
    private Boolean showSubmissions;
    /** 详情页「讨论」tab 开关（对齐比赛 competitive.interaction.clarificationEnabled）。 */
    private Boolean clarificationEnabled;
    /** 做题页「题解和讨论」tab 开关（对齐比赛 competitive.interaction.problemDiscussionEnabled）。 */
    private Boolean problemDiscussionEnabled;
    private Map<String, Object> competitive;
    private AccessFlags access;
    /** 我的进度：已通过/总数；匿名为 0/null */
    private Integer solved;
    private Integer total;
    private String createdAt;
    private String updatedAt;

    @Data
    @Builder
    public static class AccessFlags {
        private boolean canViewContent;
        private boolean canViewProblems;
        private boolean canSubmit;
        private boolean canManage;
        private String reason;
    }
}
