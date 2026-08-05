package com.eduoj.contest.service;

import com.eduoj.common.event.SubmissionJudgedEvent;
import com.eduoj.contest.cache.ContestStandingCache;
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
    private final ContestStandingCache contestStandingCache;

    /** 专用有界线程池(T9)；业务失败由服务方法写 dirty 并 throw，此处兜代理/拒绝层异常双保险 */
    @Async("standingTaskExecutor")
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
            // 服务方法已 markDirty 并 rethrow；此处兜代理层异常（如事务代理初始化失败），
            // 确保任何失败路径都留下 dirty 标记供 T6 调度兜底自愈
            contestStandingCache.markDirty(event.contextId());
            log.warn("contest standing listener failed contextId={}: {}", event.contextId(), ex.getMessage());
        }
    }
}
