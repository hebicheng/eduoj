package com.eduoj.submission.mq;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.submission.entity.JudgeTaskEntity;
import com.eduoj.submission.mapper.JudgeTaskMapper;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** The durable queue is judge_tasks. The executor only speeds up delivery after commit. */
@Slf4j
@Component
@RequiredArgsConstructor
public class JudgeDispatcher {
    private final JudgeTaskMapper tasks;
    private final RabbitTemplate rabbit;
    private final ThreadPoolExecutor pool = new ThreadPoolExecutor(4, 4, 0, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(128), Thread.ofPlatform().name("judge-dispatch-", 0).factory());

    @PreDestroy
    public void stop() { pool.shutdownNow(); }

    // Keep recovering accepted work even if the optional stale-worker scan is disabled.
    @Scheduled(fixedDelay = 2000)
    public void dispatchDue() {
        var due = tasks.selectList(Wrappers.<JudgeTaskEntity>lambdaQuery()
                .isNull(JudgeTaskEntity::getStartedAt)
                .in(JudgeTaskEntity::getRunKind, "submit", "rejudge")
                .apply("next_dispatch_at <= now()")
                .last("ORDER BY next_dispatch_at, priority LIMIT 50"));
        due.forEach(this::wake);
    }

    public void wake(JudgeTaskEntity task) {
        try {
            pool.execute(() -> {
                try { deliver(task); }
                catch (RuntimeException ex) {
                    log.error("judge dispatch storage error id={} generation={}", task.getId(), task.getGeneration(), ex);
                }
            });
        } catch (RejectedExecutionException full) {
            log.warn("judge dispatch deferred id={}", task.getId());
        }
    }

    public void deliver(JudgeTaskEntity task) {
        String id = task.getId();
        String token = UUID.randomUUID().toString();
        if (tasks.claimDispatch(id, task.getGeneration(), token) == 0) return;
        CorrelationData correlation = new CorrelationData(token);
        String failure;
        try {
            JudgeMessage.submit(task).publish(rabbit, correlation);
            var confirm = correlation.getFuture().get(5, TimeUnit.SECONDS);
            // Mandatory returns precede a positive broker confirm.
            failure = correlation.getReturned() != null ? "unroutable" : confirm.isAck() ? null : "nack";
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return; // The short dispatch lease will expire.
        } catch (Exception ex) {
            failure = ex.getClass().getSimpleName();
        }
        if (failure == null) {
            tasks.confirmDispatch(id, token);
            return;
        }
        Integer count = tasks.deferDispatch(id, token);
        if (count == null) return; // Already consumed or superseded.
        log.atLevel(count >= 8 ? org.slf4j.event.Level.ERROR : org.slf4j.event.Level.WARN)
                .log("judge dispatch failed id={} generation={} failures={} cause={}",
                        id, task.getGeneration(), count, failure);
    }
}
