package com.eduoj.common.security;

import lombok.Builder;
import lombok.Data;

/**
 * 做题页导航描述。
 */
@Data
@Builder
public class ProblemNavigationView {
    private String prevProblemId;
    private String nextProblemId;
    private String listHref;
    private int total;
    private int currentIndex;
}
