package com.eduoj.infra.notification.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.infra.notification.entity.NotificationEntity;
import com.eduoj.infra.notification.mapper.NotificationMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * 通知保留期清理：已读通知超过保留期（默认 90 天）后自动删除，控制 notifications 表体积。
 *
 * <p>语义：只删「已读」且 read_at 超过保留期的通知；未读通知永久保留（用户尚未消费，不能静默丢）。
 * 通知中心页面有小字说明「已读通知保留 90 天，到期自动清理」。
 *
 * <p>配置：eduoj.notification.retention-days（默认 90，设 0 或负数关闭清理）、
 * eduoj.notification.retention-cron（默认每天 04:30）。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class NotificationRetentionJob {

    private final NotificationMapper notificationMapper;

    @Value("${eduoj.notification.retention-days:90}")
    private int retentionDays;

    @Scheduled(cron = "${eduoj.notification.retention-cron:0 30 4 * * *}")
    public void purgeExpiredRead() {
        if (retentionDays <= 0) {
            return;
        }
        OffsetDateTime cutoff = OffsetDateTime.now().minusDays(retentionDays);
        var cond = Wrappers.lambdaQuery(NotificationEntity.class)
                .select(NotificationEntity::getId)
                .isNotNull(NotificationEntity::getReadAt)
                .lt(NotificationEntity::getReadAt, cutoff);
        // 分批删除：首跑可能面对大量积压，避免单条 DELETE 长事务阻塞通知写入
        final int batchSize = 2000;
        final int maxBatches = 250;  // 单次运行上限 50 万行，超出留待下轮
        long total = 0;
        for (int i = 0; i < maxBatches; i++) {
            List<Long> ids = notificationMapper.selectList(cond.last("LIMIT " + batchSize))
                    .stream().map(NotificationEntity::getId).toList();
            if (ids.isEmpty()) break;
            total += notificationMapper.deleteBatchIds(ids);
            if (ids.size() < batchSize) break;
        }
        if (total > 0) {
            log.info("notification retention purge: deleted {} read notifications older than {} days (cutoff {})",
                    total, retentionDays, cutoff);
        }
    }
}
