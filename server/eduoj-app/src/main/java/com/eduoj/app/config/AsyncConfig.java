package com.eduoj.app.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.concurrent.Executor;
import java.util.concurrent.ThreadPoolExecutor;

/**
 * 榜单监听器专用有界线程池（docs/18 T9）。
 *
 * <p>默认 @EnableAsync 使用 Boot 默认 8 线程 + 无界队列，高峰事件积压时
 * 榜单更新延迟线性增长。此处提供有界池给 {@code @Async("standingTaskExecutor")}，
 * 其他 @Async 不受影响。
 *
 * <p>拒绝策略 = CallerRunsPolicy：队列满时由发布线程（判题回调线程）同步执行，
 * 任务不丢（宁可短暂阻塞判题，不让榜单事件静默丢失）；配合 dirty 兜底（T6）双保险。
 */
@Configuration
public class AsyncConfig {

    @Bean("standingTaskExecutor")
    public Executor standingTaskExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(8);
        executor.setMaxPoolSize(32);
        executor.setQueueCapacity(2000);
        executor.setThreadNamePrefix("standing-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.CallerRunsPolicy());
        executor.initialize();
        return executor;
    }
}
