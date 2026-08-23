package com.eduoj.submission.service;

import com.eduoj.common.security.ContextPolicy;
import com.eduoj.problem.service.ProblemSolveContextResolver;
import com.eduoj.submission.entity.SubmissionEntity;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

/**
 * 封榜结果隐藏裁决统一入口（docs/02 §4.5）。
 *
 * <p>此前 SubmissionService / StreamController / JudgeWorker 三处各自解析上下文，解析失败时的
 * 回退行为不一致（SubmissionService 保守隐藏 true，SSE 建流与判题 worker 放行 false），
 * 封榜期间若上下文解析失败会造成 SSE/判题推送外泄完整结果（唯一泄漏路径）。这里统一为
 * 「解析失败 → 保守隐藏（true）」并记录 warn 日志，避免三处再漂移。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ResultHiddenPolicy {

    private final ProblemSolveContextResolver contextResolver;

    /** 提交实体 → 是否封榜隐藏；解析失败保守隐藏（true）。 */
    public boolean isHidden(SubmissionEntity e) {
        if (e == null || e.getProblemId() == null) return false;
        return isHidden(e.getUserId(), e.getProblemId(), e.getContextType(), e.getContextId(),
                e.getSubmittedAt() == null ? null : e.getSubmittedAt().toString());
    }

    /** 提交关键字段 → 是否封榜隐藏；解析失败保守隐藏（true）；contextType 为空（纯 public 无上下文）正常放行。 */
    public boolean isHidden(Long userId, Integer problemId, String contextType, String contextId, String submittedAt) {
        if (contextType == null || contextType.isBlank()) return false;
        try {
            return contextResolver.resolveForSolve(userId, problemId, contextType, contextId).getPolicy()
                    .isResultHiddenFor(submittedAt);
        } catch (Exception ex) {
            log.warn("resultHidden resolve failed problemId={} contextType={} contextId={}: {}",
                    problemId, contextType, contextId, ex.getMessage());
            return true; // 保守隐藏（解析失败不误露封榜结果）
        }
    }

    /** 供判题 worker：解析上下文策略；解析失败返回 null（调用方应按 resultHidden=true 处理）。 */
    public ContextPolicy resolvePolicy(SubmissionEntity e) {
        if (e == null || e.getProblemId() == null) return null;
        try {
            return contextResolver.resolveForSolve(
                    e.getUserId(), e.getProblemId(), e.getContextType(), e.getContextId()).getPolicy();
        } catch (Exception ex) {
            log.warn("solve policy resolve failed submissionId={} problemId={}: {}",
                    e.getId(), e.getProblemId(), ex.getMessage());
            return null;
        }
    }
}
