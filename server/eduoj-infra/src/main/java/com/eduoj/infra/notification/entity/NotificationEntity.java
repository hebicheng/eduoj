package com.eduoj.infra.notification.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** 站内通知（点对点；read_at null=未读） */
@Data
@TableName("notifications")
public class NotificationEntity {
    @TableId(type = IdType.AUTO)
    private Long id;
    /** 接收者 */
    private Long userId;
    /** 类型：audit / audit_result / interact / activity / announce / system */
    private String type;
    /** 列表摘要 */
    private String title;
    /** 详情（可空） */
    private String content;
    /** 跳转地址 */
    private String link;
    /** 业务对象：problem / contest / course / assignment / tag */
    private String bizType;
    private String bizId;
    /** 触发人（null=系统） */
    private Long actorId;
    /** 已读时间；null=未读 */
    private OffsetDateTime readAt;
    private OffsetDateTime createdAt;
}
