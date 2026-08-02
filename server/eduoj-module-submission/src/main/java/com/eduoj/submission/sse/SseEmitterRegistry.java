package com.eduoj.submission.sse;

import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.BiConsumer;

/**
 * 进程内 SseEmitter 持有层（单实例 JVM 内部，不跨进程）。
 * <p>
 * worker（在另一个线程）调 push* 方法向已注册的 emitter 推送事件。
 * 注册/注销自动覆盖（保证同一个 targetId 只有一个活跃 emitter）。
 *
 * <p>P0 不做 Redis pub/sub 扩到多实例；多实例时同一 targetId 只连在一台上，
 * 另一台上的 worker 推送不到，但 submission 的 status 已落库，前端会退化为 polling getSubmission。
 */
@Slf4j
@Component
public class SseEmitterRegistry {

    private static final long RECENT_TTL_MS = 120_000L;

    /** key = targetId（submissionId or runId） */
    private final ConcurrentHashMap<String, SseEmitter> emitters = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CopyOnWriteArrayList<CachedEvent>> recentEvents = new ConcurrentHashMap<>();

    /** broadcast：全局异常等事件 */
    private final List<BiConsumer<String, Exception>> globalExceptionHandlers = new ArrayList<>();

    /**
     * 注册 emitter。
     *
     * @return 包装后的 emitter（已挂 completion/timeout/error 回调自清理）
     */
    public SseEmitter register(String targetId, SseEmitter emitter) {
        SseEmitter previous = emitters.put(targetId, emitter);
        if (previous != null) {
            log.warn("SSE emitter replacement for targetId={}", targetId);
            try {
                previous.complete();
            } catch (Exception ignored) { }
        }

        emitter.onCompletion(() -> {
            log.debug("SSE completed targetId={}", targetId);
            emitters.remove(targetId, emitter);
        });
        emitter.onTimeout(() -> {
            log.debug("SSE timed out targetId={}", targetId);
            emitters.remove(targetId, emitter);
            try {
                emitter.complete();
            } catch (Exception ignored) { }
        });
        emitter.onError(ex -> {
            log.warn("SSE error targetId={}: {}", targetId, ex.getMessage());
            emitters.remove(targetId, emitter);
        });
        return emitter;
    }

    /**
     * 注销 emitter（不发 complete）。
     */
    public void unregister(String targetId) {
        emitters.remove(targetId);
    }

    public boolean isRegistered(String targetId) {
        return emitters.containsKey(targetId);
    }

    public boolean replayCached(String targetId, SseEmitter emitter) {
        cleanupRecent();
        List<CachedEvent> events = recentEvents.get(targetId);
        if (events == null || events.isEmpty()) return false;
        boolean terminal = false;
        try {
            for (CachedEvent event : events) {
                emitter.send(SseEmitter.event().name(event.name()).data(event.data()));
                terminal = terminal || event.terminal();
            }
            if (terminal) {
                emitter.complete();
                unregister(targetId);
                recentEvents.remove(targetId);
            }
        } catch (Exception ex) {
            log.warn("replayCached failed targetId={}: {}", targetId, ex.getMessage());
            emitters.remove(targetId, emitter);
        }
        return terminal;
    }

    public void pushStatus(String targetId, String judgeStatus, int done, int total) {
        StatusEvent status = new StatusEvent(judgeStatus, done, total);
        remember(targetId, "status", status, false);
        SseEmitter emitter = emitters.get(targetId);
        if (emitter == null) return;
        try {
            emitter.send(SseEmitter.event()
                    .name("status")
                    .data(status));
        } catch (Exception ex) {
            log.warn("pushStatus failed targetId={}: {}", targetId, ex.getMessage());
            emitters.remove(targetId, emitter);
        }
    }

    public void pushTestcase(String targetId, java.util.Map<String, Object> testcase) {
        remember(targetId, "testcase", testcase, false);
        SseEmitter emitter = emitters.get(targetId);
        if (emitter == null) return;
        try {
            emitter.send(SseEmitter.event()
                    .name("testcase")
                    .data(testcase));
        } catch (Exception ex) {
            log.warn("pushTestcase failed targetId={}: {}", targetId, ex.getMessage());
            emitters.remove(targetId, emitter);
        }
    }

    public void pushFinal(String targetId, Object payload) {
        remember(targetId, "final", payload, true);
        SseEmitter emitter = emitters.get(targetId);
        if (emitter == null) return;
        try {
            emitter.send(SseEmitter.event()
                    .name("final")
                    .data(payload));
            emitter.complete();
        } catch (Exception ex) {
            log.warn("pushFinal failed targetId={}: {}", targetId, ex.getMessage());
            try {
                emitter.completeWithError(ex);
            } catch (Exception ignored) { }
        }
        emitters.remove(targetId);
    }

    public void completeWithError(String targetId, Throwable ex) {
        SseEmitter emitter = emitters.get(targetId);
        if (emitter == null) return;
        try {
            emitter.completeWithError(ex);
        } catch (Exception ignored) { }
        emitters.remove(targetId);
    }

    public int size() {
        return emitters.size();
    }

    public record StatusEvent(String judgeStatus, int done, int total) { }

    private void remember(String targetId, String name, Object data, boolean terminal) {
        cleanupRecent();
        CopyOnWriteArrayList<CachedEvent> events = recentEvents.computeIfAbsent(targetId, ignored -> new CopyOnWriteArrayList<>());
        if ("testcase".equals(name) && data instanceof java.util.Map<?, ?> incoming && incoming.get("tcIndex") instanceof Number idx) {
            events.removeIf(event -> "testcase".equals(event.name())
                    && event.data() instanceof java.util.Map<?, ?> existing
                    && existing.get("tcIndex") instanceof Number oldIdx
                    && oldIdx.intValue() == idx.intValue());
        }
        if ("status".equals(name)) {
            events.removeIf(event -> "status".equals(event.name()));
        }
        if (terminal) {
            events.removeIf(event -> "final".equals(event.name()));
        }
        events.add(new CachedEvent(name, data, System.currentTimeMillis(), terminal));
    }

    private void cleanupRecent() {
        long cutoff = System.currentTimeMillis() - RECENT_TTL_MS;
        recentEvents.entrySet().removeIf(entry -> entry.getValue().stream().allMatch(event -> event.createdAt() < cutoff));
    }

    private record CachedEvent(String name, Object data, long createdAt, boolean terminal) { }
}
