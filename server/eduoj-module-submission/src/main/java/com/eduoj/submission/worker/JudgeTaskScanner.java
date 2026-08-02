package com.eduoj.submission.worker;

import com.eduoj.judge.config.JudgeProperties;
import com.eduoj.submission.entity.JudgeTaskEntity;
import com.eduoj.submission.entity.SubmissionEntity;
import com.eduoj.submission.mapper.JudgeTaskMapper;
import com.eduoj.submission.mapper.SubmissionMapper;
import com.eduoj.submission.mq.JudgeMessage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * 兜底扫描 judge_tasks 表：重新入队遗漏的判题任务（MQ 丢失 / worker 崩溃重启后 recover）。
 * <p>
 * 扫描条件：
 * <ul>
 *   <li>{@code started_at IS NULL AND enqueued_at < now - 120s}：消息未被消费，补发 MQ。</li>
 *   <li>{@code started_at < now - staleThreshold AND submission=PENDING}：worker 已取走但进程崩溃，释放租约后补发 MQ。</li>
 * </ul>
 * <p>
 * 单实例即可（schedule task 在集群中可能并发扫；P0 单实例 ok）。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class JudgeTaskScanner {

    private static final long LAG_SECONDS = 120;  // 判定为遗漏的阈值
    private static final long STARTED_STALE_GRACE_SECONDS = 120;
    private static final int BATCH_LIMIT = 50;

    private final JudgeTaskMapper judgeTaskMapper;
    private final SubmissionMapper submissionMapper;
    private final RabbitTemplate rabbitTemplate;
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
            scanUnstartedLaggards();
            scanStaleStartedSubmits();
        } catch (Exception ex) {
            log.error("judge_task scan error: {}", ex.getMessage(), ex);
        }
    }

    private void scanUnstartedLaggards() {
        var wrapper = new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<JudgeTaskEntity>()
                .isNull(JudgeTaskEntity::getStartedAt)
                .lt(JudgeTaskEntity::getEnqueuedAt, OffsetDateTime.now().minusSeconds(LAG_SECONDS))
                .last("LIMIT " + BATCH_LIMIT);
        List<JudgeTaskEntity> laggards = judgeTaskMapper.selectList(wrapper);
        if (laggards.isEmpty()) return;

        log.info("judge_task scan: found {} unstarted laggard tasks", laggards.size());
        for (JudgeTaskEntity task : laggards) {
            requeueOrDrop(task, false);
        }
    }

    private void scanStaleStartedSubmits() {
        long staleSeconds = Math.max(
                judgeProperties.getTimeoutSeconds() + STARTED_STALE_GRACE_SECONDS,
                LAG_SECONDS * 2
        );
        var wrapper = new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<JudgeTaskEntity>()
                .eq(JudgeTaskEntity::getRunKind, JudgeMessage.KIND_SUBMIT)
                .isNotNull(JudgeTaskEntity::getStartedAt)
                .lt(JudgeTaskEntity::getStartedAt, OffsetDateTime.now().minusSeconds(staleSeconds))
                .last("LIMIT " + BATCH_LIMIT);
        List<JudgeTaskEntity> staleTasks = judgeTaskMapper.selectList(wrapper);
        if (staleTasks.isEmpty()) return;

        log.warn("judge_task scan: found {} stale started submit tasks (threshold={}s)", staleTasks.size(), staleSeconds);
        for (JudgeTaskEntity task : staleTasks) {
            requeueOrDrop(task, true);
        }
    }

    private void requeueOrDrop(JudgeTaskEntity task, boolean releaseStartedLease) {
        try {
            if (JudgeMessage.KIND_RUN.equals(task.getRunKind())) {
                log.info("judge_task scan: drop expired run task {}", task.getId());
                judgeTaskMapper.deleteById(task.getId());
                return;
            }
            SubmissionEntity e = submissionMapper.selectById(task.getSubmissionId());
            if (e == null || !"PENDING".equals(e.getVerdict())) {
                log.info("judge_task scan: skip {} (submission already done or missing)", task.getSubmissionId());
                judgeTaskMapper.deleteById(task.getId());
                return;
            }
            if (releaseStartedLease) {
                var update = new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<JudgeTaskEntity>()
                        .eq(JudgeTaskEntity::getId, task.getId())
                        .eq(JudgeTaskEntity::getStartedAt, task.getStartedAt())
                        .set(JudgeTaskEntity::getStartedAt, null)
                        .set(JudgeTaskEntity::getNodeId, null)
                        .set(JudgeTaskEntity::getEnqueuedAt, OffsetDateTime.now());
                if (judgeTaskMapper.update(null, update) == 0) {
                    log.info("judge_task scan: stale lease changed before release submissionId={}", task.getSubmissionId());
                    return;
                }
                log.warn("judge_task scan: released stale lease submissionId={}", task.getSubmissionId());
            }
            JudgeMessage msg = JudgeMessage.submit(task.getSubmissionId(),
                    task.getTestcaseVersion(), task.getPriority(), OffsetDateTime.now());
            rabbitTemplate.convertAndSend("judge.direct", "judge.submit", msg);
            log.info("judge_task scan: requeued submissionId={}", task.getSubmissionId());
        } catch (Exception ex) {
            log.warn("judge_task scan failed to requeue {}: {}", task.getSubmissionId(), ex.getMessage());
        }
    }
}
