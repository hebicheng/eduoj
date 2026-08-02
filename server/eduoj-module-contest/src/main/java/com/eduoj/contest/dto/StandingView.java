package com.eduoj.contest.dto;

import lombok.Builder;
import lombok.Data;

import java.util.List;
import java.util.Map;

@Data
@Builder
public class StandingView {
    private boolean frozen;
    private String freezeAt;
    private String updatedAt;
    private String format;
    private List<StandingRowView> rows;
    private List<ProblemStatView> problemStats;
    private StandingRowView me;

    @Data
    @Builder
    public static class StandingRowView {
        private String userId;
        private String username;
        private String realName;
        private String handle;
        private String avatarText;
        private String className;
        private boolean virtual;
        private Integer rank;
        private Integer solved;
        private Integer penalty;
        private Integer totalScore;
        private Long scoreTimeMs;
        private Map<String, Object> cells;
        private boolean me;
    }

    @Data
    @Builder
    public static class ProblemStatView {
        private String label;
        private String problemId;
        private Integer solvedCount;
        private Integer attemptCount;
        private FirstBlood firstBlood;
    }

    @Data
    @Builder
    public static class FirstBlood {
        private String userId;
        private String userName;
        private Integer timeMinutes;
    }
}
