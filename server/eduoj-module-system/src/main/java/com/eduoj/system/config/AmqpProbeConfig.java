package com.eduoj.system.config;

import org.springframework.amqp.rabbit.connection.ConnectionFactory;
import org.springframework.amqp.rabbit.core.RabbitAdmin;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 评测机状态-队列深度探针用 RabbitAdmin。
 * <p>
 * 显式声明以确保存在（自动装配条件在部分部署形态下不触发）；功能等价：
 * passive declare 查 messageCount，不额外建拓扑。
 */
@Configuration
public class AmqpProbeConfig {

    @Bean
    public RabbitAdmin eduojSystemRabbitAdmin(ConnectionFactory connectionFactory) {
        return new RabbitAdmin(connectionFactory);
    }
}
