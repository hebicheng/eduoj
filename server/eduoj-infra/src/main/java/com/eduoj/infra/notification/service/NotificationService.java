package com.eduoj.infra.notification.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.infra.notification.dto.NotificationPageResult;
import com.eduoj.infra.notification.dto.NotificationView;
import com.eduoj.infra.notification.entity.NotificationEntity;
import com.eduoj.infra.notification.mapper.NotificationMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * 站内通知服务（横切能力，供 problem/contest/course 等模块调用）：
 * - notify / notifyMany：事件驱动生成通知（批量插入）
 * - 已读未读：read_at 时间戳（null=未读）
 */
@Service
@RequiredArgsConstructor
public class NotificationService {

    private final NotificationMapper notificationMapper;

    /** 单用户通知 */
    public void notify(Long userId, String type, String title, String content,
                       String link, String bizType, String bizId, Long actorId) {
        if (userId == null) return;
        NotificationEntity e = new NotificationEntity();
        e.setUserId(userId);
        e.setType(type);
        e.setTitle(title);
        e.setContent(content);
        e.setLink(link);
        e.setBizType(bizType);
        e.setBizId(bizId);
        e.setActorId(actorId);
        e.setCreatedAt(OffsetDateTime.now());
        notificationMapper.insert(e);
    }

    /** 批量通知（成绩发布对全班等）；空列表直接跳过 */
    public void notifyMany(List<Long> userIds, String type, String title, String content,
                           String link, String bizType, String bizId, Long actorId) {
        if (userIds == null || userIds.isEmpty()) return;
        OffsetDateTime now = OffsetDateTime.now();
        List<NotificationEntity> batch = new java.util.ArrayList<>();
        for (Long uid : userIds.stream().distinct().toList()) {
            if (uid == null) continue;
            NotificationEntity e = new NotificationEntity();
            e.setUserId(uid);
            e.setType(type);
            e.setTitle(title);
            e.setContent(content);
            e.setLink(link);
            e.setBizType(bizType);
            e.setBizId(bizId);
            e.setActorId(actorId);
            e.setCreatedAt(now);
            batch.add(e);
            if (batch.size() >= 500) {
                notificationMapper.insertBatch(batch);
                batch.clear();
            }
        }
        if (!batch.isEmpty()) notificationMapper.insertBatch(batch);
    }

    /** 分页列表（filter: all | unread），含未读计数 */
    public NotificationPageResult list(Long userId, String filter, long pageNo, long pageSize) {
        long p = Math.max(1, pageNo);
        long ps = Math.min(Math.max(1, pageSize), 50);
        // count 与列表查询分离：PG 不允许 COUNT(*) 带 ORDER BY，count wrapper 不带排序
        LambdaQueryWrapper<NotificationEntity> countW = new LambdaQueryWrapper<NotificationEntity>()
                .eq(NotificationEntity::getUserId, userId);
        LambdaQueryWrapper<NotificationEntity> listW = new LambdaQueryWrapper<NotificationEntity>()
                .eq(NotificationEntity::getUserId, userId);
        if ("unread".equalsIgnoreCase(filter)) {
            countW.isNull(NotificationEntity::getReadAt);
            listW.isNull(NotificationEntity::getReadAt);
        }
        long total = notificationMapper.selectCount(countW);
        List<NotificationEntity> rows = notificationMapper.selectList(listW
                .orderByDesc(NotificationEntity::getCreatedAt)
                .last("LIMIT " + ps + " OFFSET " + (p - 1) * ps));
        long unread = unreadCount(userId);
        return new NotificationPageResult(rows.stream().map(NotificationView::from).toList(), p, ps, total, unread);
    }

    /** 未读数 */
    public long unreadCount(Long userId) {
        return notificationMapper.selectCount(new LambdaQueryWrapper<NotificationEntity>()
                .eq(NotificationEntity::getUserId, userId)
                .isNull(NotificationEntity::getReadAt));
    }

    /** 单条已读（幂等） */
    public void markRead(Long userId, Long id) {
        NotificationEntity e = notificationMapper.selectById(id);
        if (e == null || !e.getUserId().equals(userId) || e.getReadAt() != null) return;
        e.setReadAt(OffsetDateTime.now());
        notificationMapper.updateById(e);
    }

    /** 全部已读，返回更新的条数 */
    public int markAllRead(Long userId) {
        List<NotificationEntity> unread = notificationMapper.selectList(new LambdaQueryWrapper<NotificationEntity>()
                .eq(NotificationEntity::getUserId, userId)
                .isNull(NotificationEntity::getReadAt));
        if (unread.isEmpty()) return 0;
        OffsetDateTime now = OffsetDateTime.now();
        for (NotificationEntity e : unread) {
            e.setReadAt(now);
            notificationMapper.updateById(e);
        }
        return unread.size();
    }
}
