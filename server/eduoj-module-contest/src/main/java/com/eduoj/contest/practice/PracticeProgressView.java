package com.eduoj.contest.practice;

import lombok.Builder;
import lombok.Data;

import java.util.List;

/** 我的练习进度（docs/23 §6.5）：已通过题数 / 总题数 + 每题状态。 */
@Data
@Builder
public class PracticeProgressView {

    private Integer total;
    private Integer solved;
    private Integer percent;
    private String practiceId;
    private List<ProblemState> problems;

    @Data
    @Builder
    public static class ProblemState {
        private String label;
        private String problemId;
        private String title;
        /** not_started | tried | partial | accepted */
        private String myStatus;
        private Integer mySubmissionCount;
        private String mySolvedAt;
    }
}
