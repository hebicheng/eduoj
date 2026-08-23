package com.eduoj.contest.practice;

import lombok.Builder;
import lombok.Data;

/** 练习题单条目（docs/23 §6.3）：每题我的状态 + 场内经统计，无竞争语义。 */
@Data
@Builder
public class PracticeProblemItemView {

    private String label;
    private String problemId;
    private String title;
    private String aliasTitle;
    private Boolean released;
    private Integer originProblemId;
    private Integer score;
    private Integer submissionCount;
    private Integer attemptedUserCount;
    private Integer acceptedUserCount;
    private Integer acceptedRate;
    /** not_started | tried | partial | accepted */
    private String myStatus;
    private Integer mySubmissionCount;
    private String mySolvedAt;
}
