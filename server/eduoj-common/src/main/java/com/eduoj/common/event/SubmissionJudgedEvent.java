package com.eduoj.common.event;

/**
 * 提交终态事件：判题完成后发布。
 * 消费方（比赛榜单等）按 contextType 自行过滤。
 */
public record SubmissionJudgedEvent(
        String submissionId,
        Long userId,
        Integer problemId,
        String contextType,
        String contextId,
        String verdict,
        Integer score,
        String submittedAt,
        String judgedAt,
        boolean rejudge
) {}
