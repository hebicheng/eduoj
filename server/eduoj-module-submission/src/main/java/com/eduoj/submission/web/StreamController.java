package com.eduoj.submission.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.ContextPolicy;
import com.eduoj.judge.config.JudgeProperties;
import com.eduoj.problem.service.ProblemSolveContextResolver;
import com.eduoj.submission.dto.RunResultView;
import com.eduoj.submission.dto.SubmissionView;
import com.eduoj.submission.entity.SubmissionEntity;
import com.eduoj.submission.entity.TestcaseResultEntity;
import com.eduoj.submission.mapper.SubmissionMapper;
import com.eduoj.submission.mapper.TestcaseResultMapper;
import com.eduoj.submission.service.StreamTicketService;
import com.eduoj.submission.sse.SseEmitterRegistry;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.time.OffsetDateTime;
import java.util.*;

/**
 * 判题实时流接口（02 §6.5：SSE 实时判题进度）。
 *
 * <ul>
 *   <li>{@code POST /api/submissions/{id}/stream-token} — 签发一次性 ticket</li>
 *   <li>{@code GET /api/submissions/{id}/stream?ticket=xxx} — SSE 实时事件</li>
 *   <li>{@code POST /api/run/{id}/stream-token} — 控制台运行 ticket</li>
 *   <li>{@code GET /api/run/{id}/stream?ticket=xxx} — 控制台运行 SSE</li>
 * </ul>
 *
 * <p>事件类型：{@code status} / {@code testcase} / {@code final}（与 JudgerClient 消费端约定一致）。
 * 考虑到 judger 端不写 id 帧，catchup 策略：收到 stream 请求时先 {@code GET} 一次当前 progress，
 * 把已有的 testcases 作为 {@code testcase} 事件追补，再进实时流。
 */
@Slf4j
@RestController
@RequestMapping
@RequiredArgsConstructor
public class StreamController {

    private final StreamTicketService ticketService;
    private final SseEmitterRegistry registry;
    private final SubmissionMapper submissionMapper;
    private final TestcaseResultMapper testcaseResultMapper;
    private final JudgeProperties judgeProperties;
    private final ProblemSolveContextResolver contextResolver;

    // ── ticket ──

    @PostMapping("/api/submissions/{id}/stream-token")
    public ApiResponse<String> issueSubmissionToken(@AuthenticationPrincipal AuthPrincipal me,
                                                     @PathVariable("id") String id) {
        requireAuth(me);
        // 校验 submission 归属
        SubmissionEntity e = submissionMapper.selectById(id);
        if (e == null || !e.getUserId().equals(me.userId())) {
            throw ApiException.notFound("提交不存在");
        }
        String ticket = ticketService.issue(me.userId(), id, "submit");
        return ApiResponse.ok(ticket);
    }

    @PostMapping("/api/run/{id}/stream-token")
    public ApiResponse<String> issueRunToken(@AuthenticationPrincipal AuthPrincipal me,
                                             @PathVariable("id") String id) {
        requireAuth(me);
        // run 没有持久化 run id，客户端发哪个 id 就在 redis 里写 60s 临时 id = 信任客户端的 runId
        String ticket = ticketService.issue(me.userId(), id, "run");
        return ApiResponse.ok(ticket);
    }

    // ── SSE stream ──

    @GetMapping(value = "/api/submissions/{id}/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter submissionStream(@AuthenticationPrincipal AuthPrincipal me,
                                       @PathVariable("id") String id,
                                       @RequestParam(value = "ticket", required = false) String ticket,
                                       @RequestParam(value = "catchup", defaultValue = "true") boolean catchup) {
        return setupStream(me, id, "submit", catchup, ticket);
    }

    @GetMapping(value = "/api/run/{id}/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter runStream(@AuthenticationPrincipal AuthPrincipal me,
                                @PathVariable("id") String id,
                                @RequestParam(value = "ticket", required = false) String ticket) {
        // run 不支持 catchup（没有持久化测试点）
        return setupStream(me, id, "run", false, ticket);
    }

