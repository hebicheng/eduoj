package com.eduoj.contest.service;

import com.eduoj.common.event.SubmissionJudgedEvent;
import com.eduoj.contest.cache.PracticeProgressCache;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

/** 练习判题完成后清理简单榜。 */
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
            if (event.contextId() != null) practiceProgressCache.evictStanding(event.contextId());
        } catch (Exception ex) {
            log.warn("practice cache evict failed userId={} practiceId={}: {}",
                    event.userId(), event.contextId(), ex.getMessage());
        }
    }
}
