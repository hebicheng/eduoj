package com.eduoj.contest.service;

import com.eduoj.common.event.SubmissionJudgedEvent;
import com.eduoj.contest.cache.PracticeProgressCache;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

/**
 * 练习进度/简单榜缓存失效监听器（docs/23 §4.2）：判题终态（contextType=practice）
 * 时失效该用户进度缓存与该练习简单榜缓存，下次请求回源现算并重建。
 * 复用 standingTaskExecutor 专用有界池（与比赛/课程监听器同一线程池）。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class PracticeSubmissionEventListener {

    private final PracticeProgressCache practiceProgressCache;

    @Async("standingTaskExecutor")
    @EventListener
    public void onSubmissionJudged(SubmissionJudgedEvent event) {
        if (event == null || !"practice".equalsIgnoreCase(event.contextType())) return;
        try {
            practiceProgressCache.evictProgress(event.userId());
            if (event.contextId() != null) practiceProgressCache.evictStanding(event.contextId());
        } catch (Exception ex) {
            log.warn("practice cache evict failed userId={} practiceId={}: {}",
                    event.userId(), event.contextId(), ex.getMessage());
        }
    }
}
