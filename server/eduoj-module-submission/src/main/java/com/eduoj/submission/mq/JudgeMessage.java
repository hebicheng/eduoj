package com.eduoj.submission.mq;

import com.eduoj.submission.entity.JudgeTaskEntity;
import com.eduoj.submission.config.AmqpConfig;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.time.OffsetDateTime;

/**
 * 判题 MQ 消息合同（对应 docs/02-提交与判题模块需求文档.md §6.5）。
 * <p>
 * MQ 只传 submissionId/runId + version，worker 收到后查 submissions 表拿源码/题册参数。
 * 不传源码到 MQ —— 避免消息体重放不安全、漏源后无法重建。
 */
public record JudgeMessage(
        @JsonProperty("protocol") String protocol,
        @JsonProperty("submissionId") String submissionId,
        @JsonProperty("runKind") String runKind,
        @JsonProperty("testcaseVersion") Integer testcaseVersion,
        @JsonProperty("priority") Integer priority,
        @JsonProperty("enqueuedAt") OffsetDateTime enqueuedAt,
        @JsonProperty("problemId") Integer problemId,
        @JsonProperty("language") String language,
        @JsonProperty("code") String code,
        @JsonProperty("generation") Long generation
) {
    public static final String PROTOCOL = "judge.v1";
    public static final String KIND_SUBMIT = "submit";
    public static final String KIND_RUN = "run";

    @JsonCreator
    public JudgeMessage { }

    public static JudgeMessage submit(JudgeTaskEntity task) {
        return new JudgeMessage(PROTOCOL, task.getSubmissionId(), KIND_SUBMIT, task.getTestcaseVersion(),
                task.getPriority(), task.getEnqueuedAt(), null, null, null, task.getGeneration());
    }

    public void publish(RabbitTemplate template, CorrelationData correlation) {
        template.convertAndSend(AmqpConfig.EXCHANGE, AmqpConfig.SUBMIT_ROUTING_KEY, this, message -> {
            message.getMessageProperties().setPriority(4 - Math.clamp(priority, 0, 3));
            return message;
        }, correlation);
    }

    public static JudgeMessage run(String runId, int testcaseVersion, OffsetDateTime now,
                                   Integer problemId, String language, String code) {
        return new JudgeMessage(PROTOCOL, runId, KIND_RUN, testcaseVersion, 1, now,
                problemId, language, code, 0L);
    }
}
