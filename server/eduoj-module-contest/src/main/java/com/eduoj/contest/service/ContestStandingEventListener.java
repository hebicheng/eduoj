package com.eduoj.contest.service;

import com.eduoj.common.event.SubmissionJudgedEvent;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@RequiredArgsConstructor
public class ContestStandingEventListener {

    private final ContestStandingService contestStandingService;

    @Async
    @EventListener
    public void onSubmissionJudged(SubmissionJudgedEvent event) {
        if (event == null) return;
        try {
            contestStandingService.onSubmissionJudged(
                    event.submissionId(),
                    event.userId(),
                    event.problemId(),
                    event.contextType(),
                    event.contextId(),
                    event.verdict(),
                    event.score(),
                    event.submittedAt(),
                    event.rejudge()
            );
        } catch (Exception ex) {
            log.warn("contest standing listener failed: {}", ex.getMessage());
        }
    }
}
