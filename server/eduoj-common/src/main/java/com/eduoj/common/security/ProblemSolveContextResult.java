package com.eduoj.common.security;

import lombok.Builder;
import lombok.Data;

/**
 * 做题页上下文解析结果。
 */
@Data
@Builder
public class ProblemSolveContextResult {
    private ContextPolicy policy;
    private ProblemContextView context;
    private ProblemNavigationView navigation;
}
