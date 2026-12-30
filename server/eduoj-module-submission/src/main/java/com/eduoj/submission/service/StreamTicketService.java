package com.eduoj.submission.service;

import com.eduoj.judge.config.JudgeProperties;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.security.SecureRandom;
import java.time.Duration;
import java.util.Base64;
import java.util.Optional;

/**
 * SSE 一次性 ticket 签发/校验。
 * <p>
 * EventSource 无法带 Authorization header → 前端通过 POST /stream-token 拿到一次性 ticket，
 * 然后 GET /stream?ticket=xxx 建立 SSE 连接。ticket 单次消费即失效（Redis DEL），
 * 有效期 60s（{@link JudgeProperties#getStreamTokenTtl()}）。
 *
 * <p>Redis 键：{@code stream-ticket:<ticket>} 值：{@code <userId>:<targetId>:<nonce>}。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class StreamTicketService {

    private static final String KEY_PREFIX = "stream-ticket:";
    private static final String RUN_KIND_SUBMIT = "submit";
    private static final String RUN_KIND_RUN = "run";
    private static final String RUN_KIND_CONTEST = "contest";

    private final StringRedisTemplate redis;
    private final JudgeProperties judgeProperties;

    public void rememberRun(Long userId, String id) {
        long ttl = Math.max(0, judgeProperties.getTimeoutSeconds()) + judgeProperties.getStreamTimeoutSeconds() + 120L;
        redis.opsForValue().set("judge:run-owner:" + id, userId.toString(), Duration.ofSeconds(ttl));
    }

    public boolean ownsRun(Long userId, String id) {
        return id.startsWith("R") && userId.toString().equals(redis.opsForValue().get("judge:run-owner:" + id));
    }

    private static final SecureRandom RNG = new SecureRandom();

    /**
     * 为 (userId, targetId, runKind) 签发一次性 ticket。
     *
     * @return ticket 字符串（Base64url 24 字节随机）
     */
    public String issue(Long userId, String targetId, String runKind) {
        byte[] nonce = new byte[24];
        RNG.nextBytes(nonce);
        String ticket = Base64.getUrlEncoder().withoutPadding().encodeToString(nonce);
        String value = userId + ":" + targetId + ":" + runKind;
        Duration ttl = Duration.ofSeconds(judgeProperties.getStreamTokenTtl());
        redis.opsForValue().set(KEY_PREFIX + ticket, value, ttl);
        log.debug("issued stream ticket userId={} targetId={} kind={}", userId, targetId, runKind);
        return ticket;
    }

    /**
     * 校验 ticket 并消费（单次失效）。
     *
     * @return Some(claims) 校验通过且已消费；None 无效 / 过期 / 已被消费
     */
    public Optional<TicketClaims> consume(String ticket) {
        if (ticket == null || ticket.isBlank()) return Optional.empty();
        String key = KEY_PREFIX + ticket;
        String value = redis.opsForValue().getAndDelete(key);
        if (value == null) return Optional.empty();
        String[] parts = value.split(":", 3);
        if (parts.length != 3) return Optional.empty();
        try {
            long userId = Long.parseLong(parts[0]);
            return Optional.of(new TicketClaims(userId, parts[1], parts[2]));
        } catch (NumberFormatException e) {
            log.warn("malformed stream ticket");
            return Optional.empty();
        }
    }

    /** ticket 反查结果 */
    public record TicketClaims(Long userId, String targetId, String runKind) {
        public boolean isSubmit() {
            return RUN_KIND_SUBMIT.equals(runKind);
        }

        public boolean isRun() {
            return RUN_KIND_RUN.equals(runKind);
        }

        public boolean isContest() {
            return RUN_KIND_CONTEST.equals(runKind);
        }
    }
}
