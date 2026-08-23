package com.eduoj.contest.config;

import com.eduoj.contest.cache.ContestStandingCache;
import com.eduoj.contest.cache.PracticeProgressCache;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.core.StringRedisTemplate;

@Configuration
public class ContestCacheConfig {

    @Bean
    public ContestStandingCache contestStandingCache(StringRedisTemplate redis) {
        return new ContestStandingCache(redis);
    }

    @Bean
    public PracticeProgressCache practiceProgressCache(StringRedisTemplate redis) {
        return new PracticeProgressCache(redis);
    }
}
