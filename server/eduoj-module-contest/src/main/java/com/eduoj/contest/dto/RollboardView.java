package com.eduoj.contest.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 滚榜视图（ACM 赛后滚榜）。
 * rows 为封榜时刻榜单（冻结榜）；reveals 为封榜后提交，按「选手 × 题目」聚合、按提交时间升序。
 * 前端以 rows 为初始榜单，逐条揭示 reveals 并增量重算名次。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RollboardView {
    private String freezeAt;
    private String startAt;
    private String format;
    private Integer penaltyMinutes;
    /** CE 是否计入罚时（前端揭示计数需保持一致） */
    private Boolean ceCountsPenalty;
    private List<StandingView.StandingRowView> rows;
    private List<RevealGroupView> reveals;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class RevealGroupView {
        private String userId;
        private String username;
        private String realName;
        private String handle;
        private String problemLabel;
        /** 封榜前该题的错误提交次数（该题最终 AC 时计入罚时） */
        private Integer frozenWrong;
        /** 该题在封榜前无人 AC 时，本组中最早 AC 的提交即一血（揭示时用于标记 first） */
        private Boolean firstBlood;
        /** 封榜后提交，按提交时间升序 */
        private List<RevealSubmissionView> submissions;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class RevealSubmissionView {
        private String submissionId;
        private String verdict;
        /** 相对比赛开始时间的分钟数 */
        private Integer submitMinutes;
        private Long submitTimeMs;
    }
}
