package com.eduoj.submission.config;

import com.eduoj.judge.config.JudgeProperties;
import org.springframework.amqp.core.*;
import org.springframework.amqp.rabbit.config.SimpleRabbitListenerContainerFactory;
import org.springframework.amqp.rabbit.connection.CachingConnectionFactory;
import org.springframework.amqp.rabbit.connection.ConnectionFactory;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.amqp.support.converter.Jackson2JsonMessageConverter;
import org.springframework.amqp.support.converter.MessageConverter;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;

/**
 * 判题 MQ 队列拓扑声明。
 *
 * <ul>
 *   <li>exchange: judge.direct（direct，按 routing key 路由）</li>
 *   <li>queue: judge.submit.queue（x-max-priority=4 四通道优先级）</li>
 *   <li>queue: judge.run.queue（FIFO）</li>
 *   <li>dlq: judge.dlx.queue（死信）</li>
 * </ul>
 *
 * <p>Run 用独立的 SimpleMessageListenerContainerFactory，并发 > submit。
 */
@Configuration
public class AmqpConfig {

    public static final String EXCHANGE = "judge.direct";
    public static final String SUBMIT_QUEUE = "judge.submit.queue";
    public static final String RUN_QUEUE = "judge.run.queue";
    public static final String SUBMIT_ROUTING_KEY = "judge.submit";
    public static final String RUN_ROUTING_KEY = "judge.run";
    public static final String DLX_EXCHANGE = "judge.dlx";
    public static final String DLQ = "judge.dlx.queue";

    // ── Jackson JSON message converter（替代 SimpleMessageConverter）──

    @Bean
    @Primary
    public MessageConverter jackson2JsonMessageConverter() {
        return new Jackson2JsonMessageConverter();
    }

    /** 用 JSON converter 装配 RabbitTemplate，让 JudgeMessage record 可以直接序列化为 JSON */
    @Bean
    @Primary
    public RabbitTemplate rabbitTemplate(ConnectionFactory connectionFactory, MessageConverter jackson2JsonMessageConverter) {
        RabbitTemplate template = new RabbitTemplate(connectionFactory);
        template.setMessageConverter(jackson2JsonMessageConverter);
        template.setMandatory(true);
        return template;
    }

    // ── 主队列拓扑 ──

    @Bean
    public DirectExchange judgeExchange() {
        return new DirectExchange(EXCHANGE, true, false);
    }

    @Bean
    public DirectExchange dlxExchange() {
        return new DirectExchange(DLX_EXCHANGE, true, false);
    }

    /** 判题提交：4 档优先级（0 考试 > 1 作业 > 2 练习 > 3 重判） */
    @Bean
    public Queue submitQueue() {
        return QueueBuilder.durable(SUBMIT_QUEUE)
                .withArgument("x-max-priority", 4)
                .withArgument("x-dead-letter-exchange", DLX_EXCHANGE)
                .withArgument("x-dead-letter-routing-key", "dlq")
                .withArgument("x-max-length", 10000)
                .withArgument("x-overflow", "reject-publish")
                .build();
    }

    /** 控制台运行：FIFO 大吞吐 */
    @Bean
    public Queue runQueue() {
        return QueueBuilder.durable(RUN_QUEUE)
                .withArgument("x-dead-letter-exchange", DLX_EXCHANGE)
                .withArgument("x-dead-letter-routing-key", "dlq")
                .withArgument("x-max-length", 10000)
                .withArgument("x-overflow", "reject-publish")
                .build();
    }

    @Bean
    public Queue dlq() {
        return QueueBuilder.durable(DLQ).build();
    }

    @Bean
    public Binding submitBinding(@Qualifier("submitQueue") Queue submitQueue,
                                 @Qualifier("judgeExchange") DirectExchange judgeExchange) {
        return BindingBuilder.bind(submitQueue).to(judgeExchange).with(SUBMIT_ROUTING_KEY);
    }

    @Bean
    public Binding runBinding(@Qualifier("runQueue") Queue runQueue,
                              @Qualifier("judgeExchange") DirectExchange judgeExchange) {
        return BindingBuilder.bind(runQueue).to(judgeExchange).with(RUN_ROUTING_KEY);
    }

    @Bean
    public Binding dlqBinding(@Qualifier("dlq") Queue dlq,
                              @Qualifier("dlxExchange") DirectExchange dlxExchange) {
        return BindingBuilder.bind(dlq).to(dlxExchange).with("dlq");
    }

    // ── Run 队列专属的 listener containerFactory ──

    @Bean
    public SimpleRabbitListenerContainerFactory runListenerContainerFactory(
            ConnectionFactory connectionFactory,
            MessageConverter jackson2JsonMessageConverter,
            JudgeProperties props,
            @Value("${spring.rabbitmq.listener.simple.auto-startup:true}") boolean autoStartup) {
        SimpleRabbitListenerContainerFactory factory = new SimpleRabbitListenerContainerFactory();
        factory.setAutoStartup(autoStartup);
        factory.setConnectionFactory(connectionFactory);
        factory.setMessageConverter(jackson2JsonMessageConverter);
        factory.setConcurrentConsumers(props.getRunConcurrency());
        factory.setMaxConcurrentConsumers(props.getRunMaxConcurrency());
        factory.setPrefetchCount(props.getRunPrefetch());
        factory.setAcknowledgeMode(AcknowledgeMode.AUTO);
        factory.setDefaultRequeueRejected(false);
        return factory;
    }
}
