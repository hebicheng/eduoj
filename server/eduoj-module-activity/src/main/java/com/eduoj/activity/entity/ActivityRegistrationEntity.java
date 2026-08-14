package com.eduoj.activity.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.extension.handlers.JacksonTypeHandler;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.Map;

@Data
@TableName(value = "activity_registrations", autoResultMap = true)
public class ActivityRegistrationEntity {

    private String id;
    private String activityId;
    private Long userId;
    /** 组队名(team 模式) */
    private String teamName;
    /** pending | approved | rejected | cancelled */
    private String status;
    /** 主报名人 + 队员提交答案(jsonb) */
    @TableField(typeHandler = JacksonTypeHandler.class)
    private Map<String, Object> formData;
    /** 队伍信息答案(jsonb;组队模式下整队填一次,区别于每位队员的 extra) */
    @TableField(typeHandler = JacksonTypeHandler.class)
    private Map<String, Object> teamFormData;
    private Integer memberCount;
    private Long reviewedBy;
    private OffsetDateTime reviewedAt;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}
