package com.eduoj.submission.sse;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.judge.config.JudgeProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.*;
import java.util.concurrent.*;

/** Local fan-out. Submission catch-up uses PostgreSQL, only short-lived runs need replay. */
@Component
public class SseEmitterRegistry {
    private record Frame(String name, Object data, boolean terminal) {}
    public record StatusEvent(String judgeStatus, int done, int total) {}
    private record Snapshot(List<Frame> frames, long expires, int bytes) {}

    private static final int MAX_CONNECTIONS = 2048;
    private static final int MAX_PER_USER = 16;
    private static final int MAX_CACHE_BYTES = 16 * 1024 * 1024;
    private final Map<String, Map<SseEmitter, Connection>> subscriptions = new HashMap<>();
    private final Map<Long, Integer> counts = new HashMap<>();
    private final LinkedHashMap<String, Snapshot> snapshots = new LinkedHashMap<>();
    private final ObjectMapper json;
    private int cachedBytes;
    private int active;
    private final ThreadPoolExecutor writers = new ThreadPoolExecutor(8, 8, 0, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(MAX_CONNECTIONS), Thread.ofPlatform().daemon().name("sse-write-", 0).factory());
    private final ScheduledExecutorService clock = Executors.newSingleThreadScheduledExecutor(
            Thread.ofPlatform().daemon().name("sse-heartbeat").factory());

    public SseEmitterRegistry(JudgeProperties properties, ObjectMapper json) {
        this.json = json;
        int interval = Math.max(1, properties.getStreamKeepaliveSeconds());
        clock.scheduleWithFixedDelay(this::heartbeat, interval, interval, TimeUnit.SECONDS);
    }

    @PreDestroy
    public void close() {
        clock.shutdownNow();
        writers.shutdownNow();
    }

    public synchronized void register(Long userId, String id, SseEmitter emitter) {
        if (active >= MAX_CONNECTIONS || counts.getOrDefault(userId, 0) >= MAX_PER_USER) {
            throw new ApiException(ErrorCode.RATE_LIMITED, "连接过多，请稍后重试");
        }
        Connection connection = new Connection(userId, id, emitter);
        subscriptions.computeIfAbsent(id, key -> new HashMap<>()).put(emitter, connection);
        counts.merge(userId, 1, Integer::sum);
        active++;
        emitter.onCompletion(() -> unregister(id, emitter));
        emitter.onTimeout(() -> unregister(id, emitter));
        emitter.onError(error -> unregister(id, emitter));
        Snapshot recent = snapshots.get(id);
        if (recent != null && recent.expires > System.currentTimeMillis()) {
            recent.frames.forEach(connection::offer);
        }
    }

    public synchronized void unregister(String id, SseEmitter emitter) {
        var group = subscriptions.get(id);
        if (group == null) return;
        Connection connection = group.remove(emitter);
        if (connection == null) return;
        connection.closed = true;
        if (group.isEmpty()) subscriptions.remove(id);
        counts.computeIfPresent(connection.userId, (key, count) -> count == 1 ? null : count - 1);
        active--;
    }

    public synchronized boolean isRegistered(String id) { return subscriptions.containsKey(id); }
    public synchronized int size() { return active; }

    private synchronized void heartbeat() {
        trim(System.currentTimeMillis());
        Frame ping = new Frame(null, null, false);
        subscriptions.values().forEach(group -> group.values().forEach(c -> c.offer(ping)));
    }

    public void pushStatus(String id, String status, int done, int total) {
        broadcast(id, new Frame("status", new StatusEvent(status, done, total), false));
    }

    public void pushTestcase(String id, Map<String, Object> testcase) {
        broadcast(id, new Frame("testcase", testcase, false));
    }

    public void pushFinal(String id, Object payload) {
        broadcast(id, new Frame("final", payload, true));
    }

    public synchronized void catchUp(String id, SseEmitter emitter, String name, Object payload) {
        var group = subscriptions.get(id);
        Connection connection = group == null ? null : group.get(emitter);
        if (connection != null) connection.offer(new Frame(name, payload, "final".equals(name)));
    }

    private synchronized void broadcast(String id, Frame frame) {
        if (id.startsWith("R")) remember(id, frame);
        var group = subscriptions.get(id);
        if (group != null) group.values().forEach(c -> c.offer(frame));
    }

    private void remember(String id, Frame frame) {
        Snapshot previous = snapshots.remove(id);
        int bytes = 0;
        List<Frame> frames = new ArrayList<>();
        if (previous != null) {
            cachedBytes -= previous.bytes;
            bytes = previous.bytes;
            frames.addAll(previous.frames);
        }
        int size;
        try { size = json.writeValueAsBytes(frame.data).length; }
        catch (Exception ignored) { return; }
        if (size > 1024 * 1024) return;
        if (frames.size() >= 255 || bytes + size > 1024 * 1024) {
            frames.clear();
            bytes = 0;
        }
        frames.add(frame);
        long now = System.currentTimeMillis();
        snapshots.put(id, new Snapshot(frames, now + 120000, bytes + size));
        cachedBytes += bytes + size;
        trim(now);
    }

    private void trim(long now) {
        while (!snapshots.isEmpty() && (cachedBytes > MAX_CACHE_BYTES || snapshots.size() > 512
                || snapshots.firstEntry().getValue().expires <= now)) {
            cachedBytes -= snapshots.pollFirstEntry().getValue().bytes;
        }
    }

    private final class Connection {
        final Long userId;
        final String id;
        final SseEmitter emitter;
        final ArrayDeque<Frame> queue = new ArrayDeque<>();
        boolean draining;
        boolean terminal;
        volatile boolean closed;

        Connection(Long userId, String id, SseEmitter emitter) {
            this.userId = userId;
            this.id = id;
            this.emitter = emitter;
        }

        synchronized void offer(Frame frame) {
            if (closed || terminal) return;
            if (frame.name == null && draining) return;
            if ("status".equals(frame.name)) queue.removeIf(old -> "status".equals(old.name));
            if (queue.size() >= 64) queue.removeFirst();
            queue.addLast(frame);
            terminal = frame.terminal;
            if (!draining) {
                draining = true;
                try { writers.execute(this::drain); }
                catch (RejectedExecutionException ex) {
                    draining = false;
                    terminal = false;
                    queue.clear(); // On overload the client recovers via the submission snapshot.
                }
            }
        }

        void drain() {
            while (!closed) {
                Frame next;
                synchronized (this) {
                    next = queue.pollFirst();
                    if (next == null) { draining = false; return; }
                }
                try {
                    emitter.send(next.name == null ? SseEmitter.event().comment("ping")
                            : SseEmitter.event().name(next.name).data(next.data));
                    if (next.terminal) {
                        unregister(id, emitter);
                        emitter.complete();
                        return;
                    }
                } catch (Exception ex) {
                    unregister(id, emitter);
                    emitter.completeWithError(ex);
                    return;
                }
            }
        }
    }
}
