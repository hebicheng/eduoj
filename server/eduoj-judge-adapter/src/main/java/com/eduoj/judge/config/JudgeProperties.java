package com.eduoj.judge.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 判题服务连接 + 异步队列配置。
 * <p>
 * 支持两种判题模式：https://criyle/go-judge
 * - oj-judger (推荐)：独立 Go 判题服务，通过 SSE 流式返回结果
 * - go-judge (旧版)：直接调用 go-judge /run 接口
 * <p>
 * 异步队列配置：spring.rabbitmq.* 直接由 Spring Boot 自动绑定；本 @ConfigurationProperties 只判题业务参数。
 */
@Data
@Component
@ConfigurationProperties(prefix = "eduoj.judge")
public class JudgeProperties {
    /** go-judge HTTP API 地址（旧版，直接调用 /run） */
    private String endpoint = "http://localhost:5050";

    /** oj-judger HTTP API 地址（新版，SSE 流式判题） */
    private String judgerEndpoint = "http://1.14.201.9:5090";

    /** oj-judger API Bearer Token */
    private String judgerToken = "";

    /** 单次判题超时（秒） */
    private int timeoutSeconds = 130;
    /** First complete frame and subsequent idle limits, seconds. Batch runs may be silent. */
    private int firstFrameSeconds = 130;
    private int streamIdleSeconds = 130;

    /** 异步队列总开关：false 时走旧的同步判题（灰度回滚） */
    private boolean async = true;

    /** MQ 提交判题队列名 */
    private String submitQueue = "judge.submit.queue";

    /** MQ 控制台运行队列名 */
    private String runQueue = "judge.run.queue";

    /** SSE 一次性 ticket 有效期（秒） */
    private int streamTokenTtl = 60;

    /** SSE 连接整体超时（秒） */
    private int streamTimeoutSeconds = 180;

    /** SSE keepalive ping 间隔（秒） */
    private int streamKeepaliveSeconds = 25;

    /** Run worker 默认并发 */
    private int runConcurrency = 8;

    /** Run worker 最大并发 */
    private int runMaxConcurrency = 16;

    /** Run 队列 prefetch */
    private int runPrefetch = 4;

    /** 兜底扫描判题任务补偿的间隔（秒），0 关闭 */
    private int scanEnqueuedIntervalSeconds = 30;
}
