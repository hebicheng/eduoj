package com.eduoj.contest.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.extension.handlers.JacksonTypeHandler;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.Map;

@Data
@TableName(value = "contest_audit_logs", autoResultMap = true)
public class ContestAuditLogEntity {
    @TableId
    private String id;
    private String contestId;
    private Long actorId;
    private String action;
    @TableField(value = "detail_json", typeHandler = JacksonTypeHandler.class)
    private Map<String, Object> detailJson;
    private OffsetDateTime createdAt;
}
