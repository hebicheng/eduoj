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
    private String contextTitle;
    private Boolean examMode;
    private Boolean virtual;
    private String label;
    private String aliasTitle;
    private Integer score;
    private String timeWindowStart;
    private String timeWindowEnd;
}
