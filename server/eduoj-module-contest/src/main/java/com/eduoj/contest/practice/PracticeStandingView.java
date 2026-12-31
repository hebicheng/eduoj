package com.eduoj.contest.practice;

import lombok.Builder;
import lombok.Data;
import lombok.extern.jackson.Jacksonized;

import java.util.List;

/** 练习简单榜（docs/23 §8）：仅通过题数降序，并列同名次；无尝试次数/罚时/一血。 */
@Data
@Builder
@Jacksonized
public class PracticeStandingView {

    private String practiceId;
    /** 题目题号列（按 refs 顺序），用于榜单表头 */
    private List<String> labels;
    private List<Row> rows;
    private List<ProblemStat> problemStats;
    /** 当前用户榜单行（可能在 rows 中，也可能未上榜） */
    private Row me;

    @Data
    @Builder
    @Jacksonized
    public static class Row {
        private String userId;
        private String username;
        private String realName;
        private String avatarText;
        private String avatarUrl;
        private String className;
        private Integer rank;
        private Integer solved;
        private String lastAcAt;
        /** 每题格（与 labels 对齐）：accepted / tried / not_started（docs/23 §8.1） */
        private List<String> cells;
        private boolean me;
    }

    @Data
    @Builder
    @Jacksonized
    public static class ProblemStat {
        private String label;
        private Integer solvedCount;
        private Integer attemptCount;
    }
}
