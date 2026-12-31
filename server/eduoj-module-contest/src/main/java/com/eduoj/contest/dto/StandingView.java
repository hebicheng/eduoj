package com.eduoj.contest.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;
import java.util.Map;

/**
 * 比赛榜单视图（Redis 缓存反序列化依赖无参构造：
 * 必须显式 @NoArgsConstructor，@Builder 会吞掉默认构造导致 Jackson 反序列化失败）。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class StandingView {

    /** OI 部分得分不计为通过。旧快照缺少满分时不把任意正分视为满分。 */
    public static boolean passed(Object raw) {
        if (!(raw instanceof Map<?, ?> cell)) return false;
        if ("ac".equals(cell.get("state"))) return true;
        if (!"score".equals(cell.get("state")) || !(cell.get("score") instanceof Number score)) return false;
        int full = cell.get("fullScore") instanceof Number n ? n.intValue() : 100;
        return full > 0 && score.intValue() >= full;
    }

    private boolean frozen;
    private String freezeAt;
    private String updatedAt;
    private String format;
    private List<StandingRowView> rows;
    private List<ProblemStatView> problemStats;
    private StandingRowView me;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class StandingRowView {
        private String userId;
        private String username;
        private String realName;
        private String handle;
        private String avatarText;
        private String avatarUrl;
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
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ProblemStatView {
        private String label;
        private String problemId;
        private Integer solvedCount;
        private Integer attemptCount;
        private FirstBlood firstBlood;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class FirstBlood {
        private String userId;
        private String userName;
        private Integer timeMinutes;
    }
}
