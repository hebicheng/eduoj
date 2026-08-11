package com.eduoj.infra.system.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.extension.handlers.JacksonTypeHandler;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.Map;

/**
 * system_configs 表映射：平台配置按分组 key 存 jsonb（site / account / security / mail）。
 */
@Data
@TableName(value = "system_configs", autoResultMap = true)
public class SystemConfigEntity {

    @TableId(type = IdType.INPUT)
    private String key;

    @TableField(typeHandler = JacksonTypeHandler.class)
    private Map<String, Object> value;

    private Long updatedBy;

    private OffsetDateTime updatedAt;
}
