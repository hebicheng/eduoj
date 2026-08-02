package com.eduoj.submission.dto;

/**
 * 异步队列 ACK：{@code POST /api/submissions} / {@code POST /api/submissions/run} 成功入队时返回。
 * <p>
 * 前端拿到 targetId + ticket 后调用 {@code GET /api/submissions/{id}/stream?ticket=xxx} 订阅 SSE。
 */
public record AckView(
        String targetId,
        String streamToken,
        String judgeStatus,
        String streamEndpoint
) {
    public static AckView submit(String submissionId, String token, String endpoint) {
        return new AckView(submissionId, token, "queued", endpoint);
    }

    public static AckView run(String runId, String token, String endpoint) {
        return new AckView(runId, token, "queued", endpoint);
    }
}
