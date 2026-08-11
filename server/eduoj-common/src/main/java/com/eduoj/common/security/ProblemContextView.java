package com.eduoj.common.security;

import lombok.Builder;
import lombok.Data;

/**
 * 做题页上下文题目描述。
 */
@Data
@Builder
public class ProblemContextView {
    private String contextType;
    private String contextId;
    /** 活动 id（作业/考试 = 比赛引擎活动 id；与 contextId 不同，作业/考试为题目列表/统计等按活动查询用） */
    private String activityId;
    private String contextTitle;
    private Boolean examMode;
    private Boolean virtual;
    private String label;
    private String aliasTitle;
    private Integer score;
    private String timeWindowStart;
    private String timeWindowEnd;
}
