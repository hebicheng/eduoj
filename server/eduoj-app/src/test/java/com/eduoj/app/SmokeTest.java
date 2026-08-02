package com.eduoj.app;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

/**
 * 测试基座冒烟用例：验证 Spring 上下文装配成功。
 * <p>
 * 覆盖：Flyway 迁移可执行、核心 Bean 可注入、配置可加载。
 * 关闭 MQ 监听与定时任务，避免测试上下文消费生产队列 / 触发调度。
 * 依赖本机 PG / Redis / RabbitMQ（与 dev 运行环境一致）。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE, properties = {
        "spring.rabbitmq.listener.simple.auto-startup=false",
        "spring.task.scheduling.enabled=false"
})
class SmokeTest {

    @Test
    void contextLoads() {
        // 上下文能加载 = 装配无配置错误；后续比赛回归用例（docs/04 §14.4）在此基座上扩展
    }
}
