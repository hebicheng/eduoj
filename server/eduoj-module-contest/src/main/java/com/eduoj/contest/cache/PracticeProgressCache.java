package com.eduoj.contest.cache;

import com.eduoj.contest.practice.PracticeStandingView;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.time.Duration;

/** 仅缓存学生视角的练习简单榜。个人进度按当前题单批量查询，题单或判题变化时清除榜单。 */
@Slf4j
public class PracticeProgressCache {

    private static final String STANDING_KEY_PREFIX = "practice:standing:v2:";
    private static final Duration TTL = Duration.ofSeconds(30);

    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;

    public PracticeProgressCache(StringRedisTemplate redis) {
        this.redis = redis;
        this.objectMapper = new ObjectMapper();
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
            // 保留本次响应的个人标记，仅清理写入缓存的副本。
            view = objectMapper.convertValue(view, PracticeStandingView.class);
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
