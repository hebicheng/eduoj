package com.eduoj.course.service;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.ProblemSolveContextHandler;
import com.eduoj.common.security.ProblemSolveContextResult;
import org.springframework.stereotype.Component;

/**
 * 课程/作业/考试做题页上下文处理器占位。
 */
@Component
public class CourseProblemSolveContextHandler implements ProblemSolveContextHandler {

    @Override
    public boolean supports(String contextType) {
        // exam 由竞赛引擎 ContestProblemSolveContextHandler 承接（比赛考试模式）
        return "course".equals(contextType)
                || "homework".equals(contextType);
    }

    @Override
    public ProblemSolveContextResult resolveForSolve(Long userId, Integer problemId, String contextType, String contextId) {
        throw new ApiException(ErrorCode.NOT_IMPLEMENTED, "课程/作业/考试上下文解析尚未实现");
    }
}