    private SseEmitter setupStream(AuthPrincipal me, String targetId, String runKind,
                                   boolean catchup, String ticket) {
        requireStreamAccess(me, targetId, runKind, ticket);
        long timeoutMs = judgeProperties.getStreamTimeoutSeconds() * 1000L;
        SseEmitter emitter = new SseEmitter(timeoutMs);

        // 如果已注册（老连接还没关），先 take over
        registry.register(targetId, emitter);

        // keepalive ping（每 25s 发注释帧防代理断开）
        // ScheduledExecutorService？用 Timer 简单做
        java.util.concurrent.ScheduledExecutorService scheduler =
                java.util.concurrent.Executors.newSingleThreadScheduledExecutor();
        java.util.concurrent.ScheduledFuture<?> keepalive = scheduler.scheduleAtFixedRate(() -> {
            try {
                emitter.send(SseEmitter.event().comment("ping"));
            } catch (Exception ex) {
                // noop：onTimeout/onError 回调会做注册表清理
            }
        }, judgeProperties.getStreamKeepaliveSeconds(),
           judgeProperties.getStreamKeepaliveSeconds(),
           java.util.concurrent.TimeUnit.SECONDS);

        emitter.onCompletion(() -> {
            keepalive.cancel(true);
            scheduler.shutdownNow();
        });
        emitter.onTimeout(() -> {
            keepalive.cancel(true);
            scheduler.shutdownNow();
        });
        emitter.onError(ex -> {
            keepalive.cancel(true);
            scheduler.shutdownNow();
        });

        if ("run".equals(runKind) && registry.replayCached(targetId, emitter)) {
            keepalive.cancel(true);
            scheduler.shutdownNow();
            return emitter;
        }

        // catchup：追补 DB 中已有的 testcase（用于 SSE 断线重连）
        if (catchup && "submit".equals(runKind)) {
            try {
                SubmissionEntity submission = submissionMapper.selectById(targetId);
                String resultVisibility = resolveResultVisibility(submission);
                boolean allowCases = allowRealtimeCases(resultVisibility);
                List<TestcaseResultEntity> existing = testcaseResultMapper.selectBySubmission(targetId);
                if (allowCases) {
                    for (TestcaseResultEntity l : existing) {
                        Map<String, Object> m = new LinkedHashMap<>();
                        m.put("tcIndex", l.getTestCaseIndex());
                        m.put("verdict", l.getVerdict());
                        m.put("score", l.getScore());
                        m.put("timeMs", l.getTimeMs());
                        m.put("memoryKb", l.getMemoryKb());
                        emitter.send(SseEmitter.event().name("testcase").data(m));
                    }
                }
            } catch (Exception ex) {
                log.warn("catchup testcase emit failed targetId={}: {}", targetId, ex.getMessage());
            }
        }

        // submission 根表状态也推一次（前端状态机立刻切到 running / finished）
        try {
            SubmissionEntity e = submissionMapper.selectById(targetId);
            if (e != null) {
                registry.pushStatus(targetId, e.getJudgeStatus(),
                        (int) testcaseResultMapper.selectBySubmission(targetId).stream().count(),
                        0);
                if ("finished".equals(e.getJudgeStatus()) || "failed".equals(e.getJudgeStatus())) {
                    // 立刻 complete，front-end 退化为 polling getSubmission
                    String resultVisibility = resolveResultVisibility(e);
                    Map<String, Object> payload = new LinkedHashMap<>();
                    payload.put("verdict", e.getVerdict());
                    payload.put("score", e.getScore());
                    payload.put("totalTimeMs", e.getTimeMs());
                    payload.put("maxMemoryKb", e.getMemoryKb());
                    payload.put("compileOutput", e.getCompileOutput());
                    payload.put("testcases", e.getTestcaseResults() != null ? e.getTestcaseResults() : List.of());
                    payload.put("finishedAt", e.getJudgedAt() != null ? e.getJudgedAt().toString() : "");
                    emitter.send(SseEmitter.event().name("final").data(maskFinalPayload(payload, resultVisibility)));
                    emitter.complete();
                    registry.unregister(targetId);
                }
            }
        } catch (Exception ex) {
            log.warn("catchup status emit failed targetId={}: {}", targetId, ex.getMessage());
        }

        return emitter;
    }

    private void requireStreamAccess(AuthPrincipal me, String targetId, String runKind, String ticket) {
        requireAuth(me);
        if ("submit".equals(runKind)) {
            SubmissionEntity submission = submissionMapper.selectById(targetId);
            if (submission == null || !Objects.equals(submission.getUserId(), me.userId())) {
                throw ApiException.notFound("提交不存在");
            }
            return;
        }
        if (ticket == null || ticket.isBlank()) {
            throw ApiException.unauthorized();
        }
    }

    private static void requireAuth(AuthPrincipal me) {
        if (me == null) {
            throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        }
    }

    private String resolveResultVisibility(SubmissionEntity submission) {
        if (submission == null || submission.getProblemId() == null) return "full";
        try {
            ContextPolicy policy = contextResolver.resolveForSolve(
                    submission.getUserId(),
                    submission.getProblemId(),
                    submission.getContextType(),
                    submission.getContextId()
            ).getPolicy();
            return policy.resultVisibilityFor(submission.getSubmittedAt() == null ? null : submission.getSubmittedAt().toString());
        } catch (Exception ignored) {
            return "full";
        }
    }

    private boolean allowRealtimeCases(String resultVisibility) {
        return !"submitted".equals(resultVisibility) && !"summary".equals(resultVisibility);
    }

    private Map<String, Object> maskFinalPayload(Map<String, Object> payload, String resultVisibility) {
        if (payload == null) return Map.of();
        if ("submitted".equals(resultVisibility)) {
            Map<String, Object> masked = new LinkedHashMap<>();
            masked.put("verdict", "SUBMITTED");
            masked.put("totalTimeMs", 0);
            masked.put("maxMemoryKb", 0);
            masked.put("testcases", List.of());
            masked.put("score", 0);
            masked.put("finishedAt", payload.get("finishedAt"));
            return masked;
        }
        if ("summary".equals(resultVisibility)) {
            Map<String, Object> masked = new LinkedHashMap<>(payload);
            masked.remove("compileOutput");
            masked.put("testcases", List.of());
            return masked;
        }
        return payload;
    }
}
