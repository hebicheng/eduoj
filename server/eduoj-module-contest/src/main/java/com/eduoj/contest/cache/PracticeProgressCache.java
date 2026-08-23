package com.eduoj.contest.cache;

import com.eduoj.contest.practice.PracticeStandingView;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.time.Duration;
import java.util.Map;

/**
 * 练习进度/简单榜 Redis 缓存（cache-aside + TTL 兜底）。
 *
 * <p>练习无比赛物化表，进度与简单榜从 submissions 现算；高频列表/详情/进度榜请求会反复查库聚合，
 * 这里缓存收敛读压力。策略：
 * <ul>
 *   <li>key = {@code practice:progress:v1:{userId}} → Map&lt;practiceId, [solved, total]&gt;（该用户全量练习进度）</li>
 *   <li>key = {@code practice:standing:v1:{practiceId}} → PracticeStandingView（rows 不携带 me，按请求用户补）</li>
 *   <li>TTL 30s 兜底；判题终态（practice）由监听器主动失效 userId 进度 + practiceId 简单榜</li>
 * </ul>
 * Redis 不可用时降级为 null（回源现算），写失败静默忽略。
 */
@Slf4j
public class PracticeProgressCache {

    private static final String PROGRESS_KEY_PREFIX = "practice:progress:v1:";
    private static final String STANDING_KEY_PREFIX = "practice:standing:v1:";
    // 练习数据只随提交变化：判题终态主动失效保证即时性，TTL 30 天仅兜底（无提交时缓存长期有效）
    private static final Duration TTL = Duration.ofDays(30);

    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;

    public PracticeProgressCache(StringRedisTemplate redis) {
        this.redis = redis;
        this.objectMapper = new ObjectMapper();
    }

    public Map<String, int[]> getProgress(Long userId) {
        try {
            String json = redis.opsForValue().get(PROGRESS_KEY_PREFIX + userId);
            if (json == null || json.isBlank()) return null;
            return objectMapper.readValue(json, new TypeReference<Map<String, int[]>>() {});
        } catch (Exception e) {
            log.debug("practice progress cache decode failed userId={}: {}", userId, e.getMessage());
            return null;
        }
    }

    public void putProgress(Long userId, Map<String, int[]> progress) {
        try {
            if (progress == null) return;
            redis.opsForValue().set(PROGRESS_KEY_PREFIX + userId, objectMapper.writeValueAsString(progress), TTL);
        } catch (Exception e) {
            log.debug("practice progress cache write failed userId={}: {}", userId, e.getMessage());
        }
    }

    public void evictProgress(Long userId) {
        try {
            if (userId != null) redis.delete(PROGRESS_KEY_PREFIX + userId);
        } catch (Exception ignored) {
        }
    }

    public PracticeStandingView getStanding(String practiceId) {
        try {
            String json = redis.opsForValue().get(STANDING_KEY_PREFIX + practiceId);
            if (json == null || json.isBlank()) return null;
            return objectMapper.readValue(json, PracticeStandingView.class);
        } catch (Exception e) {
            log.debug("practice standing cache decode failed practiceId={}: {}", practiceId, e.getMessage());
            return null;
        }
    }

    /** 写入时清掉个人视角（me）与行内 me 标记——缓存按练习共享，me 由请求用户临时补算。 */
    public void putStanding(String practiceId, PracticeStandingView view) {
        try {
            if (view == null) return;
            view.setMe(null);
            if (view.getRows() != null) {
                for (PracticeStandingView.Row r : view.getRows()) r.setMe(false);
            }
            redis.opsForValue().set(STANDING_KEY_PREFIX + practiceId, objectMapper.writeValueAsString(view), TTL);
        } catch (Exception e) {
            log.debug("practice standing cache write failed practiceId={}: {}", practiceId, e.getMessage());
        }
    }

    public void evictStanding(String practiceId) {
        try {
            if (practiceId != null) redis.delete(STANDING_KEY_PREFIX + practiceId);
        } catch (Exception ignored) {
        }
    }
}
