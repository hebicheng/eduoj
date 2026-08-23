package com.eduoj.problem.service;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.ProblemSolveContextHandler;
import com.eduoj.common.security.ProblemSolveContextResult;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * 做题页上下文调度器。
 *
 * <p>problem 模块不再硬编码非 public 场景规则，
 * 仅负责题目存在性校验和按 contextType 路由到各业务模块 handler。
 */
@Component
@RequiredArgsConstructor
public class ProblemSolveContextResolver {

    private static final Set<String> KNOWN_CONTEXT_TYPES = Set.of("public", "course", "homework", "contest", "exam", "practice");

    private final ProblemMapper problemMapper;
    private final List<ProblemSolveContextHandler> handlers;

    public ProblemSolveContextResult resolveForSolve(Long userId, Integer problemId, String contextType, String contextId) {
        ProblemEntity p = problemMapper.selectById(problemId);
        if (p == null) throw ApiException.notFound("题目不存在");

        String normalizedType = normalizeContextType(contextType);
        ProblemSolveContextHandler handler = handlers.stream()
                .filter(item -> item.supports(normalizedType))
                .findFirst()
                .orElse(null);
        if (handler != null) {
            return handler.resolveForSolve(userId, problemId, normalizedType, contextId);
        }

        if (!KNOWN_CONTEXT_TYPES.contains(normalizedType)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "非法 contextType: " + normalizedType);
        }
        throw new ApiException(ErrorCode.NOT_IMPLEMENTED, "上下文类型 '" + normalizedType + "' 尚未实现");
    }

    private String normalizeContextType(String contextType) {
        if (contextType == null || contextType.isBlank()) return "public";
        return contextType.trim().toLowerCase(Locale.ROOT);
    }
}
