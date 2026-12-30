package com.eduoj.submission.worker;

import com.eduoj.judge.config.JudgeProperties;
import com.eduoj.submission.entity.JudgeTaskEntity;
import com.eduoj.submission.entity.SubmissionEntity;
import com.eduoj.submission.mapper.JudgeTaskMapper;
import com.eduoj.submission.mapper.SubmissionMapper;
import com.eduoj.submission.mq.JudgeMessage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import com.eduoj.submission.mq.JudgeDispatcher;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;
import java.util.List;

/** 回收过期样例及失联 worker，未领取的提交由 JudgeDispatcher 负责。 */
@Slf4j
@Component
@RequiredArgsConstructor
public class JudgeTaskScanner {

    private static final long LAG_SECONDS = 120;  // 判定为遗漏的阈值
    private static final long STARTED_STALE_GRACE_SECONDS = 120;
    private static final int BATCH_LIMIT = 50;

    private final JudgeTaskMapper judgeTaskMapper;
    private final SubmissionMapper submissionMapper;
    private final JudgeDispatcher dispatcher;
    private final JudgeProperties judgeProperties;

    /**
     * 扫遗漏判题任务。间隔由 eduoj.judge.scan-enqueued-interval-seconds 控制。
     */
    @Scheduled(fixedDelayString = "${eduoj.judge.scan-enqueued-interval-seconds:30}000")
    public void scan() {
        if (!judgeProperties.isAsync()) return;
        int intervalSeconds = judgeProperties.getScanEnqueuedIntervalSeconds();
        if (intervalSeconds <= 0) return;

        try {
            expireUnstartedRuns();
            recoverStaleTasks();
        } catch (Exception ex) {
            log.error("judge_task scan error: {}", ex.getMessage(), ex);
        }
    }

    private void expireUnstartedRuns() {
        var wrapper = new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<JudgeTaskEntity>()
                .isNull(JudgeTaskEntity::getStartedAt)
                .eq(JudgeTaskEntity::getRunKind, JudgeMessage.KIND_RUN)
                .lt(JudgeTaskEntity::getEnqueuedAt, OffsetDateTime.now().minusSeconds(LAG_SECONDS))
                .orderByAsc(JudgeTaskEntity::getEnqueuedAt).last("LIMIT " + BATCH_LIMIT);
        List<JudgeTaskEntity> laggards = judgeTaskMapper.selectList(wrapper);
        if (laggards.isEmpty()) return;

        log.info("judge_task scan: found {} unstarted laggard tasks", laggards.size());
        for (JudgeTaskEntity task : laggards) {
            requeueOrDrop(task, false);
        }
    }

    private void recoverStaleTasks() {
        long staleSeconds = Math.max(
                judgeProperties.getTimeoutSeconds() + STARTED_STALE_GRACE_SECONDS,
                LAG_SECONDS * 2
        );
        var wrapper = new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<JudgeTaskEntity>()
                .in(JudgeTaskEntity::getRunKind, JudgeMessage.KIND_SUBMIT, "rejudge", JudgeMessage.KIND_RUN)
                .isNotNull(JudgeTaskEntity::getStartedAt)
                .lt(JudgeTaskEntity::getStartedAt, OffsetDateTime.now().minusSeconds(staleSeconds))
                .orderByAsc(JudgeTaskEntity::getEnqueuedAt).last("LIMIT " + BATCH_LIMIT);
        List<JudgeTaskEntity> staleTasks = judgeTaskMapper.selectList(wrapper);
        if (staleTasks.isEmpty()) return;

        log.warn("judge_task scan: found {} stale started tasks (threshold={}s)", staleTasks.size(), staleSeconds);
        for (JudgeTaskEntity task : staleTasks) {
            requeueOrDrop(task, true);
        }
    }

    private void requeueOrDrop(JudgeTaskEntity task, boolean releaseStartedLease) {
        try {
            var observed = new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<JudgeTaskEntity>()
                    .eq(JudgeTaskEntity::getId, task.getId())
                    .eq(JudgeTaskEntity::getGeneration, task.getGeneration())
                    .isNull(!releaseStartedLease, JudgeTaskEntity::getStartedAt)
                    .eq(releaseStartedLease, JudgeTaskEntity::getStartedAt, task.getStartedAt());
            if (JudgeMessage.KIND_RUN.equals(task.getRunKind())) {
                log.info("judge_task scan: drop expired run task {}", task.getId());
                judgeTaskMapper.delete(observed);
                return;
            }
            SubmissionEntity e = submissionMapper.selectById(task.getSubmissionId());
            if (e == null || !"PENDING".equals(e.getVerdict())) {
                log.info("judge_task scan: skip {} (submission already done or missing)", task.getSubmissionId());
                judgeTaskMapper.delete(observed);
                return;
            }
            var update = new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<JudgeTaskEntity>()
                    .eq(JudgeTaskEntity::getId, task.getId())
                    .eq(JudgeTaskEntity::getGeneration, task.getGeneration())
                    .eq(JudgeTaskEntity::getEnqueuedAt, task.getEnqueuedAt())
                    .eq(releaseStartedLease, JudgeTaskEntity::getStartedAt, task.getStartedAt())
                    .isNull(!releaseStartedLease, JudgeTaskEntity::getStartedAt)
                    .set(JudgeTaskEntity::getLeaseId, null)
                    .set(JudgeTaskEntity::getStartedAt, null)
                    .set(JudgeTaskEntity::getNodeId, null)
                    .setSql("dispatch_id=NULL, confirmed_at=NULL, next_dispatch_at=now()");
            if (judgeTaskMapper.update(null, update) == 0) return;
            dispatcher.wake(task);
            log.info("judge_task scan: requeued submissionId={}", task.getSubmissionId());
        } catch (Exception ex) {
            log.warn("judge_task scan failed to requeue {}: {}", task.getSubmissionId(), ex.getMessage());
        }
    }
}
