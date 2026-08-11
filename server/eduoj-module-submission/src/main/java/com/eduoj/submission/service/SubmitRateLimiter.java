package com.eduoj.submission.service;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.infra.system.SystemConfigService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.Map;

/**
 * 提交频率限制（06 §3 安全策略：简化滑动窗口 + 指数退避冷却）。
 * <p>
 * 第一级：简化滑动窗口（计数滑动窗口），估算最近 60s 请求率 ≈ 上一分钟计数×(1-已过比例) + 当前分钟计数，
 * 超过阈值（默认 30 次/分钟）触发冷却；相比固定窗口，窗口边界不会出现 ~2 倍突发。
 * 第二级：指数退避冷却（cooldown:submit:{userId}），等待时间 = min(base × 2^(违规次数-1), max)，
 * 默认 15s → 30s → 60s → 120s → 300s；冷却期间提交同样推进档位并延长冷却（持续尝试持续惩罚）。
 * <p>
 * 拦截位置：SubmissionService.submit 统一入口（题库/比赛/课程提交全部经过）。
 */
@Component
@RequiredArgsConstructor
public class SubmitRateLimiter {

    private static final String RATE_KEY_PREFIX = "rate:submit:";
    private static final String COOLDOWN_KEY_PREFIX = "cooldown:submit:";
    private static final long WINDOW_MS = 60_000;
    /** 当前分钟 key 的保留时间：需覆盖到下一分钟仍可作 prev 读取，取 2 分钟防时钟抖动 */
    private static final long WINDOW_KEY_TTL_SECONDS = 120;

    private final StringRedisTemplate redis;
    private final SystemConfigService configService;

    /**
     * 检查并计数。超限抛 {@link ErrorCode#RATE_LIMITED}（HTTP 429），
     * details 携带 retryAfterSeconds 供前端提示与 Retry-After 语义。
     */
    public void checkAndMark(Long userId) {
        if (userId == null) return;
        if (!configService.getBool(SystemConfigService.GROUP_SECURITY, "submitLimitEnabled")) return;

        String cooldownKey = COOLDOWN_KEY_PREFIX + userId;
        int base = configService.getInt(SystemConfigService.GROUP_SECURITY, "cooldownBaseSeconds");
        int max = configService.getInt(SystemConfigService.GROUP_SECURITY, "cooldownMaxSeconds");

        // 1. 冷却中：持续尝试 = 持续违规，档位 +1 并延长冷却，拒绝
        Long ttl = redis.getExpire(cooldownKey);
        if (ttl != null && ttl > 0) {
            throw rateLimited(escalate(cooldownKey, base, max));
        }

        // 2. 简化滑动窗口：rate ≈ 上一分钟计数×(1-已过比例) + 当前分钟计数
        int limit = configService.getInt(SystemConfigService.GROUP_SECURITY, "submitLimitPerMinute");
        long nowMs = System.currentTimeMillis();
        long epochMinute = nowMs / WINDOW_MS;
        double elapsed = (nowMs - epochMinute * WINDOW_MS) / (double) WINDOW_MS; // 0.0 ~ 1.0

        String curKey = RATE_KEY_PREFIX + userId + ":" + epochMinute;
        Long curCount = redis.opsForValue().increment(curKey);
        if (curCount != null && curCount == 1) {
            redis.expire(curKey, Duration.ofSeconds(WINDOW_KEY_TTL_SECONDS));
        }
        String prevVal = redis.opsForValue().get(RATE_KEY_PREFIX + userId + ":" + (epochMinute - 1));
        long prevCount = prevVal == null ? 0 : Long.parseLong(prevVal);
        double rate = prevCount * (1.0 - elapsed) + (curCount == null ? 0 : curCount);
        if (rate > limit) {
            // 3. 超限进入指数退避冷却
            throw rateLimited(escalate(cooldownKey, base, max));
        }
    }

    /** 推进退避档位并返回新的等待秒数：min(base × 2^(违规次数-1), max) */
    private long escalate(String cooldownKey, int base, int max) {
        Long violation = redis.opsForValue().increment(cooldownKey);
        int exponent = violation == null ? 1 : Math.toIntExact(Math.min(violation - 1, 10));
        long wait = Math.min((long) base << exponent, max);
        redis.expire(cooldownKey, Duration.ofSeconds(wait));
        return wait;
    }

    private ApiException rateLimited(long retryAfterSeconds) {
        return new ApiException(ErrorCode.RATE_LIMITED, "提交过于频繁，请 " + retryAfterSeconds + " 秒后再试",
                Map.of("retryAfterSeconds", retryAfterSeconds));
    }
}
