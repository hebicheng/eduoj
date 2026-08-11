package com.eduoj.judge.service;

import com.eduoj.judge.config.JudgeProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/**
 * 定期拉取 oj-judger /api/health，监控判题服务可用性。
 * <p>
 * 状态双写：内存原子量（本组件快速判断）+ Redis（judge:node:judger，供 06 评测机状态聚合读取，
 * 解决多实例与跨模块访问问题）。TTL 15s：超时未刷新即视为离线（前端兜底）。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class JudgerHealthPoller {

    public static final String JUDGER_REDIS_KEY = "judge:node:judger";
    private static final Duration REDIS_TTL = Duration.ofSeconds(15);

    private final JudgeProperties props;
    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;

    /** 最近一次健康检查是否成功 */
    private final AtomicBoolean healthy = new AtomicBoolean(false);

    /** 最近一次成功的时间戳 */
    private final AtomicLong lastHealthyAt = new AtomicLong(0);

    /** 连续失败次数 */
    private final AtomicLong consecutiveFailures = new AtomicLong(0);

    /**
     * 每 10 秒拉取一次 judger 健康状态。
     */
    @Scheduled(fixedRate = 10_000)
    public void pollHealth() {
        try {
            var client = java.net.http.HttpClient.newBuilder()
                    .connectTimeout(java.time.Duration.ofSeconds(3))
                    .build();

            var request = java.net.http.HttpRequest.newBuilder()
                    .uri(java.net.URI.create(props.getJudgerEndpoint() + "/api/health"))
                    .timeout(java.time.Duration.ofSeconds(5))
                    .header("Authorization", "Bearer " + props.getJudgerToken())
                    .GET()
                    .build();

            var response = client.send(request, java.net.http.HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() == 200) {
                @SuppressWarnings("unchecked")
                var map = objectMapper.readValue(response.body(), Map.class);
                boolean wasHealthy = healthy.getAndSet(true);
                long now = System.currentTimeMillis();
                lastHealthyAt.set(now);
                consecutiveFailures.set(0);
                publishRedis(true, now, map);

                if (!wasHealthy) {
                    log.warn("oj-judger RECOVERED at {}: status={}, running={}, queued={}",
                            props.getJudgerEndpoint(),
                            map.getOrDefault("status", "unknown"),
                            map.getOrDefault("running", "?"),
                            map.getOrDefault("queued", "?"));
                }
            } else {
                recordFailure("HTTP " + response.statusCode());
            }
        } catch (Exception e) {
            recordFailure(e.getMessage());
        }
    }

    private void recordFailure(String reason) {
        long failures = consecutiveFailures.incrementAndGet();
        boolean wasHealthy = healthy.getAndSet(false);
        publishRedis(false, System.currentTimeMillis(), null);

        if (wasHealthy || failures == 1 || failures % 6 == 0) { // 首次失败 + 每 60s 告警一次
            log.error("oj-judger UNREACHABLE (failures={}): {} — {}",
                    failures, props.getJudgerEndpoint(), reason);
        }
    }

    /** 健康状态写 Redis，供 06 评测机状态接口聚合（前端 15s 轮询读取） */
    private void publishRedis(boolean healthy, long checkedAt, Map<?, ?> health) {
        try {
            Map<String, Object> node = new LinkedHashMap<>();
            node.put("id", "judger");
            node.put("name", "oj-judger");
            node.put("type", "judger");
            node.put("endpoint", props.getJudgerEndpoint());
            node.put("healthy", healthy);
            node.put("checkedAt", checkedAt);
            node.put("lastHealthyAt", this.lastHealthyAt.get());
            if (health != null) {
                node.put("status", str(health.get("status"), "unknown"));
                node.put("version", str(health.get("version"), ""));
                node.put("uptime", health.get("uptime"));
                node.put("concurrency", health.get("concurrency"));
                node.put("running", health.get("running"));
                node.put("queued", health.get("queued"));
            }
            redis.opsForValue().set(JUDGER_REDIS_KEY, objectMapper.writeValueAsString(node), REDIS_TTL);
        } catch (Exception e) {
            log.warn("publish judger health to redis failed: {}", e.getMessage());
        }
    }

    private static String str(Object v, String def) {
        return v == null ? def : String.valueOf(v);
    }

    /** 判题服务是否可用 */
    public boolean isHealthy() {
        return healthy.get();
    }

    /** 最近一次成功健康检查距今毫秒数 */
    public long msSinceLastHealthy() {
        long last = lastHealthyAt.get();
        return last == 0 ? Long.MAX_VALUE : System.currentTimeMillis() - last;
    }
}
