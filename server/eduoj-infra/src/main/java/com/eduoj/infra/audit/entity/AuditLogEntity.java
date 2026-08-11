package com.eduoj.infra.audit.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.extension.handlers.JacksonTypeHandler;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.Map;

/**
 * audit_logs 表映射：全站通用审计日志（系统配置变更、危险操作等）。
 * IP 以 hash 存储（eduoj.security.audit-ip-hash-secret），不落明文。
 */
@Data
@TableName(value = "audit_logs", autoResultMap = true)
public class AuditLogEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private Long actorId;

    /** 操作者角色（USER/TEACHER/ADMIN/SUPER） */
    private String actorRole;

    /** 动作：system.config.update / system.queue.clear / system.rating.reset / system.mail.test ... */
    private String action;

    private String objectType;

    private String objectId;

    @TableField(typeHandler = JacksonTypeHandler.class)
    private Map<String, Object> detail;

    private String ipHash;

    private OffsetDateTime createdAt;
}
