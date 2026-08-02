package com.eduoj.judge.service;

import com.eduoj.judge.config.JudgeProperties;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/**
 * 定期拉取 oj-judger /api/health，监控判题服务可用性。
 * <p>
 * 零耦合设计：oj-judger 不需要知道 OJ Backend 的存在，
 * Backend 主动 Poll judger 的健康端点获取状态。
 * 当 judger 不可达时记录告警日志，可持续化到 DB 后支持节点管理。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class JudgerHealthPoller {

    private final JudgeProperties props;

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
                var map = new com.fasterxml.jackson.databind.ObjectMapper()
                        .readValue(response.body(), Map.class);
                boolean wasHealthy = healthy.getAndSet(true);
                lastHealthyAt.set(System.currentTimeMillis());
                consecutiveFailures.set(0);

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

        if (wasHealthy || failures == 1 || failures % 6 == 0) { // 首次失败 + 每 60s 告警一次
            log.error("oj-judger UNREACHABLE (failures={}): {} — {}",
                    failures, props.getJudgerEndpoint(), reason);
        }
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
