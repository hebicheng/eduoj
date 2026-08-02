package com.eduoj.common.security;

/**
 * 做题页上下文处理器。
 */
public interface ProblemSolveContextHandler extends SubmissionContextResolver {

    boolean supports(String contextType);

    ProblemSolveContextResult resolveForSolve(Long userId, Integer problemId, String contextType, String contextId);

    @Override
    default ContextPolicy resolve(Long userId, Integer problemId, String contextType, String contextId) {
        return resolveForSolve(userId, problemId, contextType, contextId).getPolicy();
    }
}
